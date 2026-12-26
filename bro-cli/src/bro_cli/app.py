from __future__ import annotations

import asyncio
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path

from fastapi import FastAPI

from bro_cli import __version__
from bro_cli.api.routes import build_pairing_router, build_rest_router, register_ws_route
from bro_cli.api.ws import (
    CommandHandler,
    ConfirmHandler,
    EndSessionCallback,
    RevertHandler,
    WsSessionManager,
)
from bro_cli.monitor import MobileLogMonitor, mobile_logs_path
from bro_cli.runners.agent_runner import AgentRunner
from bro_cli.runners.dispatcher import TurnDispatcher
from bro_cli.runners.guardrails import DEFAULT_CONFIRM_TIMEOUT_SEC, ConfirmationManager
from bro_cli.runners.shell_runner import ShellRunner
from bro_cli.runners.terminal_manager import TerminalManager
from bro_cli.services.activity_log import ActivityLog
from bro_cli.services.agy_info import AgyInfoService
from bro_cli.services.discovery import DiscoveryBroadcaster
from bro_cli.services.git_revert import TurnChangeTracker
from bro_cli.services.pairing import PairingPinManager
from bro_cli.services.projects import compute_project_id, load_or_create_host_id


@dataclass
class ServerState:
    project_root: Path
    api_key: str
    session_boot_id: str
    ws_manager: WsSessionManager
    shell_runner: ShellRunner
    agent_runner: AgentRunner
    change_tracker: TurnChangeTracker
    confirm_manager: ConfirmationManager
    activity_log: ActivityLog
    agy_info: AgyInfoService
    mobile_monitor: MobileLogMonitor
    terminal_manager: TerminalManager
    host_id: str
    project_id: str
    pairing_pin_manager: PairingPinManager | None = None
    discovery_broadcaster: DiscoveryBroadcaster | None = None
    user_config_dir: Path | None = None
    tls_fingerprint: str | None = None


def create_app(
    project_root: Path,
    api_key: str,
    session_boot_id: str | None = None,
    *,
    on_startup: Callable[[], Awaitable[None] | None] | None = None,
    on_shutdown: Callable[[], None] | None = None,
    command_handler: CommandHandler | None = None,
    confirm_handler: ConfirmHandler | None = None,
    revert_handler: RevertHandler | None = None,
    on_end_session: EndSessionCallback | None = None,
    shell_timeout_sec: float = 30.0,
    confirm_timeout_sec: float = DEFAULT_CONFIRM_TIMEOUT_SEC,
    agent_runner: AgentRunner | None = None,
    activity_log: ActivityLog | None = None,
    agy_info: AgyInfoService | None = None,
    mobile_monitor: MobileLogMonitor | None = None,
    verbose: bool = False,
    user_config_dir: Path | None = None,
    host_id: str | None = None,
    project_id: str | None = None,
    pairing_pin_manager: PairingPinManager | None = None,
    discovery_broadcaster: DiscoveryBroadcaster | None = None,
    terminal_manager: TerminalManager | None = None,
    tls_fingerprint: str | None = None,
) -> FastAPI:
    resolved_root = project_root.resolve()
    boot_id = session_boot_id or str(uuid.uuid4())
    resolved_host_id = host_id or load_or_create_host_id()
    resolved_project_id = project_id or compute_project_id(resolved_root)
    log = activity_log if activity_log is not None else ActivityLog(enabled=False, secrets=(api_key,))
    has_custom_agy_info = agy_info is not None
    active_agy_info = agy_info or AgyInfoService()
    shell_runner = ShellRunner(project_root=resolved_root, timeout_sec=shell_timeout_sec)
    change_tracker = TurnChangeTracker(project_root=resolved_root)
    confirm_manager = ConfirmationManager(timeout_sec=confirm_timeout_sec)
    active_agent_runner = agent_runner or AgentRunner(project_root=resolved_root)
    active_terminal_manager = terminal_manager or TerminalManager(
        project_root=resolved_root,
        confirm_manager=confirm_manager,
        change_tracker=change_tracker,
        activity_log=log,
    )

    dispatcher = TurnDispatcher(
        project_root=resolved_root,
        api_key=api_key,
        shell_runner=shell_runner,
        agent_runner=active_agent_runner,
        change_tracker=change_tracker,
        confirm_manager=confirm_manager,
        activity_log=log,
        agy_info=active_agy_info,
        log_quota=has_custom_agy_info,
    )
    if active_agent_runner.on_turn_success is None:
        active_agent_runner.on_turn_success = dispatcher.emit_edit_summary

    async def _handle_session_end() -> None:
        confirm_manager.cancel_all()
        shell_runner.kill_active()
        await active_agent_runner.akill_active()
        if on_end_session is not None:
            outcome = on_end_session()
            if asyncio.iscoroutine(outcome):
                await outcome

    active_mobile_monitor = (
        mobile_monitor
        if mobile_monitor is not None
        else MobileLogMonitor(
            log,
            verbose=verbose,
            log_path=mobile_logs_path(resolved_root),
            secrets=(api_key,),
        )
    )

    ws_manager = WsSessionManager(
        session_boot_id=boot_id,
        command_handler=command_handler or dispatcher.dispatch,
        confirm_handler=confirm_handler or confirm_manager.resolve,
        revert_handler=revert_handler or dispatcher.revert,
        client_log_handler=active_mobile_monitor.record_async,
        on_end_session=_handle_session_end,
        activity_log=log,
        terminal_manager=active_terminal_manager,
    )
    state = ServerState(
        project_root=resolved_root,
        api_key=api_key,
        session_boot_id=boot_id,
        ws_manager=ws_manager,
        shell_runner=shell_runner,
        agent_runner=active_agent_runner,
        change_tracker=change_tracker,
        confirm_manager=confirm_manager,
        activity_log=log,
        agy_info=active_agy_info,
        mobile_monitor=active_mobile_monitor,
        terminal_manager=active_terminal_manager,
        host_id=resolved_host_id,
        project_id=resolved_project_id,
        pairing_pin_manager=pairing_pin_manager,
        discovery_broadcaster=discovery_broadcaster,
        user_config_dir=user_config_dir,
        tls_fingerprint=tls_fingerprint,
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        if discovery_broadcaster is not None:
            discovery_broadcaster.start()
        if on_startup is not None:
            startup_outcome = on_startup()
            if asyncio.iscoroutine(startup_outcome):
                await startup_outcome
        try:
            yield
        finally:
            if discovery_broadcaster is not None:
                discovery_broadcaster.stop()
            confirm_manager.cancel_all()
            shell_runner.kill_active()
            await active_agent_runner.akill_active()
            await active_terminal_manager.kill_all()
            if on_shutdown is not None:
                on_shutdown()

    app = FastAPI(title="Brogrammer Host Daemon", version=__version__, lifespan=lifespan)
    app.state.bro = state
    app.include_router(build_pairing_router(state))
    app.include_router(build_rest_router(state))
    register_ws_route(app, state)
    return app
