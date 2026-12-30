from __future__ import annotations

import asyncio
import logging
import time
from pathlib import Path
from typing import Any

from bro_cli.api.schemas import CommandMessage, RevertChangesMessage
from bro_cli.api.ws import EmitFn
from bro_cli.common import format_model_label
from bro_cli.runners.agent_runner import AgentRunner
from bro_cli.runners.guardrails import ConfirmationManager, inspect_shell_command
from bro_cli.runners.shell_runner import ShellRunner
from bro_cli.services.activity_log import ActivityLog
from bro_cli.services.agy_info import AgyInfoError, AgyInfoService, format_quota_summary
from bro_cli.services.attachments import AttachmentStore, format_prompt_with_attachments
from bro_cli.services.git_revert import TurnChangeTracker
from bro_cli.services.state import append_usage_record

logger = logging.getLogger(__name__)


class TurnDispatcher:
    """Coordinate shell/agent execution, edit summaries, usage accounting, and reverts."""

    def __init__(
        self,
        *,
        project_root: Path,
        api_key: str,
        shell_runner: ShellRunner,
        agent_runner: AgentRunner,
        change_tracker: TurnChangeTracker,
        confirm_manager: ConfirmationManager,
        activity_log: ActivityLog,
        agy_info: AgyInfoService,
        log_quota: bool,
        attachment_store: AttachmentStore | None = None,
    ) -> None:
        self.project_root = project_root
        self.api_key = api_key
        self.shell_runner = shell_runner
        self.agent_runner = agent_runner
        self.change_tracker = change_tracker
        self.confirm_manager = confirm_manager
        self.activity_log = activity_log
        self.agy_info = agy_info
        self.log_quota = log_quota
        self.attachment_store = attachment_store

    async def emit_edit_summary(
        self, task_id: str, conversation_id: str, response: str, emit: EmitFn
    ) -> None:
        self.activity_log.log("SESS", f"Active conversation {conversation_id[:8]}")
        summary_frame = await asyncio.to_thread(
            self.change_tracker.finish_turn, task_id, conversation_id, response
        )
        await emit(summary_frame)

    async def run_shell_turn(self, msg: CommandMessage, emit: EmitFn) -> None:
        decision = inspect_shell_command(msg.text, self.project_root, self.shell_runner.cwd)
        if decision.action == "block":
            self.activity_log.log("GUARD", f"Blocked shell command ({msg.task_id}): {decision.reason}")
            await emit({"type": "error", "task_id": msg.task_id, "message": decision.reason})
            return
        if decision.action == "confirm":
            self.activity_log.log(
                "GUARD", f"Confirmation required ({msg.task_id}): {decision.reason}"
            )
            approved, denial_reason = await self.confirm_manager.request_confirmation(
                msg.task_id, decision.reason, emit
            )
            if not approved:
                self.activity_log.log(
                    "GUARD", f"Confirmation denied ({msg.task_id}): {denial_reason}"
                )
                await emit({"type": "error", "task_id": msg.task_id, "message": denial_reason})
                return
            self.activity_log.log("GUARD", f"Confirmation approved ({msg.task_id})")
        self.activity_log.log("RUN", f"Shell task {msg.task_id} started")
        await self.shell_runner.run(msg.task_id, msg.text, emit)

    async def _log_post_turn_quota(self) -> None:
        if not (self.activity_log.enabled or self.log_quota):
            return
        try:
            usage_payload = await self.agy_info.get_usage()
            self.activity_log.log("QUOTA", format_quota_summary(usage_payload))
        except AgyInfoError as exc:
            logger.debug("Skipping post-turn quota snapshot: %s", exc)

    async def _persist_turn_record(
        self,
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
            self.project_root,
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
            extra_secrets=(self.api_key,),
        )
        if msg.mode == "agent":
            self.activity_log.log(
                "OUT",
                f"Agent {msg.task_id} {turn_status} in {duration_ms / 1000:.1f}s "
                f"(model={model_label}, files={files_changed})",
            )

    async def dispatch(self, msg: CommandMessage, emit: EmitFn) -> None:
        if msg.attachment_ids:
            if self.attachment_store is None:
                await emit(
                    {
                        "type": "error",
                        "task_id": msg.task_id,
                        "message": "attachment store not configured",
                    }
                )
                return
            try:
                rel_paths = self.attachment_store.resolve_rel_paths(msg.attachment_ids)
                effective_text = format_prompt_with_attachments(
                    msg.text,
                    rel_paths,
                    provider="shell" if msg.mode == "shell" else "agent",
                )
            except (KeyError, ValueError) as exc:
                await emit({"type": "error", "task_id": msg.task_id, "message": str(exc)})
                return
            msg = msg.model_copy(update={"text": effective_text})

        started = time.monotonic()
        turn_status = "ok"
        exit_code: int | None = None
        files_changed = 0
        resolved_cid = msg.conversation_id
        orch_dict = (
            msg.orchestrator.model_dump(exclude_none=True)
            if msg.orchestrator is not None
            else None
        )
        model_label = format_model_label(msg.model, msg.effort, orch_dict)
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
                await self.run_shell_turn(msg, recording_emit)
            else:
                if msg.conversation_id:
                    self.activity_log.log("SESS", f"Resuming conversation {msg.conversation_id[:8]}")
                self.activity_log.log(
                    "RUN",
                    f"Agent task {msg.task_id} ({msg.agent_mode}, model={model_label}) started",
                )
                await asyncio.to_thread(self.change_tracker.begin_turn, msg.task_id)
                result = await self.agent_runner.run(msg, recording_emit)
                if result.conversation_id:
                    resolved_cid = result.conversation_id
        except asyncio.CancelledError:
            turn_status = "canceled"
            raise
        except Exception:
            turn_status = "error"
            raise
        finally:
            if msg.mode == "agent":
                self.change_tracker.discard_turn(msg.task_id)
            duration_ms = int((time.monotonic() - started) * 1000)
            await self._persist_turn_record(
                msg,
                turn_status=turn_status,
                duration_ms=duration_ms,
                exit_code=exit_code,
                files_changed=files_changed,
                resolved_cid=resolved_cid,
                model_label=model_label,
            )

        if msg.mode == "agent" and turn_status == "ok":
            await self._log_post_turn_quota()
        if pending_terminal is not None:
            await emit(pending_terminal)

    async def revert(self, msg: RevertChangesMessage, emit: EmitFn) -> None:
        result_frame = await asyncio.to_thread(self.change_tracker.revert, msg.task_id)
        await emit(result_frame)
