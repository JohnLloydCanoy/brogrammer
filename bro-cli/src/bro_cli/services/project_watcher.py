from __future__ import annotations

import asyncio
import logging
import subprocess
from collections.abc import Awaitable, Callable, Iterable
from pathlib import Path

from watchfiles import Change, awatch

from bro_cli.services.activity_log import ActivityLog
from bro_cli.services.context_map import FALLBACK_IGNORE_DIRS

logger = logging.getLogger(__name__)

DEFAULT_DEBOUNCE_SEC = 10.0
MAX_CHANGED_PATHS = 200
_AWATCH_DEBOUNCE_MS = 200
_AWATCH_STEP_MS = 50
_GIT_IGNORE_TIMEOUT_SEC = 5

WATCH_IGNORE_DIRS: frozenset[str] = frozenset(name.lower() for name in FALLBACK_IGNORE_DIRS) | {
    ".next",
    ".expo",
    "coverage",
    ".mypy_cache",
    ".ruff_cache",
    ".idea",
    ".tox",
    ".svn",
    ".hg",
}

_TRANSIENT_SUFFIXES = (".pyc", ".pyo", ".swp", ".swo", ".tmp", "~")
_TRANSIENT_NAMES = frozenset({".ds_store", "thumbs.db"})

FlushCallback = Callable[[list[str], int], Awaitable[bool | None]]


def _format_debounce_label(debounce_sec: float) -> str:
    if debounce_sec.is_integer():
        return f"{int(debounce_sec)}s"
    return f"{debounce_sec:g}s"


def normalize_watch_path(project_root: Path, raw_path: str | Path) -> str | None:
    """Return a normalized POSIX path relative to project_root, or None if outside/root."""
    root = project_root.resolve(strict=False)
    candidate = Path(raw_path)
    resolved = candidate.resolve(strict=False) if candidate.is_absolute() else (root / candidate).resolve(strict=False)
    try:
        rel = resolved.relative_to(root)
    except ValueError:
        return None
    posix = rel.as_posix()
    if not posix or posix == ".":
        return None
    return posix


def should_ignore_watch_path(project_root: Path, raw_path: str | Path) -> bool:
    """Return True if raw_path is outside project_root or matches ignored dirs/temp files."""
    rel_posix = normalize_watch_path(project_root, raw_path)
    if rel_posix is None:
        return True
    parts = rel_posix.split("/")
    if any(part.lower() in WATCH_IGNORE_DIRS for part in parts):
        return True
    name_lower = parts[-1].lower()
    if name_lower in _TRANSIENT_NAMES or "___jb_" in name_lower:
        return True
    return any(name_lower.endswith(suffix) for suffix in _TRANSIENT_SUFFIXES)


def filter_gitignored_paths(project_root: Path, rel_paths: Iterable[str]) -> list[str]:
    """Filter out gitignored relative POSIX paths in a single batched git check-ignore call."""
    unique = sorted({p for p in rel_paths if p})
    if not unique or not (project_root / ".git").exists():
        return unique

    stdin_payload = "\0".join(unique).encode("utf-8")
    try:
        proc = subprocess.run(
            ["git", "-C", str(project_root), "check-ignore", "--stdin", "-z"],
            input=stdin_payload,
            capture_output=True,
            timeout=_GIT_IGNORE_TIMEOUT_SEC,
            check=False,
        )
    except (FileNotFoundError, subprocess.TimeoutExpired) as exc:
        logger.debug("Skipping .gitignore filter for %s: %s", project_root, exc)
        return unique

    # git check-ignore exits 1 when no paths are ignored.
    if proc.returncode == 1:
        return unique
    if proc.returncode != 0:
        logger.debug(
            "git check-ignore exited %d for %s: %s",
            proc.returncode,
            project_root,
            proc.stderr.decode("utf-8", errors="replace").strip(),
        )
        return unique

    ignored = {
        item.decode("utf-8", errors="replace").replace("\\", "/").lstrip("./")
        for item in proc.stdout.split(b"\x00")
        if item
    }
    return [path for path in unique if path not in ignored]


