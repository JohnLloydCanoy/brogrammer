from __future__ import annotations

import asyncio
import json
import logging
import time
import uuid
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

from fastapi import Depends, FastAPI, Header, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel, ConfigDict

from bro_cli import __version__
from bro_cli.activity_log import ActivityLog
from bro_cli.agent_runner import AgentRunner
from bro_cli.agy_info import AgyInfoError, AgyInfoService, format_quota_summary
from bro_cli.auth import verify_bearer_token
from bro_cli.context_map import generate_context_map
from bro_cli.git_revert import TurnChangeTracker
from bro_cli.guardrails import (
    DEFAULT_CONFIRM_TIMEOUT_SEC,
    ConfirmationManager,
    inspect_shell_command,
)
from bro_cli.shell_runner import ShellRunner
from bro_cli.skills import SkillScope, create_skill, discover_slash_commands
from bro_cli.state import (
    DEFAULT_SESSION_RETENTION_HOURS,
    MAX_SESSION_RETENTION_HOURS,
    append_usage_record,
    context_map_path,
    prune_expired_sessions,
)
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

logger = logging.getLogger(__name__)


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
    user_config_dir: Path | None = None


class CreateSkillBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str
    description: str
    instructions: str
    scope: Literal["workspace", "user"]
    overwrite: bool = False


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


async def _persist_turn_record(
    resolved_root: Path,
    api_key: str,
    log: ActivityLog,
    msg: CommandMessage,
    *,
    turn_status: str,
    duration_ms: int,
    exit_code: int | None,
    files_changed: int,
    resolved_cid: str | None,
    model_label: str,
) -> None:
    orch_dict = (
        msg.orchestrator.model_dump(exclude_none=True)
        if msg.orchestrator is not None
        else None
    )
    await asyncio.to_thread(
        append_usage_record,
        resolved_root,
        msg.mode,
        turn_status,
        duration_ms,
        agent_mode=msg.agent_mode,
        exit_code=exit_code,
        files_changed=files_changed,
        model=msg.model,
        effort=msg.effort,
        orchestrator=orch_dict,
        conversation_id=resolved_cid,
        prompt_text=msg.text,
        extra_secrets=(api_key,),
    )
    if msg.mode == "agent":
        log.log(
            "OUT",
            f"Agent {msg.task_id} {turn_status} in {duration_ms / 1000:.1f}s "
            f"(model={model_label}, files={files_changed})",
        )


