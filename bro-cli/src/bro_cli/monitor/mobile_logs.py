from __future__ import annotations

import asyncio
import json
import logging
import os
import threading
from collections import deque
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from bro_cli.api.schemas import ClientLogLevel, ClientLogMessage, ClientLogSource
from bro_cli.services.activity_log import ActivityLog, preview_text, redact_secrets

logger = logging.getLogger(__name__)

MOBILE_LOGS_FILENAME = "mobile-logs.jsonl"
DEFAULT_MAX_MOBILE_LOGS = 500
MOBILE_LOG_PREVIEW_CHARS = 240
MobileLogFilterLevel = Literal["all", "info", "warn", "error"]


def mobile_logs_path(project_root: Path) -> Path:
    """Return the per-project mobile log JSONL file path."""
    return project_root / ".brogrammer" / MOBILE_LOGS_FILENAME


@dataclass(frozen=True)
class MobileLogEntry:
    timestamp: str
    level: ClientLogLevel
    source: ClientLogSource
    message: str

    def to_dict(self) -> dict[str, str]:
        return {
            "timestamp": self.timestamp,
            "level": self.level,
            "source": self.source,
            "message": self.message,
        }


class MobileLogMonitor:
    """Sanitize, persist, and stream mobile client error/diagnostic logs."""

    def __init__(
        self,
        activity_log: ActivityLog,
        *,
        verbose: bool = False,
        log_path: Path | None = None,
        secrets: Iterable[str] = (),
        max_entries: int = DEFAULT_MAX_MOBILE_LOGS,
    ) -> None:
        self._activity_log = activity_log
        self._verbose = verbose
        self._log_path = log_path
        self._secrets = tuple(s for s in secrets if s)
        self._max_entries = max(1, max_entries)
        self._lock = threading.Lock()
        self._cached_lines: deque[str] | None = None

    async def record_async(self, msg: ClientLogMessage) -> str | None:
        """Run record() in a worker thread so WebSocket I/O never blocks the event loop."""
        return await asyncio.to_thread(self.record, msg)

    def record(self, msg: ClientLogMessage) -> str | None:
        """Redact, optionally persist, and log one client_log message."""
        clean = redact_secrets(
            preview_text(msg.message, max_len=MOBILE_LOG_PREVIEW_CHARS),
            self._secrets,
        )
        timestamp = (
            msg.timestamp
            if msg.timestamp
            else datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        )
        entry = MobileLogEntry(
            timestamp=timestamp,
            level=msg.level,
            source=msg.source,
            message=clean,
        )
        if self._log_path is not None:
            self._append_bounded(entry)
        if msg.level == "info" and not self._verbose:
            return None
        return self._activity_log.log(
            "MOBILE", f"[{msg.level.upper()}] [{msg.source}] {clean}"
        )

    def _append_bounded(self, entry: MobileLogEntry) -> None:
        assert self._log_path is not None
        serialized = json.dumps(entry.to_dict(), ensure_ascii=False, separators=(",", ":"))
        with self._lock:
            try:
                self._log_path.parent.mkdir(parents=True, exist_ok=True)
                exists = self._log_path.exists()
                needs_rewrite = False
                if self._cached_lines is None or not exists:
                    raw_lines: list[str] = []
                    if exists:
                        raw_lines = [
                            line
                            for line in self._log_path.read_text(encoding="utf-8").splitlines()
                            if line.strip()
                        ]
                    if len(raw_lines) > self._max_entries:
                        needs_rewrite = True
                    self._cached_lines = deque(raw_lines, maxlen=self._max_entries)

                if len(self._cached_lines) < self._max_entries and not needs_rewrite:
                    self._cached_lines.append(serialized)
                    with self._log_path.open("a", encoding="utf-8") as fh:
                        fh.write(serialized + "\n")
                    return

                self._cached_lines.append(serialized)
                tmp_path = self._log_path.with_suffix(".tmp")
                tmp_path.write_text("\n".join(self._cached_lines) + "\n", encoding="utf-8")
                os.replace(tmp_path, self._log_path)
            except OSError as exc:
                self._cached_lines = None
                logger.warning("Failed to persist mobile log to %s: %s", self._log_path, exc)


def _matches_min_level(entry_level: ClientLogLevel, min_level: MobileLogFilterLevel) -> bool:
    if min_level in ("all", "info"):
        return True
    if min_level == "warn":
        return entry_level in ("warn", "error")
    return entry_level == "error"


def read_mobile_logs(
    log_path: Path,
    *,
    tail: int = 50,
    level: MobileLogFilterLevel = "all",
) -> list[MobileLogEntry]:
    """Read and filter persisted mobile logs from JSONL."""
    if not log_path.exists():
        return []
    entries: list[MobileLogEntry] = []
    for line_no, raw in enumerate(log_path.read_text(encoding="utf-8").splitlines(), start=1):
        stripped = raw.strip()
        if not stripped:
            continue
        try:
            obj = json.loads(stripped)
            entry = MobileLogEntry(
                timestamp=str(obj["timestamp"]),
                level=obj["level"],
                source=obj["source"],
                message=str(obj["message"]),
            )
        except (ValueError, KeyError, TypeError) as exc:
            logger.warning("Skipping malformed mobile log line %d in %s: %s", line_no, log_path, exc)
            continue
        if _matches_min_level(entry.level, level):
            entries.append(entry)
    if tail <= 0:
        return []
    return entries[-tail:]


def format_mobile_log_entries(entries: list[MobileLogEntry], log_path: Path) -> str:
    """Format persisted mobile log entries for CLI output."""
    if not entries:
        return f"No mobile logs found in {log_path}."
    lines = [f"Mobile logs ({len(entries)} shown from {log_path}):"]
    for entry in entries:
        lines.append(
            f"  {entry.timestamp}  [{entry.level.upper():<5}] [{entry.source:<7}] {entry.message}"
        )
    return "\n".join(lines)