class ProjectFileWatcher:
    """Event-driven file watcher paused when no mobile client is connected."""

    def __init__(
        self,
        project_root: Path,
        *,
        on_flush: FlushCallback | None = None,
        activity_log: ActivityLog | None = None,
        debounce_sec: float = DEFAULT_DEBOUNCE_SEC,
        max_changed_paths: int = MAX_CHANGED_PATHS,
    ) -> None:
        self._project_root = project_root.resolve(strict=False)
        self._on_flush = on_flush
        self._activity_log = activity_log if activity_log is not None else ActivityLog(enabled=False)
        self._debounce_sec = debounce_sec
        self._max_changed_paths = max_changed_paths
        self._started = False
        self._client_connected = False
        self._pending_paths: set[str] = set()
        self._stop_event: asyncio.Event | None = None
        self._watch_task: asyncio.Task[None] | None = None
        self._debounce_task: asyncio.Task[None] | None = None
        self._retired_tasks: set[asyncio.Task[None]] = set()

    @property
    def has_flush_callback(self) -> bool:
        return self._on_flush is not None

    def set_on_flush(self, callback: FlushCallback) -> None:
        self._on_flush = callback

    def start(self) -> None:
        self._started = True
        if self._client_connected:
            self._ensure_watch_task()

    def set_client_connected(self, connected: bool) -> None:
        if self._client_connected == connected:
            return
        self._client_connected = connected
        if connected:
            if self._started:
                self._ensure_watch_task()
        else:
            self._pause_watching()

    async def stop(self) -> None:
        self._started = False
        self._client_connected = False
        self._pause_watching()
        retired = list(self._retired_tasks)
        for task in retired:
            try:
                await task
            except asyncio.CancelledError:
                pass

    def _retire_task(self, task: asyncio.Task[None]) -> None:
        if not task.done():
            task.cancel()
        self._retired_tasks.add(task)
        task.add_done_callback(self._retired_tasks.discard)

    def _pause_watching(self) -> None:
        if self._debounce_task is not None:
            self._retire_task(self._debounce_task)
            self._debounce_task = None
        self._pending_paths.clear()
        if self._stop_event is not None:
            self._stop_event.set()
            self._stop_event = None
        if self._watch_task is not None:
            self._retire_task(self._watch_task)
            self._watch_task = None

    def _ensure_watch_task(self) -> None:
        if self._watch_task is not None and not self._watch_task.done():
            return
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return
        stop_event = asyncio.Event()
        self._stop_event = stop_event
        self._watch_task = loop.create_task(self._watch_loop(stop_event))

    async def _watch_loop(self, stop_event: asyncio.Event) -> None:
        def _watch_filter(_change: Change, path: str) -> bool:
            return not should_ignore_watch_path(self._project_root, path)

        try:
            async for changes in awatch(
                self._project_root,
                watch_filter=_watch_filter,
                debounce=_AWATCH_DEBOUNCE_MS,
                step=_AWATCH_STEP_MS,
                stop_event=stop_event,
                ignore_permission_denied=True,
            ):
                if not self._client_connected or stop_event.is_set():
                    break
                await self.handle_raw_paths(path for _change, path in changes)
        except asyncio.CancelledError:
            return
        except Exception as exc:
            self._activity_log.log("ERR", f"[files-sync] File watcher error: {exc}")

    async def handle_raw_paths(self, raw_paths: Iterable[str | Path]) -> bool:
        """Filter raw OS paths, merge into pending batch, and reset the quiet-window timer."""
        if not self._client_connected:
            return False

        rel_paths: list[str] = []
        for raw_path in raw_paths:
            if should_ignore_watch_path(self._project_root, raw_path):
                continue
            normalized = normalize_watch_path(self._project_root, raw_path)
            if normalized is not None:
                rel_paths.append(normalized)
        if not rel_paths:
            return False

        kept = await asyncio.to_thread(filter_gitignored_paths, self._project_root, rel_paths)
        if not self._client_connected or not kept:
            return False

        was_empty = len(self._pending_paths) == 0
        self._pending_paths.update(kept)
        if was_empty:
            self._activity_log.log(
                "HOST",
                f"[files-sync] Detected changes in {self._project_root.name}; "
                f"waiting {_format_debounce_label(self._debounce_sec)} quiet window...",
            )

        if self._debounce_task is not None and not self._debounce_task.done():
            self._debounce_task.cancel()
        self._debounce_task = asyncio.create_task(self._debounced_flush())
        return True

    async def _debounced_flush(self) -> None:
        await asyncio.sleep(self._debounce_sec)
        if not self._client_connected or not self._pending_paths:
            self._pending_paths.clear()
            return

        all_paths = sorted(self._pending_paths)
        self._pending_paths.clear()
        changed_count = len(all_paths)
        changed_paths = all_paths[: self._max_changed_paths]
        if self._on_flush is None:
            return

        try:
            pushed = await self._on_flush(changed_paths, changed_count)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            self._activity_log.log("ERR", f"[files-sync] Failed to push project update: {exc}")
            return

        if pushed is not False:
            noun = "file" if changed_count == 1 else "files"
            self._activity_log.log(
                "HOST",
                f"[files-sync] Pushed project update ({changed_count} {noun} changed) "
                f"after {_format_debounce_label(self._debounce_sec)} quiet window",
            )
