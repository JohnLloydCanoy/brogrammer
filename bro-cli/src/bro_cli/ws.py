from __future__ import annotations

import asyncio
import logging
from collections import deque
from collections.abc import Awaitable, Callable
from typing import Annotated, Any, Literal, Union

from fastapi import WebSocket, WebSocketDisconnect
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError, model_validator

from bro_cli.activity_log import ActivityLog, preview_text

logger = logging.getLogger(__name__)

REPLAY_BUFFER_SIZE = 500
SHELL_MAX_CHARS = 500
AGENT_MAX_CHARS = 4000

EffortLevel = Literal["none", "low", "medium", "high", "xhigh", "max"]


class _StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class OrchestratorConfig(_StrictModel):
    planner: str | None = Field(default=None, min_length=1, max_length=128)
    executor: str | None = Field(default=None, min_length=1, max_length=128)

    @model_validator(mode="after")
    def _require_at_least_one(self) -> OrchestratorConfig:
        if self.planner is None and self.executor is None:
            raise ValueError("orchestrator must specify planner and/or executor")
        return self


class CommandMessage(_StrictModel):
    type: Literal["command"]
    task_id: str = Field(min_length=1)
    mode: Literal["shell", "agent"]
    agent_mode: Literal["safe", "auto"]
    text: str = Field(min_length=1, max_length=AGENT_MAX_CHARS)
    conversation_id: str | None = Field(default=None, min_length=1)
    model: str | None = Field(default=None, min_length=1, max_length=128)
    effort: EffortLevel | None = None
    orchestrator: OrchestratorConfig | None = None

    @model_validator(mode="after")
    def _enforce_shell_limit(self) -> CommandMessage:
        if self.mode == "shell" and len(self.text) > SHELL_MAX_CHARS:
            raise ValueError(f"shell commands are limited to {SHELL_MAX_CHARS} characters")
        return self


class ConfirmResponseMessage(_StrictModel):
    type: Literal["confirm_response"]
    action_id: str = Field(min_length=1)
    approved: bool


class RevertChangesMessage(_StrictModel):
    type: Literal["revert_changes"]
    task_id: str = Field(min_length=1)


class CancelMessage(_StrictModel):
    type: Literal["cancel"]
    task_id: str = Field(min_length=1)


class EndSessionMessage(_StrictModel):
    type: Literal["end_session"]


class ResumeStreamMessage(_StrictModel):
    type: Literal["resume_stream"]
    last_seq: int = Field(ge=0)


ClientMessage = Annotated[
    Union[
        CommandMessage,
        ConfirmResponseMessage,
        RevertChangesMessage,
        CancelMessage,
        EndSessionMessage,
        ResumeStreamMessage,
    ],
    Field(discriminator="type"),
]
_CLIENT_MESSAGE_ADAPTER: TypeAdapter[Any] = TypeAdapter(ClientMessage)

EmitFn = Callable[[dict[str, Any]], Awaitable[dict[str, Any]]]
CommandHandler = Callable[[CommandMessage, EmitFn], Awaitable[None]]
ConfirmHandler = Callable[[ConfirmResponseMessage], Awaitable[bool]]
RevertHandler = Callable[[RevertChangesMessage, EmitFn], Awaitable[None]]
EndSessionCallback = Callable[[], Awaitable[None] | None]


async def _default_command_handler(msg: CommandMessage, emit: EmitFn) -> None:
    await emit(
        {
            "type": "error",
            "task_id": msg.task_id,
            "message": f"{msg.mode} runner not configured",
        }
    )


