from __future__ import annotations

import asyncio
import inspect
import json
import logging
import re
import shutil
import time
from collections import deque
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from bro_cli.api.schemas import CONVERSATION_ID_RE, CommandMessage, EffortLevel, OrchestratorConfig
from bro_cli.api.ws import EmitFn
from bro_cli.services.daemon import terminate_process_tree
from bro_cli.services.state import context_map_path, upsert_session

logger = logging.getLogger(__name__)

DEFAULT_PRINT_TIMEOUT = "5m"
DEFAULT_TURN_TIMEOUT_GRACE_SEC = 15.0
DEFAULT_FALLBACK_TURN_TIMEOUT_SEC = 315.0
_DURATION_RE = re.compile(r"^\s*(\d+(?:\.\d+)?)\s*(ms|s|m|h)?\s*$", re.IGNORECASE)
_UNIT_SECONDS = {"ms": 0.001, "s": 1.0, "m": 60.0, "h": 3600.0}
MAX_CONTEXT_FILES = 100
STREAM_LINE_LIMIT = 1024 * 1024


def parse_duration_seconds(raw: str) -> float:
    """Parse a positive duration string like '5m', '90s', '1h', or '500ms' into seconds."""
    match = _DURATION_RE.match(raw)
    if match is None:
        raise ValueError(f"Invalid duration string: {raw!r}")
    amount = float(match.group(1))
    unit = (match.group(2) or "s").lower()
    seconds = amount * _UNIT_SECONDS[unit]
    if seconds <= 0:
        raise ValueError(f"Duration must be positive: {raw!r}")
    return seconds
PLAN_COMMAND = "/plan"
_PLAN_COMMANDS = frozenset({"/plan", "/planning", "/gardener-plan"})
_PLAN_REVISION_RE = re.compile(
    r"\b(?:revise|update|edit|modify|change|refine|adjust|rewrite)\b[\s\S]{0,60}\bplan\b"
    r"|\bplan\b[\s\S]{0,40}\b(?:revise|revised|update|updated|edit|modify|change|refine|rewrite)\b",
    re.IGNORECASE,
)
_SLASH_COMMAND_RE = re.compile(r"^/[A-Za-z0-9][A-Za-z0-9._:-]*(?:\s|$)")
PLAN_ARTIFACT_NAME = "implementation_plan.md"
_IGNORED_PLAN_ARTIFACTS = frozenset({"walkthrough.md"})
_SAFE_CONVERSATION_ID = CONVERSATION_ID_RE
_PLAN_MTIME_TOLERANCE_SEC = 0.05

AgentMode = Literal["safe", "auto"]
ArgvBuilder = Callable[..., list[str]]
TurnSuccessHook = Callable[[str, str, str, EmitFn], Awaitable[None]]


@dataclass(frozen=True)
class AgentTurnResult:
    conversation_id: str | None
    status: str
    response: str
    error: str | None = None
    denied_actions: tuple[str, ...] = ()


def build_agy_argv(
    agent_mode: AgentMode,
    conversation_id: str | None = None,
    *,
    print_timeout: str = DEFAULT_PRINT_TIMEOUT,
    agy_bin: str = "agy",
    model: str | None = None,
    effort: EffortLevel | None = None,
    orchestrator: OrchestratorConfig | None = None,
) -> list[str]:
    resolved_bin = shutil.which(agy_bin) or agy_bin
    argv = [
        resolved_bin,
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--print-timeout",
        print_timeout,
    ]
    if agent_mode == "auto":
        argv.extend(["--dangerously-skip-permissions", "--sandbox"])
    else:
        argv.extend(["--mode", "accept-edits"])
    if model:
        argv.extend(["--model", model])
    if effort and (model is None or not model.lower().endswith(f"-{effort.lower()}")):
        argv.extend(["--effort", effort])
    if orchestrator is not None:
        orch_settings: dict[str, str] = {}
        if orchestrator.planner is not None:
            orch_settings["planner"] = orchestrator.planner
        if orchestrator.executor is not None:
            orch_settings["executor"] = orchestrator.executor
        if orch_settings:
            argv.extend(
                [
                    "--settings",
                    json.dumps({"orchestrator": orch_settings}, separators=(",", ":")),
                ]
            )
    if conversation_id is not None:
        if _SAFE_CONVERSATION_ID.fullmatch(conversation_id) is None:
            raise ValueError(f"Invalid conversation_id: {conversation_id!r}")
        argv.extend(["--resume", conversation_id])
    return argv


