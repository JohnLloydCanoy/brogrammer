from __future__ import annotations

import asyncio
import logging
import os
import re
import shutil
import subprocess
import sys
import time
import uuid
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol

import psutil

from bro_cli.api.schemas import EffortLevel, TerminalProvider
from bro_cli.common import utc_now_iso
from bro_cli.middleware import TabChatMiddleware
from bro_cli.middleware.adapters.agy import (
    extract_cli_prompt_line,
    is_clear_conversation_prompt,
)
from bro_cli.middleware.adapters.common import (
    detect_write_in_prompt,
    is_bare_prompt_line,
    parse_prompt_and_command,
)
from bro_cli.middleware.types import ChatOutputBlock, TerminalChatStatePayload
from bro_cli.runners.agent_runner import (
    find_recent_plan_artifact,
    is_plan_command,
    is_plan_revision_prompt,
)
from bro_cli.runners.guardrails import ConfirmationManager, inspect_shell_command
from bro_cli.runners.model_switcher import switch_terminal_model
from bro_cli.services.activity_log import ActivityLog
from bro_cli.services.attachments import format_prompt_with_attachments
from bro_cli.services.daemon import terminate_process_tree
from bro_cli.services.git_revert import TurnChangeTracker
from bro_cli.services.process_control import get_default_process_job

logger = logging.getLogger(__name__)

_ANSI_CSI_RE = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]")
_MAX_PENDING_LINE_CHARS = 16_000

MAX_TABS = 6
ECO_MAX_TABS = 2
TAB_BUFFER_BYTES = 262_144
PROVIDER_POLL_SEC = 1.0
IDLE_PROVIDER_POLL_SEC = 5.0
ECO_IDLE_PROVIDER_POLL_SEC = 8.0
IDLE_BACKOFF_AFTER_SEC = 10.0
CHAT_STATE_DEBOUNCE_SEC = 0.15
ECO_CHAT_STATE_DEBOUNCE_SEC = 0.25
OUTPUT_COALESCE_SEC = 0.025
OUTPUT_COALESCE_MAX_CHARS = 16_384
DEFAULT_COLS = 80
DEFAULT_ROWS = 24

EmitFn = Callable[[dict[str, Any]], Awaitable[dict[str, Any]]]
ProviderDetector = Callable[[int | None], TerminalProvider]
ShellResolver = Callable[[], list[str]]

_CLAUDE_NAMES = frozenset({"claude", "claude.exe", "claude.cmd", "claude.ps1"})
_CODEX_NAMES = frozenset({"codex", "codex.exe", "codex.cmd", "codex.ps1"})
_AGY_NAMES = frozenset({"agy", "agy.exe", "agy.cmd", "agy.ps1"})
_WRAPPER_PROCESS_NAMES = frozenset(
    {
        "node",
        "node.exe",
        "python",
        "python.exe",
        "python3",
        "python3.exe",
        "cmd",
        "cmd.exe",
        "pwsh",
        "pwsh.exe",
        "powershell",
        "powershell.exe",
        "sh",
        "bash",
        "zsh",
    }
)


def resolve_default_shell() -> list[str]:
    """Return the user's default interactive shell argv without stripping profile/PATH."""
    if os.name == "nt":
        shell = (
            shutil.which("pwsh.exe")
            or shutil.which("pwsh")
            or shutil.which("powershell.exe")
            or "powershell.exe"
        )
        return [shell]
    shell = os.environ.get("SHELL") or (
        "/bin/bash" if Path("/bin/bash").exists() else "/bin/sh"
    )
    return [shell]


def _normalize_token(token: str) -> str:
    return token.strip().replace("\\", "/").lower()


def classify_provider_from_process(
    name: str,
    cmdline: Sequence[str] = (),
) -> TerminalProvider | None:
    """Classify a running process into a known CLI provider, or None."""
    tokens = [name, *cmdline]
    for raw in tokens:
        if not raw:
            continue
        normalized = _normalize_token(raw)
        base = normalized.rsplit("/", 1)[-1]
        if base in _CLAUDE_NAMES or "@anthropic-ai/claude-code" in normalized:
            return "claude"
        if base in _CODEX_NAMES or "@openai/codex" in normalized:
            return "codex"
        if base in _AGY_NAMES or "antigravity-cli" in normalized:
            return "agy"
    return None


def detect_terminal_providers_batch(
    root_pids: Sequence[int],
    *,
    cache: dict[tuple[int, float], TerminalProvider | None] | None = None,
) -> dict[int, TerminalProvider]:
    """Detect CLI providers for all tab root PIDs using a single OS process snapshot."""
    if not root_pids:
        return {}

    children_by_ppid: dict[int, list[tuple[int, psutil.Process]]] = {}
    info_by_pid: dict[int, tuple[str, float]] = {}
    live_keys: set[tuple[int, float]] = set()

    for proc in psutil.process_iter(["pid", "ppid", "name", "create_time"]):
        try:
            info = proc.info
            pid = info.get("pid")
            ppid = info.get("ppid")
            if not isinstance(pid, int):
                continue
            name = str(info.get("name") or "")
            raw_ct = info.get("create_time")
            create_time = float(raw_ct) if isinstance(raw_ct, (int, float)) else 0.0
            info_by_pid[pid] = (name, create_time)
            live_keys.add((pid, create_time))
            if isinstance(ppid, int):
                children_by_ppid.setdefault(ppid, []).append((pid, proc))
        except psutil.Error:
            continue

    if cache is not None:
        stale_keys = [key for key in cache if key not in live_keys]
        for key in stale_keys:
            del cache[key]

    results: dict[int, TerminalProvider] = {}
    for root_pid in root_pids:
        descendants: list[tuple[int, psutil.Process]] = []
        visited = {root_pid}
        frontier = list(children_by_ppid.get(root_pid, ()))
        while frontier:
            next_frontier: list[tuple[int, psutil.Process]] = []
            for child_pid, child_proc in frontier:
                if child_pid in visited:
                    continue
                visited.add(child_pid)
                descendants.append((child_pid, child_proc))
                next_frontier.extend(children_by_ppid.get(child_pid, ()))
            frontier = next_frontier

        detected: TerminalProvider = "shell"
        # Check deepest/newest descendants first so nested CLI tools override parent shells.
        for child_pid, child_proc in reversed(descendants):
            name, create_time = info_by_pid.get(child_pid, ("", 0.0))
            provider = classify_provider_from_process(name)
            if provider is not None:
                detected = provider
                break
            if name.strip().lower() not in _WRAPPER_PROCESS_NAMES:
                continue
            cache_key = (child_pid, create_time)
            if cache is not None and cache_key in cache:
                cached = cache[cache_key]
                if cached is not None:
                    detected = cached
                    break
                continue
            try:
                proc_cmdline = child_proc.cmdline()
            except psutil.Error:
                continue
            provider = classify_provider_from_process(name, proc_cmdline)
            if cache is not None:
                cache[cache_key] = provider
            if provider is not None:
                detected = provider
                break
        results[root_pid] = detected
    return results