class WsSessionManager:
    def __init__(
        self,
        session_boot_id: str,
        *,
        buffer_size: int = REPLAY_BUFFER_SIZE,
        command_handler: CommandHandler | None = None,
        confirm_handler: ConfirmHandler | None = None,
        revert_handler: RevertHandler | None = None,
        on_end_session: EndSessionCallback | None = None,
        activity_log: ActivityLog | None = None,
    ) -> None:
        self.session_boot_id = session_boot_id
        self._seq = 0
        self._buffer: deque[dict[str, Any]] = deque(maxlen=buffer_size)
        self._send_lock = asyncio.Lock()
        self._socket: WebSocket | None = None
        self._active_task_id: str | None = None
        self._active_task: asyncio.Task[None] | None = None
        self._command_handler = command_handler or _default_command_handler
        self._confirm_handler = confirm_handler
        self._revert_handler = revert_handler
        self._on_end_session = on_end_session
        self._activity_log = activity_log if activity_log is not None else ActivityLog(enabled=False)

    @property
    def current_seq(self) -> int:
        return self._seq

    @property
    def active_task_id(self) -> str | None:
        return self._active_task_id

    def attach(self, websocket: WebSocket) -> None:
        self._socket = websocket

    def detach(self, websocket: WebSocket) -> None:
        if self._socket is websocket:
            self._socket = None

    def _log_outbound_frame(self, frame: dict[str, Any]) -> None:
        frame_type = frame.get("type")
        task_id = frame.get("task_id") or "task"
        if frame_type == "done":
            plan_note = ", plan attached" if frame.get("plan_document") else ""
            self._activity_log.log(
                "OUT", f"Task {task_id} done (exit={frame.get('exit_code')}{plan_note})"
            )
        elif frame_type == "edit_summary":
            files = frame.get("files") or []
            self._activity_log.log("OUT", f"Task {task_id} edit summary ({len(files)} file(s))")
        elif frame_type == "revert_result":
            outcome = "reverted" if frame.get("reverted") else "not reverted"
            self._activity_log.log(
                "OUT", f"Task {task_id} {outcome}: {frame.get('message', '')}"
            )
        elif frame_type == "error":
            raw_task_id = frame.get("task_id")
            prefix = f"{raw_task_id}: " if raw_task_id else ""
            self._activity_log.log("ERR", f"{prefix}{frame.get('message', 'unknown error')}")

    async def emit(self, frame: dict[str, Any]) -> dict[str, Any]:
        async with self._send_lock:
            self._seq += 1
            stamped = {**frame, "seq": self._seq}
            self._buffer.append(stamped)
            if self._socket is not None:
                try:
                    await self._socket.send_json(stamped)
                except (WebSocketDisconnect, RuntimeError) as exc:
                    logger.debug("WS send failed; buffered seq=%d: %s", self._seq, exc)
                    self._socket = None
        self._log_outbound_frame(stamped)
        return stamped

    async def replay_since(self, last_seq: int) -> int:
        async with self._send_lock:
            if self._socket is None:
                return 0
            pending = [f for f in self._buffer if f["seq"] > last_seq]
            sent = 0
            for frame in pending:
                try:
                    await self._socket.send_json(frame)
                    sent += 1
                except (WebSocketDisconnect, RuntimeError) as exc:
                    logger.debug("WS replay interrupted at seq=%d: %s", frame["seq"], exc)
                    self._socket = None
                    break
            return sent

    async def handle_raw_message(self, raw: Any) -> bool:
        """Handle one parsed JSON message. Returns False if session ended."""
        try:
            msg = _CLIENT_MESSAGE_ADAPTER.validate_python(raw)
        except ValidationError as exc:
            task_id = raw.get("task_id") if isinstance(raw, dict) else None
            err: dict[str, Any] = {
                "type": "error",
                "message": f"invalid message: {exc.errors()[0]['msg']}",
            }
            if isinstance(task_id, str) and task_id:
                err["task_id"] = task_id
            await self.emit(err)
            return True

        if isinstance(msg, ResumeStreamMessage):
            sent = await self.replay_since(msg.last_seq)
            self._activity_log.log(
                "WS", f"Resumed stream from seq={msg.last_seq} (replayed {sent} frame(s))"
            )
            return True
        if isinstance(msg, CommandMessage):
            await self._handle_command(msg)
            return True
        if isinstance(msg, CancelMessage):
            await self._handle_cancel(msg)
            return True
        if isinstance(msg, ConfirmResponseMessage):
            await self._handle_confirm(msg)
            return True
        if isinstance(msg, RevertChangesMessage):
            await self._handle_revert(msg)
            return True
        await self._handle_end_session()
        return False

    async def _handle_command(self, msg: CommandMessage) -> None:
        if self._active_task_id is not None:
            await self.emit(
                {
                    "type": "error",
                    "task_id": msg.task_id,
                    "message": "task already running",
                }
            )
            return

        self._active_task_id = msg.task_id
        self._activity_log.log("IN", f"[{msg.mode}] ({msg.task_id}) {preview_text(msg.text)}")
        await self.emit(
            {
                "type": "ack",
                "task_id": msg.task_id,
                "session_boot_id": self.session_boot_id,
            }
        )
        self._active_task = asyncio.create_task(self._run_command(msg))

    async def _run_command(self, msg: CommandMessage) -> None:
        terminal_sent = False

        async def tracked_emit(frame: dict[str, Any]) -> dict[str, Any]:
            nonlocal terminal_sent
            if frame.get("type") in ("done", "error"):
                terminal_sent = True
                if self._active_task_id == msg.task_id:
                    self._active_task_id = None
                    self._active_task = None
            return await self.emit(frame)

        try:
            await self._command_handler(msg, tracked_emit)
        except asyncio.CancelledError:
            if not terminal_sent:
                await self.emit(
                    {"type": "error", "task_id": msg.task_id, "message": "task canceled"}
                )
        except Exception as exc:
            logger.exception("Command handler failed for task %s", msg.task_id)
            if not terminal_sent:
                await self.emit(
                    {
                        "type": "error",
                        "task_id": msg.task_id,
                        "message": str(exc) or exc.__class__.__name__,
                    }
                )
        finally:
            if self._active_task_id == msg.task_id:
                self._active_task_id = None
                self._active_task = None

    async def _handle_cancel(self, msg: CancelMessage) -> None:
        self._activity_log.log("IN", f"Cancel requested ({msg.task_id})")
        if self._active_task is not None and self._active_task_id == msg.task_id:
            self._active_task.cancel()
            return
        await self.emit(
            {
                "type": "error",
                "task_id": msg.task_id,
                "message": "no matching active task to cancel",
            }
        )

    async def _handle_confirm(self, msg: ConfirmResponseMessage) -> None:
        decision = "approved" if msg.approved else "denied"
        self._activity_log.log("IN", f"Confirm {decision} ({msg.action_id})")
        if self._confirm_handler is not None and await self._confirm_handler(msg):
            return
        await self.emit(
            {
                "type": "error",
                "message": f"no pending confirmation for action_id {msg.action_id}",
            }
        )

    async def _handle_revert(self, msg: RevertChangesMessage) -> None:
        self._activity_log.log("IN", f"Revert requested ({msg.task_id})")
        if self._revert_handler is not None:
            await self._revert_handler(msg, self.emit)
            return
        await self.emit(
            {
                "type": "revert_result",
                "task_id": msg.task_id,
                "reverted": False,
                "message": "revert handler not configured",
            }
        )

    async def _handle_end_session(self) -> None:
        self._activity_log.log("SESS", "Session ended by mobile client")
        if self._active_task is not None and not self._active_task.done():
            self._active_task.cancel()
            try:
                await asyncio.wait_for(asyncio.shield(self._active_task), timeout=2.0)
            except (asyncio.CancelledError, asyncio.TimeoutError) as exc:
                logger.debug("Active task ended during session shutdown: %s", exc)
        await self.emit({"type": "session_ended"})
        if self._on_end_session is not None:
            outcome = self._on_end_session()
            if asyncio.iscoroutine(outcome):
                await outcome
