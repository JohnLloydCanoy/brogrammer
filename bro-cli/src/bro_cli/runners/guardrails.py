from __future__ import annotations

import asyncio
import math
import os
import re
import shlex
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from bro_cli.api.schemas import ConfirmResponseMessage

DEFAULT_CONFIRM_TIMEOUT_SEC = 60.0

GuardrailAction = Literal["allow", "confirm", "block"]

_DESTRUCTIVE_COMMANDS = {
    "rm",
    "del",
    "rmdir",
    "rd",
    "ri",
    "remove-item",
    "erase",
    "chmod",
    "chown",
    "sudo",
    "su",
}
_DESTRUCTIVE_GIT_PATTERNS = (
    (re.compile(r"\bgit\b(?:\s+(?:-\S+(?:\s+\S+)?))*?\s+push\b.*(?:\s--force\b|\s-f\b|\s--force-with-lease\b)", re.I), "git push --force"),
    (re.compile(r"\bgit\b(?:\s+(?:-\S+(?:\s+\S+)?))*?\s+reset\b.*\s--hard\b", re.I), "git reset --hard"),
    (re.compile(r"\bgit\b(?:\s+(?:-\S+(?:\s+\S+)?))*?\s+clean\b.*\s-[a-z]*f", re.I), "git clean -f"),
    (re.compile(r"\bgit\b(?:\s+(?:-\S+(?:\s+\S+)?))*?\s+checkout\b.*\s--\s+\.(?:\s|$)", re.I), "git checkout -- ."),
    (re.compile(r"\bgit\b(?:\s+(?:-\S+(?:\s+\S+)?))*?\s+branch\b.*\s-D\b", re.I), "git branch -D"),
)
_UNSAFE_SHELL_OP_RE = re.compile(r"(?:>>|>|\|\||&&|\||;|\$\(|`|\(|\))")
_TRAVERSAL_RE = re.compile(r"""(?:^|[\\/\s'"])\.\.(?:$|[\\/\s'"])""")
_WIN_DRIVE_RE = re.compile(r"^[a-zA-Z]:[\\/]")
_SINGLE_SLASH_FLAG_RE = re.compile(r"^/[a-zA-Z0-9?]$")
_CONTROL_CHAR_RE = re.compile(r"[\x00-\x08\x0a-\x1f\x7f]")
_HOME_OR_ENV_PATH_RE = re.compile(
    r"^(?:~(?:[\\/]|$)|\$(?:\{?(?:HOME|USERPROFILE|TEMP|TMP|SYSTEMROOT|WINDIR)\}?|env:[A-Za-z0-9_]+)|%[A-Za-z0-9_]+%)",
    re.I,
)
_ENV_ASSIGN_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*=.*$")


@dataclass(frozen=True)
class GuardrailDecision:
    action: GuardrailAction
    reason: str = ""


def validate_path_in_project(path: Path, project_root: Path) -> bool:
    return path.resolve().is_relative_to(project_root.resolve())


def _tokenize(command: str) -> list[str]:
    try:
        return shlex.split(command, posix=(os.name != "nt"))
    except ValueError:
        return command.split()


def _has_symlink_escape(candidate: str, resolved_root: Path, cwd: Path) -> bool:
    if any(ch in candidate for ch in ("*", "?")):
        return False
    parts = Path(candidate).parts
    if not parts:
        return False
    cur = cwd
    saw_symlink = False
    for part in parts:
        if not part or part == ".":
            continue
        cur = cur / part
        try:
            if cur.is_symlink():
                saw_symlink = True
                break
        except OSError:
            break
    if not saw_symlink:
        return False
    try:
        return not (cwd / candidate).resolve().is_relative_to(resolved_root)
    except OSError:
        return True


def _find_external_path(tokens: list[str], project_root: Path, cwd: Path) -> str | None:
    resolved_root = project_root.resolve()
    candidates: list[str] = []
    for raw in tokens:
        token = raw.strip("\"'")
        if not token:
            continue
        if token.startswith("-"):
            if "=" in token:
                value = token.split("=", 1)[1].strip("\"'")
                if value:
                    candidates.append(value)
            continue
        candidates.append(token)

    for candidate in candidates:
        if not candidate or "://" in candidate:
            continue
        if _HOME_OR_ENV_PATH_RE.match(candidate):
            return candidate
        is_abs = (
            bool(_WIN_DRIVE_RE.match(candidate))
            or candidate.startswith("\\\\")
            or (candidate.startswith("/") and not _SINGLE_SLASH_FLAG_RE.match(candidate))
        )
        if is_abs:
            if os.name != "nt" and (_WIN_DRIVE_RE.match(candidate) or candidate.startswith("\\\\")):
                return candidate
            try:
                if not Path(candidate).resolve().is_relative_to(resolved_root):
                    return candidate
            except OSError:
                return candidate
        elif _has_symlink_escape(candidate, resolved_root, cwd):
            return candidate
    return None