def _load_context_files(project_root: Path) -> list[str]:
    path = context_map_path(project_root)
    if not path.exists():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        logger.warning("Failed to read context-map.json: %s", exc)
        return []
    files = data.get("files")
    return [str(f) for f in files[:MAX_CONTEXT_FILES]] if isinstance(files, list) else []


def is_slash_command(text: str) -> bool:
    """Return True when the prompt begins with an agy slash command or skill trigger."""
    return bool(_SLASH_COMMAND_RE.match(text.strip()))


def is_plan_command(text: str) -> bool:
    """Return True when the prompt begins with a planning slash command."""
    parts = text.strip().split(None, 1)
    if not parts:
        return False
    cmd = parts[0].lower()
    return cmd in _PLAN_COMMANDS or (
        cmd.startswith("/") and (cmd.endswith(":gardener-plan") or cmd.endswith(":plan"))
    )


def is_plan_revision_prompt(text: str) -> bool:
    """Return True when the prompt asks to revise or update an existing plan."""
    return bool(_PLAN_REVISION_RE.search(text.strip()))


def find_recent_plan_artifact(
    brain_dir: Path,
    since: float,
    conversation_id: str | None = None,
) -> Path | None:
    """Locate the newest plan markdown artifact updated since ``since``."""
    if not brain_dir.is_dir():
        return None
    if conversation_id is not None:
        if _SAFE_CONVERSATION_ID.fullmatch(conversation_id) is None:
            return None
        conv_dirs = [brain_dir / conversation_id]
    else:
        try:
            conv_dirs = [
                entry
                for entry in brain_dir.iterdir()
                if entry.is_dir() and _SAFE_CONVERSATION_ID.fullmatch(entry.name) is not None
            ]
        except OSError as exc:
            logger.warning("Failed to scan brain dir %s: %s", brain_dir, exc)
            return None

    candidates: list[tuple[float, Path]] = []
    for conv_dir in conv_dirs:
        if not conv_dir.is_dir():
            continue
        try:
            entries = list(conv_dir.iterdir())
        except OSError as exc:
            logger.warning("Failed to list artifact dir %s: %s", conv_dir, exc)
            continue
        for entry in entries:
            if (
                not entry.is_file()
                or entry.suffix.lower() != ".md"
                or entry.name.lower() in _IGNORED_PLAN_ARTIFACTS
            ):
                continue
            try:
                mtime = entry.stat().st_mtime
            except OSError as exc:
                logger.warning("Failed to stat artifact %s: %s", entry, exc)
                continue
            if mtime >= since - _PLAN_MTIME_TOLERANCE_SEC:
                candidates.append((mtime, entry))

    if not candidates:
        return None
    named_plans = [item for item in candidates if item[1].name.lower() == PLAN_ARTIFACT_NAME]
    if named_plans:
        return max(named_plans, key=lambda item: item[0])[1]
    return max(candidates, key=lambda item: item[0])[1]


def compute_missing_response_tail(
    streamed_last: str, full_response: str, streamed_all: str = ""
) -> str | None:
    """Return the unstreamed suffix of full_response, or None to avoid duplication."""
    if not full_response.strip():
        return None
    if not streamed_last:
        if streamed_all and full_response.strip() in streamed_all:
            return None
        return full_response
    if full_response.startswith(streamed_last):
        tail = full_response[len(streamed_last) :]
        return tail if tail else None
    if len(streamed_last) >= 4:
        idx = full_response.find(streamed_last)
        if idx != -1:
            tail = full_response[idx + len(streamed_last) :]
            return tail if tail else None
    return None


def format_user_turn_ndjson(prompt: str, context_files: list[str] | None = None) -> bytes:
    content = prompt
    if context_files:
        file_list = "\n".join(f"- {path}" for path in context_files)
        if is_slash_command(prompt):
            content = f"{prompt}\n\n[Project files]\n{file_list}"
        else:
            content = f"[Project files]\n{file_list}\n\n[User request]\n{prompt}"
    payload = {"event": "user", "message": {"content": content}}
    return (json.dumps(payload, separators=(",", ":")) + "\n").encode("utf-8")


async def _drain_stderr(stream: asyncio.StreamReader | None, tail: deque[str]) -> None:
    if stream is None:
        return
    while True:
        line = await stream.readline()
        if not line:
            break
        text = line.decode("utf-8", errors="replace").strip()
        if text:
            tail.append(text)