def detect_terminal_provider(pid: int | None) -> TerminalProvider:
    """Inspect descendant processes of a PTY shell PID to detect active CLI tools."""
    if pid is None:
        return "shell"
    try:
        root = psutil.Process(pid)
        children = root.children(recursive=True)
    except psutil.Error:
        return "shell"

    # Check deepest/newest descendants first so nested CLI tools override parent shells.
    for child in reversed(children):
        try:
            proc_name = child.name()
            proc_cmdline = child.cmdline()
        except psutil.Error:
            continue
        provider = classify_provider_from_process(proc_name, proc_cmdline)
        if provider is not None:
            return provider
    return "shell"


class TerminalBuffer:
    """Bounded UTF-8 ring buffer that trims cleanly on character boundaries."""

    def __init__(self, max_bytes: int = TAB_BUFFER_BYTES) -> None:
        if max_bytes <= 0:
            raise ValueError("max_bytes must be positive")
        self.max_bytes = max_bytes
        self._data = bytearray()

    def append(self, text: str) -> None:
        if not text:
            return
        encoded = text.encode("utf-8", errors="replace")
        if len(encoded) >= self.max_bytes:
            trimmed = encoded[-self.max_bytes :]
            self._data = bytearray(_strip_leading_continuations(trimmed))
            return
        self._data.extend(encoded)
        overflow = len(self._data) - self.max_bytes
        if overflow > 0:
            del self._data[:overflow]
            leading = _strip_leading_continuations(self._data)
            if len(leading) != len(self._data):
                self._data = bytearray(leading)

    def get_text(self) -> str:
        return self._data.decode("utf-8", errors="replace")

    def clear(self) -> None:
        self._data.clear()

    def __len__(self) -> int:
        return len(self._data)


def _strip_leading_continuations(data: bytes | bytearray) -> bytes | bytearray:
    idx = 0
    limit = min(len(data), 3)
    while idx < limit and (data[idx] & 0xC0) == 0x80:
        idx += 1
    return data[idx:] if idx else data


class TerminalBackend(Protocol):
    @property
    def pid(self) -> int | None: ...

    def is_alive(self) -> bool: ...

    def read(self, size: int = 4096) -> str: ...

    def write(self, data: str) -> None: ...

    def resize(self, cols: int, rows: int) -> None: ...

    def exit_status(self) -> int | None: ...

    def close(self) -> None: ...


BackendFactory = Callable[[list[str], Path, int, int], TerminalBackend]


class WinPtyBackend:
    """Windows ConPTY backend powered by pywinpty."""

    def __init__(self, argv: list[str], cwd: Path, cols: int, rows: int) -> None:
        import winpty

        self._proc = winpty.PtyProcess.spawn(
            argv,
            cwd=str(cwd),
            dimensions=(rows, cols),
        )
        proc_pid = self.pid
        if proc_pid is not None:
            get_default_process_job().assign_pid(proc_pid)

    @property
    def pid(self) -> int | None:
        raw_pid = getattr(self._proc, "pid", None)
        return int(raw_pid) if isinstance(raw_pid, int) else None

    def is_alive(self) -> bool:
        return bool(self._proc.isalive())

    def read(self, size: int = 4096) -> str:
        try:
            chunk = self._proc.read(size)
        except EOFError:
            return ""
        except OSError as exc:
            logger.debug("WinPTY read closed for pid=%s: %s", self.pid, exc)
            return ""
        if isinstance(chunk, bytes):
            return chunk.decode("utf-8", errors="replace")
        return chunk

    def write(self, data: str) -> None:
        self._proc.write(data)

    def resize(self, cols: int, rows: int) -> None:
        self._proc.setwinsize(rows, cols)

    def exit_status(self) -> int | None:
        status = getattr(self._proc, "exitstatus", None)
        return int(status) if isinstance(status, int) else None

    def close(self) -> None:
        proc_pid = self.pid
        if proc_pid is not None:
            terminate_process_tree(proc_pid, timeout=1.0)
        try:
            self._proc.close(force=True)
        except (OSError, ValueError) as exc:
            logger.debug("WinPTY close cleanup for pid=%s: %s", proc_pid, exc)


