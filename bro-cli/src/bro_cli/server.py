from __future__ import annotations

import asyncio
import json
import uuid
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException, WebSocket, WebSocketDisconnect, status

from bro_cli import __version__
from bro_cli.activity_log import ActivityLog
from bro_cli.agent_runner import AgentRunner
from bro_cli.auth import verify_bearer_token
from bro_cli.context_map import generate_context_map
from bro_cli.git_revert import TurnChangeTracker
from bro_cli.guardrails import (
    DEFAULT_CONFIRM_TIMEOUT_SEC,
    ConfirmationManager,
    inspect_shell_command,
)
from bro_cli.shell_runner import ShellRunner
from bro_cli.state import context_map_path, load_sessions
from bro_cli.ws import (
    CommandHandler,
    CommandMessage,
    ConfirmHandler,
    EmitFn,
    EndSessionCallback,
    RevertChangesMessage,
    RevertHandler,
    WsSessionManager,
)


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


def create_app(
    project_root: Path,
    api_key: str,
    session_boot_id: str | None = None,
    *,
    on_startup: Callable[[], None] | None = None,
    on_shutdown: Callable[[], None] | None = None,
    command_handler: CommandHandler | None = None,
    confirm_handler: ConfirmHandler | None = None,
    revert_handler: RevertHandler | None = None,
    on_end_session: EndSessionCallback | None = None,
    shell_timeout_sec: float = 30.0,
    confirm_timeout_sec: float = DEFAULT_CONFIRM_TIMEOUT_SEC,
    agent_runner: AgentRunner | None = None,
    activity_log: ActivityLog | None = None,
) -> FastAPI:
    resolved_root = project_root.resolve()
    boot_id = session_boot_id or str(uuid.uuid4())
    log = activity_log if activity_log is not None else ActivityLog(enabled=False, secrets=(api_key,))
    shell_runner = ShellRunner(project_root=resolved_root, timeout_sec=shell_timeout_sec)
    change_tracker = TurnChangeTracker(project_root=resolved_root)
    confirm_manager = ConfirmationManager(timeout_sec=confirm_timeout_sec)
    active_agent_runner = agent_runner or AgentRunner(project_root=resolved_root)

    if active_agent_runner.on_turn_success is None:
        async def _emit_edit_summary(
            task_id: str, conversation_id: str, response: str, emit: EmitFn
        ) -> None:
            log.log("SESS", f"Active conversation {conversation_id[:8]}")
            summary_frame = await asyncio.to_thread(
                change_tracker.finish_turn, task_id, conversation_id, response
            )
            await emit(summary_frame)

        active_agent_runner.on_turn_success = _emit_edit_summary

    async def _default_dispatch(msg: CommandMessage, emit: EmitFn) -> None:
        if msg.mode == "shell":
            decision = inspect_shell_command(msg.text, resolved_root, shell_runner.cwd)
            if decision.action == "block":
                log.log("GUARD", f"Blocked shell command ({msg.task_id}): {decision.reason}")
                await emit({"type": "error", "task_id": msg.task_id, "message": decision.reason})
                return
            if decision.action == "confirm":
                log.log("GUARD", f"Confirmation required ({msg.task_id}): {decision.reason}")
                approved, denial_reason = await confirm_manager.request_confirmation(
                    msg.task_id, decision.reason, emit
                )
                if not approved:
                    log.log("GUARD", f"Confirmation denied ({msg.task_id}): {denial_reason}")
                    await emit(
                        {"type": "error", "task_id": msg.task_id, "message": denial_reason}
                    )
                    return
                log.log("GUARD", f"Confirmation approved ({msg.task_id})")
            log.log("RUN", f"Shell task {msg.task_id} started")
            await shell_runner.run(msg.task_id, msg.text, emit)
            return
        if msg.conversation_id:
            log.log("SESS", f"Resuming conversation {msg.conversation_id[:8]}")
        log.log("RUN", f"Agent task {msg.task_id} ({msg.agent_mode}) started")
        await asyncio.to_thread(change_tracker.begin_turn, msg.task_id)
        await active_agent_runner.run(msg, emit)

    async def _default_revert(msg: RevertChangesMessage, emit: EmitFn) -> None:
        result_frame = await asyncio.to_thread(change_tracker.revert, msg.task_id)
        await emit(result_frame)

    async def _handle_session_end() -> None:
        confirm_manager.cancel_all()
        shell_runner.kill_active()
        active_agent_runner.kill_active()
        if on_end_session is not None:
            outcome = on_end_session()
            if asyncio.iscoroutine(outcome):
                await outcome

    ws_manager = WsSessionManager(
        session_boot_id=boot_id,
        command_handler=command_handler or _default_dispatch,
        confirm_handler=confirm_handler or confirm_manager.resolve,
        revert_handler=revert_handler or _default_revert,
        on_end_session=_handle_session_end,
        activity_log=log,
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
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        if on_startup is not None:
            on_startup()
        try:
            yield
        finally:
            confirm_manager.cancel_all()
            shell_runner.kill_active()
            active_agent_runner.kill_active()
            if on_shutdown is not None:
                on_shutdown()

    app = FastAPI(title="Brogrammer Host Daemon", version=__version__, lifespan=lifespan)
    app.state.bro = state

    def require_auth(authorization: str | None = Header(default=None)) -> None:
        if not verify_bearer_token(authorization, state.api_key):
            log.log("ERR", "Rejected unauthorized HTTP request")
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or missing Bearer token.",
                headers={"WWW-Authenticate": "Bearer"},
            )

    @app.get("/health", dependencies=[Depends(require_auth)])
    async def health() -> dict[str, Any]:
        return {"status": "ok", "session_boot_id": state.session_boot_id}

    @app.post("/pair/verify", dependencies=[Depends(require_auth)])
    async def pair_verify() -> dict[str, Any]:
        saved_sessions = load_sessions(state.project_root)
        log.log("PAIR", f"Mobile client verified pairing ({len(saved_sessions)} saved session(s))")
        return {
            "project_name": state.project_root.name,
            "session_boot_id": state.session_boot_id,
            "sessions": saved_sessions,
        }

    @app.get("/sessions", dependencies=[Depends(require_auth)])
    async def sessions() -> dict[str, Any]:
        return {"sessions": load_sessions(state.project_root)}

    @app.get("/context-map", dependencies=[Depends(require_auth)])
    async def context_map() -> dict[str, Any]:
        path = context_map_path(state.project_root)
        if not path.exists():
            return generate_context_map(state.project_root)
        return json.loads(path.read_text(encoding="utf-8"))

    @app.websocket("/ws")
    async def websocket_endpoint(websocket: WebSocket) -> None:
        if not verify_bearer_token(websocket.headers.get("authorization"), state.api_key):
            log.log("ERR", "Rejected unauthorized WebSocket connection")
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Unauthorized")
            return

        await websocket.accept()
        client_host = websocket.client.host if websocket.client else "unknown"
        log.log("WS", f"Mobile connected ({client_host})")
        ws_manager.attach(websocket)
        try:
            while True:
                try:
                    raw = await websocket.receive_json()
                except ValueError:
                    await ws_manager.emit({"type": "error", "message": "invalid JSON frame"})
                    continue
                keep_open = await ws_manager.handle_raw_message(raw)
                if not keep_open:
                    await websocket.close(code=status.WS_1000_NORMAL_CLOSURE)
                    break
        except WebSocketDisconnect:
            return
        finally:
            ws_manager.detach(websocket)
            log.log("WS", f"Mobile disconnected ({client_host})")

    return app
