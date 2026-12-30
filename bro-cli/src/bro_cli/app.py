from __future__ import annotations

import asyncio
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from bro_cli import __version__
from bro_cli.api.auth import AuthRateLimiter
from bro_cli.api.routes import build_pairing_router, build_rest_router, register_ws_route
from bro_cli.api.ws import (
    CommandHandler,
    ConfirmHandler,
    EndSessionCallback,
    RevertHandler,
    WsSessionManager,
)
from bro_cli.common import utc_now_iso
from bro_cli.monitor import MobileLogMonitor, mobile_logs_path
from bro_cli.runners.agent_runner import AgentRunner
from bro_cli.runners.dispatcher import TurnDispatcher
from bro_cli.runners.guardrails import DEFAULT_CONFIRM_TIMEOUT_SEC, ConfirmationManager
from bro_cli.runners.shell_runner import ShellRunner
from bro_cli.runners.terminal_manager import (
    CHAT_STATE_DEBOUNCE_SEC,
    IDLE_PROVIDER_POLL_SEC,
    MAX_TABS,
    TerminalManager,
)
from bro_cli.services.activity_log import ActivityLog
from bro_cli.services.agy_info import AgyInfoService
from bro_cli.services.attachments import MAX_ATTACHMENT_HTTP_BODY_BYTES, AttachmentStore
from bro_cli.services.context_map import generate_context_map
from bro_cli.services.discovery import DiscoveryBroadcaster
from bro_cli.services.git_revert import TurnChangeTracker
from bro_cli.services.pairing import PairingPinManager
from bro_cli.services.project_watcher import ProjectFileWatcher
from bro_cli.services.projects import compute_project_id, load_or_create_host_id

MAX_HTTP_BODY_BYTES = 256 * 1024
MAX_WS_MESSAGE_BYTES = 128 * 1024