class PosixPtyBackend:
    """POSIX PTY backend using stdlib pty/fcntl/select."""

    _master_fd: int | None
    _proc: subprocess.Popen[bytes]

    def __init__(self, argv: list[str], cwd: Path, cols: int, rows: int) -> None:
        if sys.platform == "win32":
            raise RuntimeError("PosixPtyBackend is not supported on Windows")
        import pty

        master_fd, slave_fd = pty.openpty()
        self._master_fd = master_fd
        self._set_fd_winsize(master_fd, cols, rows)
        try:
            self._proc = subprocess.Popen(
                argv,
                cwd=str(cwd),
                stdin=slave_fd,
                stdout=slave_fd,
                stderr=slave_fd,
                preexec_fn=os.setsid,
                close_fds=True,
            )
        except BaseException:
            os.close(master_fd)
            self._master_fd = None
            raise
        finally:
            os.close(slave_fd)

    @staticmethod
    def _set_fd_winsize(fd: int, cols: int, rows: int) -> None:
        if sys.platform == "win32":
            raise RuntimeError("PosixPtyBackend is not supported on Windows")
        import fcntl
        import struct
        import termios

        winsize = struct.pack("HHHH", rows, cols, 0, 0)
        fcntl.ioctl(fd, termios.TIOCSWINSZ, winsize)

    @property
    def pid(self) -> int | None:
        return self._proc.pid

    def is_alive(self) -> bool:
        return self._proc.poll() is None

    def read(self, size: int = 4096) -> str:
        import select

        fd = self._master_fd
        if fd is None:
            return ""
        ready, _, _ = select.select([fd], [], [], 0.25)
        if not ready:
            return ""
        try:
            chunk = os.read(fd, size)
        except OSError as exc:
            logger.debug("POSIX PTY read closed for pid=%s: %s", self.pid, exc)
            return ""
        return chunk.decode("utf-8", errors="replace") if chunk else ""

    def write(self, data: str) -> None:
        fd = self._master_fd
        if fd is None:
            raise RuntimeError("terminal PTY is closed")
        os.write(fd, data.encode("utf-8"))

    def resize(self, cols: int, rows: int) -> None:
        fd = self._master_fd
        if fd is not None:
            self._set_fd_winsize(fd, cols, rows)

    def exit_status(self) -> int | None:
        return self._proc.poll()

    def close(self) -> None:
        terminate_process_tree(self._proc.pid, timeout=1.0)
        fd = self._master_fd
        self._master_fd = None
        if fd is not None:
            try:
                os.close(fd)
            except OSError as exc:
                logger.debug("POSIX PTY fd close for pid=%s: %s", self.pid, exc)


def default_backend_factory(
    argv: list[str],
    cwd: Path,
    cols: int,
    rows: int,
) -> TerminalBackend:
    if os.name == "nt":
        return WinPtyBackend(argv, cwd, cols, rows)
    return PosixPtyBackend(argv, cwd, cols, rows)


@dataclass
class _TerminalTab:
    tab_id: str
    title: str
    shell: str
    cols: int
    rows: int
    created_at: str
    buffer: TerminalBuffer
    backend: TerminalBackend
    chat_middleware: TabChatMiddleware
    provider: TerminalProvider = "shell"
    status: str = "running"
    exit_code: int | None = None
    reader_task: asyncio.Task[None] | None = field(default=None, repr=False)
    chat_emit_task: asyncio.Task[None] | None = field(default=None, repr=False)
    guard_task: asyncio.Task[None] | None = field(default=None, repr=False)
    output_flush_task: asyncio.Task[None] | None = field(default=None, repr=False)
    pending_output: list[str] = field(default_factory=list, repr=False)
    pending_output_chars: int = 0
    last_activity_at: float = field(default_factory=time.monotonic)
    chat_dirty: bool = False
    pending_input_line: str = ""
    active_git_turn_id: str | None = None
    active_plan_turn: tuple[str, str, float] | None = None
    plans: list[dict[str, Any]] = field(default_factory=list)
    captured_plan_turns: set[str] = field(default_factory=set)
    model_switch_lock: asyncio.Lock = field(default_factory=asyncio.Lock, repr=False)

    def to_info(self) -> dict[str, Any]:
        return {
            "tab_id": self.tab_id,
            "title": self.title,
            "shell": self.shell,
            "provider": self.provider,
            "status": self.status,
            "exit_code": self.exit_code,
            "cols": self.cols,
            "rows": self.rows,
            "created_at": self.created_at,
        }


_POWERSHELL_NAMES = frozenset({"powershell", "powershell.exe", "pwsh", "pwsh.exe"})


def _with_compact_prompt_args(argv: list[str], cwd: Path) -> list[str]:
    """Append a session-only PowerShell prompt that shows '> ' at project root and '<folder>> ' elsewhere."""
    if len(argv) != 1 or Path(argv[0]).name.lower() not in _POWERSHELL_NAMES:
        return argv
    escaped_root = str(cwd).rstrip("\\").replace("'", "''")
    script = (
        f"$global:BroRoot = '{escaped_root}'; "
        "function global:prompt { "
        "if ($PWD.Path.TrimEnd('\\') -ieq $global:BroRoot) { '> ' } "
        'else { "$(Split-Path -Leaf $PWD.Path)> " } '
        "}"
    )
    return [argv[0], "-NoExit", "-Command", script]


def _update_pending_input_line(current: str, chunk: str) -> str:
    """Track the current shell input line across raw keystrokes."""
    cleaned = _ANSI_CSI_RE.sub("", chunk)
    buf = current
    for ch in cleaned:
        if ch in ("\x03", "\x15"):
            buf = ""
        elif ch in ("\x7f", "\x08"):
            buf = buf[:-1]
        elif ch >= " " or ch == "\t":
            buf += ch
    return buf[-_MAX_PENDING_LINE_CHARS:]