def _format_model_label(msg: CommandMessage) -> str:
    if msg.orchestrator is not None:
        planner = msg.orchestrator.planner or "default"
        executor = msg.orchestrator.executor or "default"
        return f"orchestrator({planner} -> {executor})"
    if msg.model:
        if msg.effort and not msg.model.lower().endswith(f"-{msg.effort.lower()}"):
            return f"{msg.model} ({msg.effort})"
        return msg.model
    if msg.effort:
        return f"default ({msg.effort})"
    return "default"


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
    agy_info: AgyInfoService | None = None,
    user_config_dir: Path | None = None,
) -> FastAPI:
    resolved_root = project_root.resolve()
    boot_id = session_boot_id or str(uuid.uuid4())
    log = activity_log if activity_log is not None else ActivityLog(enabled=False, secrets=(api_key,))
    has_custom_agy_info = agy_info is not None
    active_agy_info = agy_info or AgyInfoService()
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

    async def _run_shell_turn(msg: CommandMessage, emit: EmitFn) -> None:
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
                await emit({"type": "error", "task_id": msg.task_id, "message": denial_reason})
                return
            log.log("GUARD", f"Confirmation approved ({msg.task_id})")
        log.log("RUN", f"Shell task {msg.task_id} started")
        await shell_runner.run(msg.task_id, msg.text, emit)

    async def _log_post_turn_quota() -> None:
        if not (log.enabled or has_custom_agy_info):
            return
        try:
            usage_payload = await active_agy_info.get_usage()
            log.log("QUOTA", format_quota_summary(usage_payload))
        except AgyInfoError as exc:
            logger.debug("Skipping post-turn quota snapshot: %s", exc)

    async def _default_dispatch(msg: CommandMessage, emit: EmitFn) -> None:
        started = time.monotonic()
        turn_status = "ok"
        exit_code: int | None = None
        files_changed = 0
        resolved_cid = msg.conversation_id
        model_label = _format_model_label(msg)
        pending_terminal: dict[str, Any] | None = None

        async def recording_emit(frame: dict[str, Any]) -> dict[str, Any]:
            nonlocal turn_status, exit_code, files_changed, resolved_cid, pending_terminal
            frame_type = frame.get("type")
            if frame_type == "edit_summary":
                files = frame.get("files") or []
                files_changed = len(files) if isinstance(files, list) else 0
                cid = frame.get("conversation_id")
                if isinstance(cid, str) and cid:
                    resolved_cid = cid
            elif frame_type in ("done", "error"):
                if frame_type == "done":
                    raw_code = frame.get("exit_code")
                    exit_code = int(raw_code) if isinstance(raw_code, int) else 0
                    turn_status = "ok" if exit_code == 0 else "error"
                else:
                    turn_status = "error"
                pending_terminal = frame
                return frame
            return await emit(frame)

        try:
            if msg.mode == "shell":
                await _run_shell_turn(msg, recording_emit)
            else:
                if msg.conversation_id:
                    log.log("SESS", f"Resuming conversation {msg.conversation_id[:8]}")
                log.log(
                    "RUN",
                    f"Agent task {msg.task_id} ({msg.agent_mode}, model={model_label}) started",
                )
                await asyncio.to_thread(change_tracker.begin_turn, msg.task_id)
                result = await active_agent_runner.run(msg, recording_emit)
                if result.conversation_id:
                    resolved_cid = result.conversation_id
        except asyncio.CancelledError:
            turn_status = "canceled"
            raise
        except Exception:
            turn_status = "error"
            raise
        finally:
            duration_ms = int((time.monotonic() - started) * 1000)
            await _persist_turn_record(
                resolved_root,
                api_key,
                log,
                msg,
                turn_status=turn_status,
                duration_ms=duration_ms,
                exit_code=exit_code,
                files_changed=files_changed,
                resolved_cid=resolved_cid,
                model_label=model_label,
            )

        if msg.mode == "agent" and turn_status == "ok":
            await _log_post_turn_quota()
        if pending_terminal is not None:
            await emit(pending_terminal)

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
        agy_info=active_agy_info,
        user_config_dir=user_config_dir,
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
    async def pair_verify(
        max_age_hours: float = Query(
            default=DEFAULT_SESSION_RETENTION_HOURS,
            ge=0.0,
            le=MAX_SESSION_RETENTION_HOURS,
        ),
    ) -> dict[str, Any]:
        saved_sessions = await asyncio.to_thread(
            prune_expired_sessions, state.project_root, max_age_hours
        )
        log.log("PAIR", f"Mobile client verified pairing ({len(saved_sessions)} saved session(s))")
        return {
            "project_name": state.project_root.name,
            "session_boot_id": state.session_boot_id,
            "sessions": saved_sessions,
        }

    @app.get("/sessions", dependencies=[Depends(require_auth)])
    async def sessions(
        max_age_hours: float = Query(
            default=DEFAULT_SESSION_RETENTION_HOURS,
            ge=0.0,
            le=MAX_SESSION_RETENTION_HOURS,
        ),
    ) -> dict[str, Any]:
        remaining = await asyncio.to_thread(
            prune_expired_sessions, state.project_root, max_age_hours
        )
        return {"sessions": remaining}

    @app.get("/context-map", dependencies=[Depends(require_auth)])
    async def context_map() -> dict[str, Any]:
        path = context_map_path(state.project_root)
        if not path.exists():
            return generate_context_map(state.project_root)
        return json.loads(path.read_text(encoding="utf-8"))

    @app.get("/models", dependencies=[Depends(require_auth)])
    async def models(refresh: bool = False) -> dict[str, Any]:
        try:
            return await state.agy_info.get_models(refresh=refresh)
        except AgyInfoError as exc:
            log.log("ERR", f"Failed to query agy models: {exc}")
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=str(exc),
            ) from exc

    @app.get("/usage", dependencies=[Depends(require_auth)])
    async def usage() -> dict[str, Any]:
        try:
            return await state.agy_info.get_usage()
        except AgyInfoError as exc:
            log.log("ERR", f"Failed to query agy usage: {exc}")
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=str(exc),
            ) from exc

    @app.get("/commands", dependencies=[Depends(require_auth)])
    async def commands() -> dict[str, Any]:
        discovered = await asyncio.to_thread(
            discover_slash_commands,
            state.project_root,
            user_config_dir=state.user_config_dir,
        )
        return {"fetched_at": _utc_now_iso(), "commands": discovered}

    @app.post(
        "/skills",
        status_code=status.HTTP_201_CREATED,
        dependencies=[Depends(require_auth)],
    )
    async def create_custom_skill(body: CreateSkillBody) -> dict[str, Any]:
        scope: SkillScope = body.scope
        try:
            created = await asyncio.to_thread(
                create_skill,
                state.project_root,
                name=body.name,
                description=body.description,
                instructions=body.instructions,
                scope=scope,
                overwrite=body.overwrite,
                user_config_dir=state.user_config_dir,
            )
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=str(exc),
            ) from exc
        except FileExistsError as exc:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=str(exc),
            ) from exc

        if state.ws_manager.active_task_id is None:
            await asyncio.to_thread(state.agent_runner.invalidate_idle_process)
        log.log("HOST", f"Created {scope} skill {created['command']['trigger']}")
        return created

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