class AgentRunner:
    def __init__(
        self,
        project_root: Path,
        *,
        agy_bin: str = "agy",
        print_timeout: str = DEFAULT_PRINT_TIMEOUT,
        turn_timeout_sec: float | None = None,
        argv_builder: ArgvBuilder | None = None,
        on_turn_success: TurnSuccessHook | None = None,
        agy_brain_dir: Path | None = None,
    ) -> None:
        self.project_root = project_root.resolve()
        self.agy_bin = agy_bin
        self.print_timeout = print_timeout
        if turn_timeout_sec is not None:
            if turn_timeout_sec <= 0:
                raise ValueError(f"turn_timeout_sec must be positive, got {turn_timeout_sec!r}")
            self._turn_timeout_sec = float(turn_timeout_sec)
        else:
            try:
                self._turn_timeout_sec = (
                    parse_duration_seconds(print_timeout) + DEFAULT_TURN_TIMEOUT_GRACE_SEC
                )
            except ValueError as exc:
                logger.warning(
                    "Invalid print_timeout %r (%s); falling back to %.0fs turn timeout.",
                    print_timeout,
                    exc,
                    DEFAULT_FALLBACK_TURN_TIMEOUT_SEC,
                )
                self._turn_timeout_sec = DEFAULT_FALLBACK_TURN_TIMEOUT_SEC
        self._argv_builder = argv_builder or self._default_argv
        self._argv_builder_accepts_model_opts = (
            len(inspect.signature(self._argv_builder).parameters) >= 5
        )
        self.on_turn_success = on_turn_success
        self._agy_brain_dir = agy_brain_dir or (Path.home() / ".gemini" / "antigravity-cli" / "brain")
        self._proc: asyncio.subprocess.Process | None = None
        self._stderr_task: asyncio.Task[None] | None = None
        self._stderr_tail: deque[str] = deque(maxlen=20)
        self._active_key: tuple[
            AgentMode, str | None, EffortLevel | None, str | None, str | None
        ] | None = None
        self._conversation_id: str | None = None

    def _default_argv(
        self,
        mode: AgentMode,
        conversation_id: str | None,
        model: str | None = None,
        effort: EffortLevel | None = None,
        orchestrator: OrchestratorConfig | None = None,
    ) -> list[str]:
        return build_agy_argv(
            mode,
            conversation_id,
            print_timeout=self.print_timeout,
            agy_bin=self.agy_bin,
            model=model,
            effort=effort,
            orchestrator=orchestrator,
        )

    @property
    def active_conversation_id(self) -> str | None:
        return self._conversation_id

    def kill_active(self) -> None:
        if self._proc is not None:
            if self._proc.returncode is None and self._proc.pid is not None:
                terminate_process_tree(self._proc.pid, timeout=1.5)
            self._proc = None
        if self._stderr_task is not None and not self._stderr_task.done():
            self._stderr_task.cancel()
        self._stderr_task = None
        self._active_key = None
        self._conversation_id = None

    async def akill_active(self) -> None:
        """Terminate the active subprocess tree off the event loop."""
        proc = self._proc
        stderr_task = self._stderr_task
        self._proc = None
        self._stderr_task = None
        self._active_key = None
        self._conversation_id = None
        if stderr_task is not None and not stderr_task.done():
            stderr_task.cancel()
        if proc is not None and proc.returncode is None and proc.pid is not None:
            await asyncio.to_thread(terminate_process_tree, proc.pid, timeout=1.5)

    def invalidate_idle_process(self) -> None:
        """Drop a warm subprocess so newly created skills are discovered on the next turn."""
        self.kill_active()

    async def _ensure_process(
        self,
        agent_mode: AgentMode,
        conversation_id: str | None,
        *,
        model: str | None = None,
        effort: EffortLevel | None = None,
        orchestrator: OrchestratorConfig | None = None,
    ) -> tuple[asyncio.subprocess.Process, bool]:
        requested_key = (
            agent_mode,
            model,
            effort,
            orchestrator.planner if orchestrator else None,
            orchestrator.executor if orchestrator else None,
        )
        reusable = (
            self._proc is not None
            and self._proc.returncode is None
            and self._active_key == requested_key
            and conversation_id is not None
            and conversation_id == self._conversation_id
        )
        if reusable and self._proc is not None:
            return self._proc, False

        await self.akill_active()
        self._stderr_tail.clear()
        if self._argv_builder_accepts_model_opts:
            argv = self._argv_builder(agent_mode, conversation_id, model, effort, orchestrator)
        else:
            argv = self._argv_builder(agent_mode, conversation_id)
        proc = await asyncio.create_subprocess_exec(
            *argv,
            cwd=self.project_root,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            limit=STREAM_LINE_LIMIT,
        )
        self._proc = proc
        self._active_key = requested_key
        self._conversation_id = conversation_id
        self._stderr_task = asyncio.create_task(_drain_stderr(proc.stderr, self._stderr_tail))
        return proc, True

    async def _handle_event(
        self,
        event_obj: dict[str, Any],
        msg: CommandMessage,
        emit: EmitFn,
    ) -> AgentTurnResult | None:
        event_type = event_obj.get("event")
        if event_type == "init":
            cid = event_obj.get("conversation_id")
            if isinstance(cid, str) and cid:
                self._conversation_id = cid
                await asyncio.to_thread(upsert_session, self.project_root, cid, last_prompt=msg.text)
            return None

        if event_type == "step_update":
            update = event_obj.get("step_update") or {}
            step_type = update.get("step_type")
            if step_type == "agent_response":
                delta = update.get("text_delta")
                if isinstance(delta, str) and delta:
                    await emit(
                        {
                            "type": "output_chunk",
                            "task_id": msg.task_id,
                            "stream": "agent",
                            "data": delta,
                        }
                    )
            elif step_type == "tool" and update.get("state") == "ACTIVE":
                tool_name = update.get("tool_name")
                if isinstance(tool_name, str) and tool_name:
                    await emit(
                        {
                            "type": "output_chunk",
                            "task_id": msg.task_id,
                            "stream": "agent",
                            "data": f"[tool] {tool_name}\n",
                        }
                    )
            elif step_type == "tool" and update.get("state") == "ERROR":
                tool_name = update.get("tool_name") or "tool"
                err_info = (update.get("tool_info") or {}).get("error") or {}
                raw_msg = str(err_info.get("message") or "tool failed").splitlines()[0].strip()
                await emit(
                    {
                        "type": "output_chunk",
                        "task_id": msg.task_id,
                        "stream": "stderr",
                        "data": f"[tool error] {tool_name}: {raw_msg}\n",
                    }
                )
            return None

        if event_type == "result":
            res = event_obj.get("result") or {}
            cid = res.get("conversation_id") or self._conversation_id
            if isinstance(cid, str) and cid:
                self._conversation_id = cid
                await asyncio.to_thread(upsert_session, self.project_root, cid, last_prompt=msg.text)
            denied: list[str] = []
            for item in res.get("denied_actions") or []:
                if isinstance(item, dict):
                    label = item.get("display_name") or item.get("action")
                    if isinstance(label, str) and label:
                        denied.append(label)
            return AgentTurnResult(
                conversation_id=cid if isinstance(cid, str) and cid else None,
                status=str(res.get("status") or "ERROR"),
                response=str(res.get("response") or ""),
                error=str(res["error"]) if res.get("error") else None,
                denied_actions=tuple(denied),
            )

        return None

    def _find_plan_artifact(self, conversation_id: str | None, since: float) -> Path | None:
        """Locate the plan markdown artifact updated during the current turn."""
        if not conversation_id:
            return None
        return find_recent_plan_artifact(self._agy_brain_dir, since, conversation_id=conversation_id)

    def _resolve_plan_document(
        self, msg: CommandMessage, turn_result: AgentTurnResult, since: float
    ) -> str | None:
        """Return the generated plan artifact (or inline reply for explicit /plan turns)."""
        explicit_plan = is_plan_command(msg.text)
        plan_revision = not explicit_plan and is_plan_revision_prompt(msg.text)
        if not explicit_plan and not plan_revision:
            return None
        artifact = self._find_plan_artifact(turn_result.conversation_id, since)
        if artifact is not None:
            try:
                content = artifact.read_text(encoding="utf-8")
                if content.strip():
                    return content
            except OSError as exc:
                logger.warning("Failed to read plan artifact %s: %s", artifact, exc)
        if explicit_plan and turn_result.response.strip():
            return turn_result.response
        return None

    async def run(self, msg: CommandMessage, emit: EmitFn) -> AgentTurnResult:
        turn_started_at = time.time()
        try:
            async with asyncio.timeout(self._turn_timeout_sec):
                proc, spawned_new = await self._ensure_process(
                    msg.agent_mode,
                    msg.conversation_id,
                    model=msg.model,
                    effort=msg.effort,
                    orchestrator=msg.orchestrator,
                )
                if proc.stdin is None or proc.stdout is None:
                    raise RuntimeError("agy subprocess pipes are unavailable")

                context_files = (
                    await asyncio.to_thread(_load_context_files, self.project_root)
                    if spawned_new and msg.conversation_id is None
                    else None
                )
                proc.stdin.write(format_user_turn_ndjson(msg.text, context_files=context_files))
                await proc.stdin.drain()

                turn_result: AgentTurnResult | None = None
                streamed_parts: list[str] = []
                current_step_parts: list[str] = []
                last_response_step_index: Any = None
                while True:
                    raw_line = await proc.stdout.readline()
                    if not raw_line:
                        break
                    text_line = raw_line.decode("utf-8", errors="replace").strip()
                    if not text_line:
                        continue
                    try:
                        event_obj = json.loads(text_line)
                    except json.JSONDecodeError as exc:
                        logger.warning("Skipping malformed agy NDJSON line: %s", exc)
                        continue
                    if isinstance(event_obj, dict):
                        if event_obj.get("event") == "step_update":
                            upd = event_obj.get("step_update") or {}
                            step_type = upd.get("step_type")
                            if step_type == "agent_response":
                                step_index = upd.get("step_index")
                                if (
                                    step_index is not None
                                    and last_response_step_index is not None
                                    and step_index != last_response_step_index
                                ):
                                    current_step_parts.clear()
                                if step_index is not None:
                                    last_response_step_index = step_index
                                delta = upd.get("text_delta")
                                if isinstance(delta, str) and delta:
                                    streamed_parts.append(delta)
                                    current_step_parts.append(delta)
                            elif step_type == "tool":
                                current_step_parts.clear()
                        turn_result = await self._handle_event(event_obj, msg, emit)
                        if turn_result is not None:
                            break
        except asyncio.CancelledError:
            self.kill_active()
            raise
        except TimeoutError:
            cid = self._conversation_id
            await self.akill_active()
            err_msg = f"agent turn timed out after {self._turn_timeout_sec:g}s"
            await emit({"type": "error", "task_id": msg.task_id, "message": err_msg})
            return AgentTurnResult(
                conversation_id=cid, status="TIMEOUT", response="", error=err_msg
            )
        except (BrokenPipeError, ConnectionResetError, OSError, ValueError) as exc:
            cid = self._conversation_id
            await self.akill_active()
            detail = (
                "agy output line exceeded maximum size limit"
                if isinstance(exc, ValueError)
                else (str(exc) or exc.__class__.__name__)
            )
            await emit({"type": "error", "task_id": msg.task_id, "message": detail})
            return AgentTurnResult(
                conversation_id=cid, status="ERROR", response="", error=detail
            )

        if turn_result is None:
            err_msg = self._stderr_tail[-1] if self._stderr_tail else "agy exited without result"
            await self.akill_active()
            await emit({"type": "error", "task_id": msg.task_id, "message": err_msg})
            return AgentTurnResult(
                conversation_id=None, status="ERROR", response="", error=err_msg
            )

        if turn_result.status == "SUCCESS":
            if turn_result.denied_actions and not turn_result.response.strip():
                actions = ", ".join(turn_result.denied_actions)
                await emit(
                    {
                        "type": "output_chunk",
                        "task_id": msg.task_id,
                        "stream": "stderr",
                        "data": (
                            f"Blocked in Safe mode ({actions} requires permission). "
                            "Switch to Full-Auto mode to allow agent commands.\n"
                        ),
                    }
                )
            else:
                missing_tail = compute_missing_response_tail(
                    "".join(current_step_parts),
                    turn_result.response,
                    "".join(streamed_parts),
                )
                if missing_tail:
                    await emit(
                        {
                            "type": "output_chunk",
                            "task_id": msg.task_id,
                            "stream": "agent",
                            "data": missing_tail,
                        }
                    )
            if self.on_turn_success is not None and turn_result.conversation_id:
                await self.on_turn_success(
                    msg.task_id, turn_result.conversation_id, turn_result.response, emit
                )
            done_frame: dict[str, Any] = {"type": "done", "task_id": msg.task_id, "exit_code": 0}
            plan_document = await asyncio.to_thread(
                self._resolve_plan_document, msg, turn_result, turn_started_at
            )
            if plan_document:
                done_frame["plan_document"] = plan_document
            await emit(done_frame)
            return turn_result

        err_msg = turn_result.error or f"agent turn failed ({turn_result.status})"
        await self.akill_active()
        await emit({"type": "error", "task_id": msg.task_id, "message": err_msg})
        return turn_result