def inspect_shell_command(
    command: str,
    project_root: Path,
    cwd: Path,
) -> GuardrailDecision:
    if _CONTROL_CHAR_RE.search(command):
        return GuardrailDecision("block", "Command contains disallowed control characters.")

    tokens = _tokenize(command)
    external_path = _find_external_path(tokens, project_root, cwd)
    if external_path is not None:
        return GuardrailDecision("block", f"Path escapes project root: {external_path}")

    # Check destructive git commands first for specific reason strings.
    for pattern, label in _DESTRUCTIVE_GIT_PATTERNS:
        if pattern.search(command):
            return GuardrailDecision("confirm", f"Destructive command requires confirmation: {label}")

    # Check destructive command verbs at command positions (start or after separators),
    # skipping env-var assignments (`FOO=1 rm`) and PowerShell call operator (`& "rm"`).
    cmd_positions = [0]
    for idx, tok in enumerate(tokens[:-1]):
        if tok in (";", "&&", "||", "|", "&"):
            cmd_positions.append(idx + 1)
    for pos in cmd_positions:
        while pos < len(tokens):
            raw = tokens[pos].strip("\"'")
            if raw == "&" or _ENV_ASSIGN_RE.match(raw):
                pos += 1
                continue
            break
        verb = tokens[pos].strip("\"'").lower() if pos < len(tokens) else ""
        if verb in _DESTRUCTIVE_COMMANDS:
            return GuardrailDecision(
                "confirm", f"Destructive command requires confirmation: {verb}"
            )

    if _UNSAFE_SHELL_OP_RE.search(command):
        return GuardrailDecision(
            "confirm", "Shell redirect or command chaining requires confirmation."
        )

    if _TRAVERSAL_RE.search(command):
        if len(tokens) == 2 and tokens[0].lower() in ("cd", "set-location", "sl", "chdir"):
            target = (cwd / tokens[1].strip("\"'")).resolve()
            if not target.is_relative_to(project_root.resolve()):
                return GuardrailDecision("block", "cwd escapes project root")
            return GuardrailDecision("allow")
        return GuardrailDecision("confirm", "Path traversal ('..') requires confirmation.")

    return GuardrailDecision("allow")


class ConfirmationManager:
    def __init__(self, timeout_sec: float = DEFAULT_CONFIRM_TIMEOUT_SEC) -> None:
        self.timeout_sec = timeout_sec
        self._pending: dict[str, asyncio.Future[bool]] = {}

    async def request_confirmation(
        self,
        task_id: str,
        reason: str,
        emit: Callable[[dict[str, Any]], Awaitable[Any]],
        *,
        tab_id: str | None = None,
    ) -> tuple[bool, str]:
        action_id = str(uuid.uuid4())
        future: asyncio.Future[bool] = asyncio.get_running_loop().create_future()
        self._pending[action_id] = future

        payload: dict[str, object] = {
            "type": "confirm_request",
            "task_id": task_id,
            "action_id": action_id,
            "reason": reason,
            "expires_in_sec": max(1, int(math.ceil(self.timeout_sec))),
        }
        if tab_id is not None:
            payload["tab_id"] = tab_id
        await emit(payload)
        try:
            approved = await asyncio.wait_for(future, timeout=self.timeout_sec)
        except TimeoutError:
            return False, f"confirmation timed out after {self.timeout_sec:g}s"
        finally:
            pending = self._pending.pop(action_id, None)
            if pending is not None and not pending.done():
                pending.cancel()

        if approved:
            return True, ""
        return False, "command denied by user"

    async def resolve(self, msg: ConfirmResponseMessage) -> bool:
        future = self._pending.get(msg.action_id)
        if future is None or future.done():
            return False
        future.set_result(msg.approved)
        return True

    def cancel_all(self) -> None:
        for future in list(self._pending.values()):
            if not future.done():
                future.cancel()
        self._pending.clear()