class _MaxBodySizeMiddleware:
    """ASGI middleware capping incoming HTTP request bodies (Content-Length and streamed)."""

    def __init__(
        self,
        app: ASGIApp,
        max_body_bytes: int = MAX_HTTP_BODY_BYTES,
        path_body_limits: dict[tuple[str, str], int] | None = None,
    ) -> None:
        self.app = app
        self.max_body_bytes = max_body_bytes
        self.path_body_limits = path_body_limits or {}

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        route_key = (str(scope.get("method", "")).upper(), str(scope.get("path", "")))
        limit_bytes = self.path_body_limits.get(route_key, self.max_body_bytes)

        for header_name, header_value in scope.get("headers", ()):
            if header_name.lower() == b"content-length":
                try:
                    if int(header_value.decode("latin-1").strip()) > limit_bytes:
                        response = JSONResponse(
                            {"detail": "Request body too large."},
                            status_code=413,
                        )
                        await response(scope, receive, send)
                        return
                except ValueError:
                    pass
                break

        received = 0
        too_large = False
        response_started = False

        async def _limited_receive() -> Message:
            nonlocal received, too_large
            message = await receive()
            if message["type"] == "http.request":
                body = message.get("body", b"")
                received += len(body)
                if received > limit_bytes:
                    # Stop FastAPI from buffering more bytes; emit 413 after app unwinds.
                    too_large = True
                    return {"type": "http.request", "body": b"", "more_body": False}
            return message

        async def _tracking_send(message: Message) -> None:
            nonlocal response_started
            if too_large:
                return
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        await self.app(scope, _limited_receive, _tracking_send)
        if too_large and not response_started:
            response = JSONResponse(
                {"detail": "Request body too large."},
                status_code=413,
            )
            await response(scope, receive, send)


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
    attachment_store: AttachmentStore
    host_id: str
    project_id: str
    pairing_pin_manager: PairingPinManager | None = None
    discovery_broadcaster: DiscoveryBroadcaster | None = None
    project_watcher: ProjectFileWatcher | None = None
    user_config_dir: Path | None = None
    tls_fingerprint: str | None = None
    auth_rate_limiter: AuthRateLimiter = field(default_factory=AuthRateLimiter)
    max_ws_message_bytes: int = MAX_WS_MESSAGE_BYTES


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
    project_watcher: ProjectFileWatcher | None = None,
    terminal_manager: TerminalManager | None = None,
    tls_fingerprint: str | None = None,
    auth_rate_limiter: AuthRateLimiter | None = None,
    max_http_body_bytes: int = MAX_HTTP_BODY_BYTES,
    max_ws_message_bytes: int = MAX_WS_MESSAGE_BYTES,
    max_tabs: int = MAX_TABS,
    chat_debounce_sec: float = CHAT_STATE_DEBOUNCE_SEC,
    idle_provider_poll_sec: float = IDLE_PROVIDER_POLL_SEC,
) -> FastAPI:
    resolved_root = project_root.resolve()
    boot_id = session_boot_id or str(uuid.uuid4())
    resolved_host_id = host_id or load_or_create_host_id()
    resolved_project_id = project_id or compute_project_id(resolved_root)
    log = activity_log if activity_log is not None else ActivityLog(enabled=False, secrets=(api_key,))
    has_custom_agy_info = agy_info is not None
    active_agy_info = agy_info or AgyInfoService()
    attachment_store = AttachmentStore(project_root=resolved_root, session_boot_id=boot_id)
    shell_runner = ShellRunner(project_root=resolved_root, timeout_sec=shell_timeout_sec)
    change_tracker = TurnChangeTracker(project_root=resolved_root)
    confirm_manager = ConfirmationManager(timeout_sec=confirm_timeout_sec)
    active_agent_runner = agent_runner or AgentRunner(project_root=resolved_root)
    active_terminal_manager = terminal_manager or TerminalManager(
        project_root=resolved_root,
        max_tabs=max_tabs,
        chat_debounce_sec=chat_debounce_sec,
        idle_provider_poll_sec=idle_provider_poll_sec,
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
        attachment_store=attachment_store,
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

    def _on_client_connection_change(connected: bool) -> None:
        if discovery_broadcaster is not None:
            discovery_broadcaster.set_client_connected(connected)
        if project_watcher is not None:
            project_watcher.set_client_connected(connected)

    ws_manager = WsSessionManager(
        session_boot_id=boot_id,
        command_handler=command_handler or dispatcher.dispatch,
        confirm_handler=confirm_handler or confirm_manager.resolve,
        revert_handler=revert_handler or dispatcher.revert,
        client_log_handler=active_mobile_monitor.record_async,
        on_end_session=_handle_session_end,
        activity_log=log,
        terminal_manager=active_terminal_manager,
        attachment_store=attachment_store,
        on_client_connection_change=(
            _on_client_connection_change
            if (discovery_broadcaster is not None or project_watcher is not None)
            else None
        ),
    )

    if project_watcher is not None and not project_watcher.has_flush_callback:
        async def _flush_project_files(changed_paths: list[str], changed_count: int) -> bool:
            await asyncio.to_thread(generate_context_map, resolved_root)
            if not ws_manager.has_connected_client:
                return False
            await ws_manager.emit(
                {
                    "type": "project_files_updated",
                    "project": resolved_root.name[:128],
                    "changed_paths": changed_paths,
                    "changed_count": changed_count,
                    "timestamp": utc_now_iso(),
                }
            )
            return True

        project_watcher.set_on_flush(_flush_project_files)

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
        attachment_store=attachment_store,
        host_id=resolved_host_id,
        project_id=resolved_project_id,
        pairing_pin_manager=pairing_pin_manager,
        discovery_broadcaster=discovery_broadcaster,
        project_watcher=project_watcher,
        user_config_dir=user_config_dir,
        tls_fingerprint=tls_fingerprint,
        auth_rate_limiter=auth_rate_limiter if auth_rate_limiter is not None else AuthRateLimiter(),
        max_ws_message_bytes=max_ws_message_bytes,
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        await asyncio.to_thread(attachment_store.cleanup_stale)
        if discovery_broadcaster is not None:
            discovery_broadcaster.start()
        if project_watcher is not None:
            project_watcher.start()
        if on_startup is not None:
            startup_outcome = on_startup()
            if asyncio.iscoroutine(startup_outcome):
                await startup_outcome
        try:
            yield
        except asyncio.CancelledError:
            # Forced ASGI teardown can cancel an idle lifespan task; avoid reporting shutdown.failed.
            pass
        finally:
            if discovery_broadcaster is not None:
                discovery_broadcaster.stop()
            confirm_manager.cancel_all()
            shell_runner.kill_active()
            try:
                if project_watcher is not None:
                    await project_watcher.stop()
            finally:
                try:
                    await active_agent_runner.akill_active()
                finally:
                    try:
                        await active_terminal_manager.kill_all()
                    finally:
                        try:
                            await asyncio.to_thread(attachment_store.cleanup)
                        finally:
                            if on_shutdown is not None:
                                on_shutdown()

    app = FastAPI(title="Brogrammer Host Daemon", version=__version__, lifespan=lifespan)
    app.add_middleware(
        _MaxBodySizeMiddleware,
        max_body_bytes=max_http_body_bytes,
        path_body_limits={
            ("POST", "/attachments"): max(max_http_body_bytes, MAX_ATTACHMENT_HTTP_BODY_BYTES)
        },
    )
    app.state.bro = state
    app.include_router(build_pairing_router(state))
    app.include_router(build_rest_router(state))
    register_ws_route(app, state)
    return app