class TerminalManager:
    """Manage up to MAX_TABS persistent interactive PTY tabs bound to a project root."""

    def __init__(
        self,
        project_root: Path,
        *,
        emit: EmitFn | None = None,
        backend_factory: BackendFactory | None = None,
        max_tabs: int = MAX_TABS,
        buffer_bytes: int = TAB_BUFFER_BYTES,
        provider_detector: ProviderDetector | None = None,
        shell_resolver: ShellResolver | None = None,
        provider_poll_sec: float = PROVIDER_POLL_SEC,
        idle_provider_poll_sec: float = IDLE_PROVIDER_POLL_SEC,
        chat_debounce_sec: float = CHAT_STATE_DEBOUNCE_SEC,
        output_coalesce_sec: float = OUTPUT_COALESCE_SEC,
        confirm_manager: ConfirmationManager | None = None,
        change_tracker: TurnChangeTracker | None = None,
        activity_log: ActivityLog | None = None,
        agy_brain_dir: Path | None = None,
    ) -> None:
        self.project_root = project_root.resolve()
        self._emit = emit
        self._backend_factory = backend_factory or default_backend_factory
        self.max_tabs = max_tabs
        self.buffer_bytes = buffer_bytes
        self._uses_default_detector = provider_detector is None
        self._provider_detector = provider_detector or detect_terminal_provider
        self._shell_resolver = shell_resolver or resolve_default_shell
        self._provider_poll_sec = provider_poll_sec
        self._idle_provider_poll_sec = max(provider_poll_sec, idle_provider_poll_sec)
        self._chat_debounce_sec = max(0.01, chat_debounce_sec)
        self._output_coalesce_sec = max(0.0, output_coalesce_sec)
        self._confirm_manager = confirm_manager
        self._change_tracker = change_tracker
        self._activity_log = activity_log if activity_log is not None else ActivityLog(enabled=False)
        self._agy_brain_dir = agy_brain_dir or (Path.home() / ".gemini" / "antigravity-cli" / "brain")
        self._tabs: dict[str, _TerminalTab] = {}
        self._loop: asyncio.AbstractEventLoop | None = None
        self._monitor_task: asyncio.Task[None] | None = None
        self._provider_cache: dict[tuple[int, float], TerminalProvider | None] = {}
        self._client_connected = True
        self._client_connected_event: asyncio.Event | None = None

    def set_emit(self, emit: EmitFn | None) -> None:
        self._emit = emit

    def set_client_connected(self, connected: bool) -> None:
        self._client_connected = connected
        if self._client_connected_event is not None:
            if connected:
                self._client_connected_event.set()
            else:
                self._client_connected_event.clear()
        if connected and any(tab.status == "running" for tab in self._tabs.values()):
            try:
                self._loop = asyncio.get_running_loop()
            except RuntimeError:
                return
            self._ensure_monitor_task()

    async def _safe_emit(self, frame: dict[str, Any]) -> None:
        if self._emit is not None:
            await self._emit(frame)

    def _schedule_chat_emit(self, tab: _TerminalTab) -> None:
        if self._emit is None:
            return
        if (
            not self._client_connected
            and tab.active_git_turn_id is None
            and tab.active_plan_turn is None
        ):
            return
        loop = self._loop
        if loop is None or loop.is_closed():
            return

        def _ensure_task() -> None:
            if tab.tab_id not in self._tabs:
                return
            tab.chat_dirty = True
            if tab.chat_emit_task is not None and not tab.chat_emit_task.done():
                return
            tab.chat_emit_task = loop.create_task(self._emit_chat_state_debounced(tab))

        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            running = None
        if running is loop:
            _ensure_task()
        else:
            loop.call_soon_threadsafe(_ensure_task)

    async def _emit_chat_state_debounced(self, tab: _TerminalTab) -> None:
        try:
            while tab.chat_dirty:
                tab.chat_dirty = False
                await asyncio.sleep(self._chat_debounce_sec)
                if tab.tab_id not in self._tabs:
                    return
                if (
                    not self._client_connected
                    and tab.active_git_turn_id is None
                    and tab.active_plan_turn is None
                ):
                    return
                frame = tab.chat_middleware.build_state_if_changed()
                if frame is not None and self._client_connected:
                    await self._safe_emit(frame)
                state = tab.chat_middleware.last_state
                if state is not None:
                    await self._maybe_capture_plan(tab, state)
                    await self._maybe_settle_git_turn(tab, state)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Chat middleware emit failed for tab %s", tab.tab_id)

    async def _flush_output(self, tab: _TerminalTab) -> None:
        if not tab.pending_output:
            return
        joined = "".join(tab.pending_output)
        tab.pending_output.clear()
        tab.pending_output_chars = 0
        if joined and self._client_connected:
            await self._safe_emit(
                {"type": "terminal_output", "tab_id": tab.tab_id, "data": joined}
            )

    async def _flush_output_delayed(self, tab: _TerminalTab) -> None:
        try:
            await asyncio.sleep(self._output_coalesce_sec)
            if tab.tab_id not in self._tabs:
                return
            await self._flush_output(tab)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Terminal output flush failed for tab %s", tab.tab_id)
        finally:
            if tab.output_flush_task is asyncio.current_task():
                tab.output_flush_task = None

    def _enqueue_output(self, tab: _TerminalTab, chunk: str) -> bool:
        tab.pending_output.append(chunk)
        tab.pending_output_chars += len(chunk)
        if self._output_coalesce_sec <= 0 or tab.pending_output_chars >= OUTPUT_COALESCE_MAX_CHARS:
            return True
        if tab.output_flush_task is None or tab.output_flush_task.done():
            loop = self._loop
            if loop is not None and not loop.is_closed():
                tab.output_flush_task = loop.create_task(self._flush_output_delayed(tab))
        return False

    def _resolve_tab_cwd(self, tab: _TerminalTab) -> Path:
        pid = tab.backend.pid
        if pid is None:
            return self.project_root
        try:
            return Path(psutil.Process(pid).cwd()).resolve()
        except (psutil.Error, OSError):
            return self.project_root

    def _should_guard_shell_tab(self, tab: _TerminalTab) -> bool:
        return tab.provider == "shell" and not tab.chat_middleware.screen.is_alternate_buffer

    def _is_write_in_prompt_active(self, tab: _TerminalTab) -> bool:
        _base, plain_lines, _total = tab.chat_middleware.screen.snapshot_lines()
        return detect_write_in_prompt(plain_lines[-6:]) is not None

    def _extract_active_shell_line(self, tab: _TerminalTab) -> str:
        _base, plain_lines, _total = tab.chat_middleware.screen.snapshot_lines()
        for line in reversed(plain_lines):
            if line.strip():
                parsed = parse_prompt_and_command(line)
                if parsed:
                    return parsed
                break
        return tab.pending_input_line.strip()

    async def _maybe_capture_plan(
        self, tab: _TerminalTab, state: TerminalChatStatePayload
    ) -> None:
        active = tab.active_plan_turn
        if active is None:
            return
        turn_id, prompt, started_at = active
        if turn_id in tab.captured_plan_turns:
            tab.active_plan_turn = None
            return
        entry = next((t for t in state.turns if t.id == turn_id), None)
        if entry is None or not isinstance(entry.output, ChatOutputBlock):
            return
        markdown = ""
        source = "inline"
        artifact = await asyncio.to_thread(
            find_recent_plan_artifact, self._agy_brain_dir, started_at
        )
        if artifact is not None:
            try:
                content = await asyncio.to_thread(artifact.read_text, "utf-8")
                if content.strip():
                    markdown = content
                    source = "artifact"
            except OSError as exc:
                logger.warning("Failed to read plan artifact %s: %s", artifact, exc)
        if not markdown and is_plan_command(prompt) and entry.output.text.strip():
            markdown = entry.output.text
            source = "inline"
        if not markdown:
            return
        tab.captured_plan_turns.add(turn_id)
        tab.active_plan_turn = None
        frame: dict[str, Any] = {
            "type": "terminal_plan_document",
            "tab_id": tab.tab_id,
            "turn_id": turn_id,
            "markdown": markdown,
            "source": source,
        }
        tab.plans.append(frame)
        await self._safe_emit(frame)

    async def _maybe_settle_git_turn(
        self, tab: _TerminalTab, state: TerminalChatStatePayload
    ) -> None:
        turn_id = tab.active_git_turn_id
        if turn_id is None or self._change_tracker is None or state.active_interaction is not None:
            return
        entry = next((t for t in state.turns if t.id == turn_id), None)
        if tab.provider != "shell":
            if entry is not None and isinstance(entry.output, ChatOutputBlock):
                await self._settle_git_turn(tab, entry.output.text)
            return
        last_line = tab.chat_middleware.last_non_empty_line
        if last_line and is_bare_prompt_line(last_line):
            response = entry.output.text if entry and isinstance(entry.output, ChatOutputBlock) else ""
            await self._settle_git_turn(tab, response)

    async def _settle_git_turn(self, tab: _TerminalTab, response_text: str) -> None:
        turn_id = tab.active_git_turn_id
        if turn_id is None or self._change_tracker is None:
            return
        tab.active_git_turn_id = None
        summary = await asyncio.to_thread(
            self._change_tracker.finish_turn,
            turn_id,
            tab.tab_id,
            response_text,
            tab_id=tab.tab_id,
        )
        if summary["files"]:
            await self._safe_emit(summary)

    def _reset_tab_tracking(self, tab: _TerminalTab) -> None:
        if tab.active_git_turn_id is not None and self._change_tracker is not None:
            self._change_tracker.discard_turn(tab.active_git_turn_id)
        tab.active_git_turn_id = None
        tab.active_plan_turn = None
        tab.plans.clear()
        tab.captured_plan_turns.clear()
        tab.pending_input_line = ""

    def _clear_tab_conversation(
        self, tab: _TerminalTab, *, clear_screen: bool = True, clear_buffer: bool = True
    ) -> None:
        self._reset_tab_tracking(tab)
        if clear_buffer:
            tab.buffer.clear()
        if clear_screen:
            tab.chat_middleware.clear_conversation()

    def _extract_active_cli_line(self, tab: _TerminalTab) -> str:
        _base, plain_lines, _total = tab.chat_middleware.screen.snapshot_lines()
        checked = 0
        for line in reversed(plain_lines):
            if not line.strip():
                continue
            parsed = extract_cli_prompt_line(line)
            if parsed:
                return parsed
            checked += 1
            if checked >= 10:
                break
        return tab.pending_input_line.strip()

    def list_tabs(self) -> list[dict[str, Any]]:
        return [tab.to_info() for tab in self._tabs.values()]

    def get_tab_plans(self, tab_id: str) -> list[dict[str, Any]]:
        tab = self._tabs.get(tab_id)
        if tab is None:
            raise KeyError(f"terminal tab not found: {tab_id}")
        return list(tab.plans)

    def get_replay_data(self, tab_id: str) -> str:
        tab = self._tabs.get(tab_id)
        if tab is None:
            raise KeyError(f"terminal tab not found: {tab_id}")
        return tab.buffer.get_text()

    def get_chat_state(self, tab_id: str) -> dict[str, Any]:
        tab = self._tabs.get(tab_id)
        if tab is None:
            raise KeyError(f"terminal tab not found: {tab_id}")
        return tab.chat_middleware.sync_state_frame()

    def _spawn_backend(self, cols: int, rows: int) -> tuple[list[str], TerminalBackend]:
        argv = _with_compact_prompt_args(self._shell_resolver(), self.project_root)
        backend = self._backend_factory(argv, self.project_root, cols, rows)
        return argv, backend

    def _ensure_monitor_task(self) -> None:
        if self._monitor_task is not None and not self._monitor_task.done():
            return
        loop = self._loop
        if loop is None or loop.is_closed():
            return
        self._monitor_task = loop.create_task(self._shared_monitor_loop())

    def _start_tasks(self, tab: _TerminalTab) -> None:
        backend = tab.backend
        tab.reader_task = asyncio.create_task(self._read_loop(tab, backend))
        self._ensure_monitor_task()

    async def _stop_tasks(self, tab: _TerminalTab) -> None:
        tasks = [
            t
            for t in (tab.reader_task, tab.chat_emit_task, tab.guard_task, tab.output_flush_task)
            if t is not None and not t.done()
        ]
        tab.reader_task = None
        tab.chat_emit_task = None
        tab.guard_task = None
        tab.output_flush_task = None
        tab.pending_output.clear()
        tab.pending_output_chars = 0
        for task in tasks:
            task.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)

    async def _stop_monitor_task(self) -> None:
        task = self._monitor_task
        self._monitor_task = None
        if task is not None and not task.done():
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    async def create_tab(
        self,
        title: str | None = None,
        cols: int = DEFAULT_COLS,
        rows: int = DEFAULT_ROWS,
    ) -> dict[str, Any]:
        if len(self._tabs) >= self.max_tabs:
            raise RuntimeError(f"maximum of {self.max_tabs} terminal tabs reached")

        self._loop = asyncio.get_running_loop()
        argv, backend = await asyncio.to_thread(self._spawn_backend, cols, rows)
        shell_path = argv[0]
        resolved_title = (title.strip() if title else "") or Path(shell_path).stem or "shell"
        tab_id = f"tab-{uuid.uuid4().hex[:8]}"
        tab = _TerminalTab(
            tab_id=tab_id,
            title=resolved_title[:64],
            shell=shell_path[:256],
            cols=cols,
            rows=rows,
            created_at=utc_now_iso(),
            buffer=TerminalBuffer(self.buffer_bytes),
            backend=backend,
            chat_middleware=TabChatMiddleware(tab_id=tab_id, cols=cols, rows=rows),
        )
        self._tabs[tab_id] = tab
        self._start_tasks(tab)
        return tab.to_info()

    async def restart_tab(
        self,
        tab_id: str,
        cols: int | None = None,
        rows: int | None = None,
    ) -> dict[str, Any]:
        tab = self._tabs.get(tab_id)
        if tab is None:
            raise KeyError(f"terminal tab not found: {tab_id}")

        self._loop = asyncio.get_running_loop()
        await self._stop_tasks(tab)
        old_backend = tab.backend
        await asyncio.to_thread(old_backend.close)

        next_cols = cols if cols is not None else tab.cols
        next_rows = rows if rows is not None else tab.rows
        argv, new_backend = await asyncio.to_thread(self._spawn_backend, next_cols, next_rows)

        tab.shell = argv[0][:256]
        tab.cols = next_cols
        tab.rows = next_rows
        tab.buffer.clear()
        self._reset_tab_tracking(tab)
        tab.chat_middleware.set_provider("shell")
        tab.chat_middleware.reset(cols=next_cols, rows=next_rows)
        tab.backend = new_backend
        tab.provider = "shell"
        tab.status = "running"
        tab.exit_code = None
        self._start_tasks(tab)
        self._schedule_chat_emit(tab)
        return tab.to_info()

    async def close_tab(self, tab_id: str) -> bool:
        tab = self._tabs.pop(tab_id, None)
        if tab is None:
            return False
        await self._stop_tasks(tab)
        self._reset_tab_tracking(tab)
        if not any(t.status == "running" for t in self._tabs.values()):
            await self._stop_monitor_task()
        await asyncio.to_thread(tab.backend.close)
        return True

    async def _confirm_and_run(
        self,
        tab: _TerminalTab,
        reason: str,
        *,
        on_approved: Callable[[], Awaitable[None]],
        on_denied: Callable[[], Awaitable[None]] | None,
    ) -> None:
        assert self._confirm_manager is not None
        guard_task_id = f"pty-{tab.tab_id}-{uuid.uuid4().hex[:6]}"
        self._activity_log.log(
            "GUARD", f"Confirmation required ({tab.tab_id}): {reason}"
        )
        try:
            approved, denial_reason = await self._confirm_manager.request_confirmation(
                guard_task_id, reason, self._safe_emit, tab_id=tab.tab_id
            )
            if tab.tab_id not in self._tabs or tab.status != "running":
                return
            if not approved:
                self._activity_log.log(
                    "GUARD", f"Confirmation denied ({tab.tab_id}): {denial_reason}"
                )
                tab.pending_input_line = ""
                if on_denied is not None:
                    await on_denied()
                await self._safe_emit(
                    {"type": "error", "tab_id": tab.tab_id, "message": denial_reason}
                )
                return
            self._activity_log.log("GUARD", f"Confirmation approved ({tab.tab_id})")
            await on_approved()
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("PTY confirmation task failed for tab %s", tab.tab_id)
        finally:
            if tab.guard_task is asyncio.current_task():
                tab.guard_task = None

    async def _write_input_and_clear(self, tab: _TerminalTab, data: str) -> None:
        tab.pending_input_line = ""
        await asyncio.to_thread(tab.backend.write, data)

    async def _execute_chat_submit(
        self, tab: _TerminalTab, text: str, *, sensitive: bool = False
    ) -> None:
        if not sensitive and is_clear_conversation_prompt(text, tab.provider):
            self._clear_tab_conversation(tab, clear_screen=True, clear_buffer=True)
            tab.last_activity_at = time.monotonic()
            await asyncio.to_thread(tab.backend.write, f"{text}\r")
            self._schedule_chat_emit(tab)
            return
        if tab.active_git_turn_id is not None:
            await self._settle_git_turn(tab, "")
        turn = tab.chat_middleware.record_chat_submit(text, sensitive=sensitive)
        if turn is not None:
            if self._change_tracker is not None:
                await asyncio.to_thread(self._change_tracker.begin_turn, turn.id)
                tab.active_git_turn_id = turn.id
            if tab.provider != "shell" and (
                is_plan_command(turn.prompt) or is_plan_revision_prompt(turn.prompt)
            ):
                tab.active_plan_turn = (turn.id, turn.prompt, time.time())
        tab.pending_input_line = ""
        tab.last_activity_at = time.monotonic()
        await asyncio.to_thread(tab.backend.write, f"{text}\r")
        if not sensitive:
            self._schedule_chat_emit(tab)

    async def send_input_guarded(self, tab_id: str, data: str) -> None:
        tab = self._tabs.get(tab_id)
        if tab is None:
            raise KeyError(f"terminal tab not found: {tab_id}")
        if tab.status != "running":
            raise RuntimeError("terminal has exited; restart tab to continue")
        tab.last_activity_at = time.monotonic()
        if tab.guard_task is not None and not tab.guard_task.done():
            await self._safe_emit(
                {
                    "type": "error",
                    "tab_id": tab_id,
                    "message": "confirmation already pending for this terminal",
                }
            )
            return

        if self._should_guard_shell_tab(tab) and not self._is_write_in_prompt_active(tab):
            if "\r" in data or "\n" in data:
                if data in ("\r", "\n", "\r\n"):
                    cmd_to_check = self._extract_active_shell_line(tab)
                    had_typed_prefix = bool(cmd_to_check)
                else:
                    stripped = data
                    if stripped.endswith("\r\n"):
                        stripped = stripped[:-2]
                    elif stripped.endswith(("\r", "\n")):
                        stripped = stripped[:-1]
                    had_typed_prefix = bool(tab.pending_input_line)
                    cmd_to_check = (tab.pending_input_line + stripped).strip()

                if cmd_to_check:
                    tab_cwd = await asyncio.to_thread(self._resolve_tab_cwd, tab)
                    decision = inspect_shell_command(cmd_to_check, self.project_root, tab_cwd)

                    async def _abort_line() -> None:
                        await asyncio.to_thread(tab.backend.write, "\x03")

                    abort_cb = _abort_line if had_typed_prefix else None
                    if decision.action == "block":
                        self._activity_log.log(
                            "GUARD", f"Blocked PTY command ({tab_id}): {decision.reason}"
                        )
                        tab.pending_input_line = ""
                        if abort_cb is not None:
                            await abort_cb()
                        await self._safe_emit(
                            {"type": "error", "tab_id": tab_id, "message": decision.reason}
                        )
                        return
                    if decision.action == "confirm":
                        if self._confirm_manager is None:
                            tab.pending_input_line = ""
                            if abort_cb is not None:
                                await abort_cb()
                            await self._safe_emit(
                                {
                                    "type": "error",
                                    "tab_id": tab_id,
                                    "message": f"confirmation manager not configured: {decision.reason}",
                                }
                            )
                            return
                        tab.guard_task = asyncio.create_task(
                            self._confirm_and_run(
                                tab,
                                decision.reason,
                                on_approved=lambda: self._write_input_and_clear(tab, data),
                                on_denied=abort_cb,
                            )
                        )
                        return
                await self._write_input_and_clear(tab, data)
                return

            tab.pending_input_line = _update_pending_input_line(tab.pending_input_line, data)
            await asyncio.to_thread(tab.backend.write, data)
            return

        if (
            tab.provider != "shell"
            and not tab.model_switch_lock.locked()
            and not self._is_write_in_prompt_active(tab)
        ):
            if "\r" in data or "\n" in data:
                if data in ("\r", "\n", "\r\n"):
                    pending_cmd = tab.pending_input_line.strip()
                    screen_cmd = self._extract_active_cli_line(tab)
                    is_clear = is_clear_conversation_prompt(
                        pending_cmd, tab.provider
                    ) or is_clear_conversation_prompt(screen_cmd, tab.provider)
                else:
                    stripped = data
                    if stripped.endswith("\r\n"):
                        stripped = stripped[:-2]
                    elif stripped.endswith(("\r", "\n")):
                        stripped = stripped[:-1]
                    combined = (tab.pending_input_line + stripped).strip()
                    is_clear = is_clear_conversation_prompt(combined, tab.provider)
                if is_clear:
                    self._clear_tab_conversation(tab, clear_screen=True, clear_buffer=True)
                    await asyncio.to_thread(tab.backend.write, data)
                    self._schedule_chat_emit(tab)
                    return
                tab.pending_input_line = ""
            else:
                tab.pending_input_line = _update_pending_input_line(tab.pending_input_line, data)

        await asyncio.to_thread(tab.backend.write, data)

    async def submit_chat_prompt_guarded(
        self,
        tab_id: str,
        text: str,
        *,
        sensitive: bool = False,
        attachment_paths: Sequence[str] = (),
    ) -> None:
        tab = self._tabs.get(tab_id)
        if tab is None:
            raise KeyError(f"terminal tab not found: {tab_id}")
        if tab.status != "running":
            raise RuntimeError("terminal has exited; restart tab to continue")
        tab.last_activity_at = time.monotonic()
        if tab.guard_task is not None and not tab.guard_task.done():
            await self._safe_emit(
                {
                    "type": "error",
                    "tab_id": tab_id,
                    "message": "confirmation already pending for this terminal",
                }
            )
            return

        effective_text = (
            format_prompt_with_attachments(text, attachment_paths, provider=tab.provider)
            if attachment_paths
            else text
        )

        if not sensitive and self._should_guard_shell_tab(tab):
            tab_cwd = await asyncio.to_thread(self._resolve_tab_cwd, tab)
            decision = inspect_shell_command(effective_text, self.project_root, tab_cwd)
            if decision.action == "block":
                self._activity_log.log(
                    "GUARD", f"Blocked chat command ({tab_id}): {decision.reason}"
                )
                await self._safe_emit(
                    {"type": "error", "tab_id": tab_id, "message": decision.reason}
                )
                return
            if decision.action == "confirm":
                if self._confirm_manager is None:
                    await self._safe_emit(
                        {
                            "type": "error",
                            "tab_id": tab_id,
                            "message": f"confirmation manager not configured: {decision.reason}",
                        }
                    )
                    return
                tab.guard_task = asyncio.create_task(
                    self._confirm_and_run(
                        tab,
                        decision.reason,
                        on_approved=lambda: self._execute_chat_submit(
                            tab, effective_text, sensitive=False
                        ),
                        on_denied=None,
                    )
                )
                return

        await self._execute_chat_submit(tab, effective_text, sensitive=sensitive)

    def send_input(self, tab_id: str, data: str) -> None:
        tab = self._tabs.get(tab_id)
        if tab is None:
            raise KeyError(f"terminal tab not found: {tab_id}")
        if tab.status != "running":
            raise RuntimeError("terminal has exited; restart tab to continue")
        tab.last_activity_at = time.monotonic()
        tab.backend.write(data)

    def submit_chat_prompt(
        self,
        tab_id: str,
        text: str,
        *,
        sensitive: bool = False,
        attachment_paths: Sequence[str] = (),
    ) -> None:
        tab = self._tabs.get(tab_id)
        if tab is None:
            raise KeyError(f"terminal tab not found: {tab_id}")
        if tab.status != "running":
            raise RuntimeError("terminal has exited; restart tab to continue")
        tab.last_activity_at = time.monotonic()
        effective_text = (
            format_prompt_with_attachments(text, attachment_paths, provider=tab.provider)
            if attachment_paths
            else text
        )
        if not sensitive and is_clear_conversation_prompt(effective_text, tab.provider):
            self._clear_tab_conversation(tab, clear_screen=True, clear_buffer=True)
            tab.backend.write(f"{effective_text}\r")
            self._schedule_chat_emit(tab)
            return
        tab.chat_middleware.record_chat_submit(effective_text, sensitive=sensitive)
        tab.backend.write(f"{effective_text}\r")
        if not sensitive:
            self._schedule_chat_emit(tab)

    async def set_tab_model(
        self,
        tab_id: str,
        *,
        model: str | None = None,
        display_name: str | None = None,
        effort: EffortLevel | None = None,
        orchestrator: dict[str, str | None] | None = None,
    ) -> None:
        tab = self._tabs.get(tab_id)
        if tab is None:
            raise KeyError(f"terminal tab not found: {tab_id}")
        if tab.status != "running":
            raise RuntimeError("terminal has exited; restart tab to continue")
        async with tab.model_switch_lock:
            await switch_terminal_model(
                provider=tab.provider,
                write_fn=tab.backend.write,
                read_lines_fn=lambda: tab.chat_middleware.screen.snapshot_lines()[1],
                model=model,
                display_name=display_name,
                effort=effort,
                orchestrator=orchestrator,
            )
        self._schedule_chat_emit(tab)

    def resize(self, tab_id: str, cols: int, rows: int) -> None:
        tab = self._tabs.get(tab_id)
        if tab is None:
            raise KeyError(f"terminal tab not found: {tab_id}")
        if tab.cols == cols and tab.rows == rows:
            return
        tab.cols = cols
        tab.rows = rows
        tab.chat_middleware.resize(cols, rows)
        if tab.status == "running":
            tab.backend.resize(cols, rows)
        self._schedule_chat_emit(tab)

    async def resize_tab(self, tab_id: str, cols: int, rows: int) -> None:
        tab = self._tabs.get(tab_id)
        if tab is None:
            raise KeyError(f"terminal tab not found: {tab_id}")
        if tab.cols == cols and tab.rows == rows:
            return
        tab.cols = cols
        tab.rows = rows
        tab.chat_middleware.resize(cols, rows)
        backend = tab.backend if tab.status == "running" else None
        if backend is not None:
            await asyncio.to_thread(backend.resize, cols, rows)
        if tab_id in self._tabs:
            self._schedule_chat_emit(tab)

    async def kill_all(self) -> None:
        tabs = list(self._tabs.values())
        self._tabs.clear()
        await self._stop_monitor_task()
        for tab in tabs:
            await self._stop_tasks(tab)
            self._reset_tab_tracking(tab)
        for tab in tabs:
            await asyncio.to_thread(tab.backend.close)

    async def _read_loop(self, tab: _TerminalTab, backend: TerminalBackend) -> None:
        try:
            while True:
                chunk = await asyncio.to_thread(backend.read, 4096)
                if tab.backend is not backend:
                    return
                if chunk:
                    tab.last_activity_at = time.monotonic()
                    tab.buffer.append(chunk)
                    if tab.chat_middleware.feed_output(chunk):
                        self._clear_tab_conversation(
                            tab, clear_screen=False, clear_buffer=False
                        )
                    if self._client_connected:
                        should_flush = self._enqueue_output(tab, chunk)
                        if should_flush:
                            await self._flush_output(tab)
                    self._schedule_chat_emit(tab)
                    continue
                if not backend.is_alive():
                    break
                await asyncio.sleep(0.05)

            if tab.backend is not backend:
                return
            flush_task = tab.output_flush_task
            tab.output_flush_task = None
            if flush_task is not None and not flush_task.done():
                flush_task.cancel()
                await asyncio.gather(flush_task, return_exceptions=True)
            await self._flush_output(tab)

            exit_code = backend.exit_status()
            resolved_code = exit_code if exit_code is not None else 0
            tab.status = "exited"
            tab.exit_code = resolved_code
            if tab.provider != "shell":
                tab.provider = "shell"
                tab.chat_middleware.set_provider("shell")
                await self._safe_emit(
                    {
                        "type": "terminal_provider_changed",
                        "tab_id": tab.tab_id,
                        "provider": "shell",
                    }
                )
                self._schedule_chat_emit(tab)
            await self._safe_emit(
                {
                    "type": "terminal_exited",
                    "tab_id": tab.tab_id,
                    "exit_code": resolved_code,
                }
            )
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Terminal reader failed for tab %s", tab.tab_id)
            if tab.backend is backend:
                tab.status = "exited"
                tab.exit_code = -1
                await self._safe_emit(
                    {"type": "terminal_exited", "tab_id": tab.tab_id, "exit_code": -1}
                )

    def _compute_provider_poll_delay(self, running_tabs: Sequence[_TerminalTab]) -> float:
        if self._provider_poll_sec < 0.5:
            return self._provider_poll_sec
        now = time.monotonic()
        if any((now - tab.last_activity_at) < IDLE_BACKOFF_AFTER_SEC for tab in running_tabs):
            return self._provider_poll_sec
        return self._idle_provider_poll_sec

    async def _shared_monitor_loop(self) -> None:
        try:
            while True:
                running_tabs = [t for t in self._tabs.values() if t.status == "running"]
                if not running_tabs:
                    return
                if not self._client_connected:
                    if self._client_connected_event is None:
                        self._client_connected_event = asyncio.Event()
                    if not self._client_connected:
                        self._client_connected_event.clear()
                        await self._client_connected_event.wait()
                    running_tabs = [t for t in self._tabs.values() if t.status == "running"]
                    if not running_tabs:
                        return
                else:
                    await asyncio.sleep(self._compute_provider_poll_delay(running_tabs))
                    if not self._client_connected:
                        continue
                    running_tabs = [t for t in self._tabs.values() if t.status == "running"]
                    if not running_tabs:
                        return

                snapshot = [(tab, tab.backend) for tab in running_tabs]
                if self._uses_default_detector:
                    pid_list = [b.pid for _t, b in snapshot if b.pid is not None]
                    by_pid = await asyncio.to_thread(
                        detect_terminal_providers_batch,
                        pid_list,
                        cache=self._provider_cache,
                    )
                    detected_pairs: list[tuple[_TerminalTab, TerminalBackend, TerminalProvider]] = [
                        (tab, backend, by_pid.get(backend.pid, "shell") if backend.pid is not None else "shell")
                        for tab, backend in snapshot
                    ]
                else:
                    def _detect_custom(
                        items: list[tuple[_TerminalTab, TerminalBackend]],
                    ) -> list[tuple[_TerminalTab, TerminalBackend, TerminalProvider]]:
                        return [
                            (tab, backend, self._provider_detector(backend.pid))
                            for tab, backend in items
                        ]

                    detected_pairs = await asyncio.to_thread(_detect_custom, snapshot)

                for tab, backend, detected in detected_pairs:
                    if tab.tab_id not in self._tabs or tab.backend is not backend or tab.status != "running":
                        continue
                    if detected != tab.provider:
                        tab.provider = detected
                        tab.chat_middleware.set_provider(detected)
                        await self._safe_emit(
                            {
                                "type": "terminal_provider_changed",
                                "tab_id": tab.tab_id,
                                "provider": detected,
                            }
                        )
                        self._schedule_chat_emit(tab)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Shared terminal provider monitor failed")
        finally:
            if self._monitor_task is asyncio.current_task():
                self._monitor_task = None
