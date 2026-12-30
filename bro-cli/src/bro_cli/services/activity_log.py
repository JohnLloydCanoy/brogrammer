from __future__ import annotations

import asyncio
import logging
import os
import re
import sys
import threading
import traceback
from collections.abc import Callable, Iterable
from datetime import datetime
from typing import Literal, TextIO

import click

ActivityTag = Literal[
    "HOST", "PAIR", "WS", "SESS", "IN", "RUN", "GUARD", "OUT", "QUOTA", "MOBILE", "ERR"
]

ALL_TAGS: tuple[ActivityTag, ...] = (
    "HOST",
    "PAIR",
    "WS",
    "SESS",
    "IN",
    "RUN",
    "GUARD",
    "OUT",
    "QUOTA",
    "MOBILE",
    "ERR",
)

TAG_COLORS: dict[ActivityTag, str] = {
    "HOST": "cyan",
    "PAIR": "magenta",
    "WS": "blue",
    "SESS": "bright_cyan",
    "IN": "bright_white",
    "RUN": "yellow",
    "GUARD": "bright_yellow",
    "OUT": "green",
    "QUOTA": "bright_blue",
    "MOBILE": "bright_magenta",
    "ERR": "red",
}

REDACTED = "[REDACTED]"

_AUTH_HEADER_RE = re.compile(
    r"(?i)(Authorization\s*:\s*(?:(?:Bearer|Basic|Token)\s+)?)[^\s\"',}]+"
)
_BEARER_RE = re.compile(r"(?i)(\bBearer\s+)[A-Za-z0-9._~+/-]+=*")
_QUERY_SECRET_RE = re.compile(
    r"(?i)([?&](?:key|token|api_key|apikey|secret|password|auth)=)[^&\s\"'`]+"
)
_KV_SECRET_RE = re.compile(
    r"(?i)([\"']?(?:api[_-]?key|pairing[_-]?key|secret|token|password)[\"']?\s*[:=]\s*[\"']?)[^\s\"',}]+"
)
_PROVIDER_KEY_RE = re.compile(
    r"\b(?:AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9_]{20,})\b"
)
_HEX64_RE = re.compile(r"\b[0-9a-fA-F]{64}\b")


def redact_secrets(text: str, extra_secrets: Iterable[str] = ()) -> str:
    """Replace runtime secrets, tokens, auth headers, and API keys with [REDACTED]."""
    clean = text
    for secret in sorted((s for s in extra_secrets if s), key=len, reverse=True):
        clean = clean.replace(secret, REDACTED)
    clean = _AUTH_HEADER_RE.sub(rf"\1{REDACTED}", clean)
    clean = _BEARER_RE.sub(rf"\1{REDACTED}", clean)
    clean = _QUERY_SECRET_RE.sub(rf"\1{REDACTED}", clean)
    clean = _KV_SECRET_RE.sub(rf"\1{REDACTED}", clean)
    clean = _PROVIDER_KEY_RE.sub(REDACTED, clean)
    return _HEX64_RE.sub(REDACTED, clean)


def preview_text(text: str, max_len: int = 120) -> str:
    """Collapse whitespace to a single line and truncate long prompts."""
    compact = " ".join(text.split())
    if len(compact) <= max_len:
        return compact
    return f"{compact[: max_len - 3]}..."


class SecretRedactingFilter(logging.Filter):
    """Logging filter that redacts secrets before records are emitted."""

    def __init__(self, secrets: Iterable[str] = ()) -> None:
        super().__init__()
        self._secrets = tuple(s for s in secrets if s)

    def filter(self, record: logging.LogRecord) -> bool:
        if (
            record.name == "uvicorn.access"
            and isinstance(record.args, tuple)
            and len(record.args) == 5
        ):
            # Uvicorn's AccessFormatter unpacks a 5-tuple from record.args; preserve its shape.
            record.args = tuple(
                redact_secrets(arg, self._secrets) if isinstance(arg, str) else arg
                for arg in record.args
            )
            return True

        color_message = record.__dict__.get("color_message")
        if isinstance(color_message, str):
            rendered_color = color_message % record.args if record.args else color_message
            record.__dict__["color_message"] = redact_secrets(rendered_color, self._secrets)

        record.msg = redact_secrets(record.getMessage(), self._secrets)
        record.args = ()
        return True


_CANCELLED_TRACEBACK_NAMES = (
    "asyncio.exceptions.CancelledError",
    "CancelledError",
    "KeyboardInterrupt",
)


def _is_shutdown_cancellation_record(record: logging.LogRecord) -> bool:
    if isinstance(record.exc_info, tuple) and record.exc_info:
        exc_type, exc_value = record.exc_info[0], record.exc_info[1]
        if isinstance(exc_type, type) and issubclass(
            exc_type, (asyncio.CancelledError, KeyboardInterrupt)
        ):
            return True
        if isinstance(exc_value, (asyncio.CancelledError, KeyboardInterrupt)):
            return True

    message = record.getMessage()
    if "Traceback (most recent call last):" not in message:
        return False
    lines = [line.strip() for line in message.splitlines() if line.strip()]
    if not lines:
        return False
    last_line = lines[-1]
    return any(
        last_line == name or last_line.startswith((f"{name}:", f"{name} "))
        for name in _CANCELLED_TRACEBACK_NAMES
    )


class ShutdownCancellationFilter(logging.Filter):
    """Suppress expected cancellation/interrupt tracebacks only once shutdown begins."""

    def __init__(self, is_shutting_down: Callable[[], bool]) -> None:
        super().__init__()
        self._is_shutting_down = is_shutting_down

    def filter(self, record: logging.LogRecord) -> bool:
        if not self._is_shutting_down():
            return True
        return not _is_shutdown_cancellation_record(record)


class ActivityLogHandler(logging.Handler):
    """Route non-verbose Uvicorn error/warning records through ActivityLog."""

    def __init__(self, activity_log: ActivityLog, *, secrets: Iterable[str] = ()) -> None:
        super().__init__()
        self._activity_log = activity_log
        self._secrets = tuple(s for s in secrets if s)

    def emit(self, record: logging.LogRecord) -> None:
        tag: ActivityTag = "ERR" if record.levelno >= logging.ERROR else "HOST"
        msg = redact_secrets(record.getMessage().strip(), self._secrets)
        tb_text = ""
        if isinstance(record.exc_info, tuple) and len(record.exc_info) == 3 and record.exc_info[0] is not None:
            tb_text = redact_secrets(
                "".join(traceback.format_exception(*record.exc_info)).rstrip(),
                self._secrets,
            )

        if msg:
            lines = msg.splitlines()
            first_non_empty_idx = next(
                (idx for idx, line in enumerate(lines) if line.strip()),
                None,
            )
            if first_non_empty_idx is not None:
                self._activity_log.log(tag, lines[first_non_empty_idx])
                rest = "\n".join(lines[first_non_empty_idx + 1 :]).rstrip()
                if rest:
                    self._activity_log.write_detail(rest)
        elif tb_text:
            tb_lines = [line.strip() for line in tb_text.splitlines() if line.strip()]
            self._activity_log.log(tag, tb_lines[-1] if tb_lines else "Unexpected error")

        if tb_text:
            self._activity_log.write_detail(tb_text)


class ActivityLog:
    """Thread-safe, timestamped, color-coded scrolling CLI activity stream."""

    def __init__(
        self,
        *,
        stream: TextIO | None = None,
        color: bool | None = None,
        secrets: Iterable[str] = (),
        clock: Callable[[], datetime] | None = None,
        enabled: bool = True,
    ) -> None:
        self._stream = stream
        self._color = color
        self._secrets = tuple(s for s in secrets if s)
        self._clock = clock or datetime.now
        self.enabled = enabled
        self._lock = threading.Lock()

    def _should_color(self, target: TextIO) -> bool:
        if self._color is not None:
            return self._color
        if os.environ.get("NO_COLOR"):
            return False
        isatty = getattr(target, "isatty", None)
        return bool(isatty()) if callable(isatty) else False

    def format_line(self, tag: ActivityTag, message: str, *, color: bool | None = None) -> str:
        """Format a single redacted activity log line."""
        timestamp = self._clock().strftime("%H:%M:%S")
        single_line = " ".join(message.splitlines()).strip()
        clean = redact_secrets(single_line, self._secrets)
        use_color = color if color is not None else self._should_color(self._stream or sys.stdout)
        if not use_color:
            return f"[{timestamp}] [{tag}] {clean}"
        ts_part = click.style(f"[{timestamp}]", fg="bright_black")
        tag_part = click.style(f"[{tag}]", fg=TAG_COLORS[tag], bold=True)
        if tag == "ERR" or (tag == "MOBILE" and clean.startswith("[ERROR]")):
            msg_part = click.style(clean, fg="red")
        elif tag == "MOBILE" and clean.startswith("[WARN]"):
            msg_part = click.style(clean, fg="yellow")
        else:
            msg_part = clean
        return f"{ts_part} {tag_part} {msg_part}"

    def write_detail(self, text: str) -> None:
        """Write redacted multi-line detail (e.g., tracebacks) below a log header."""
        if not self.enabled:
            return
        clean = redact_secrets(text, self._secrets)
        target = self._stream or sys.stdout
        with self._lock:
            click.echo(clean, file=target, color=False)
            flush = getattr(target, "flush", None)
            if callable(flush):
                flush()

    def log(self, tag: ActivityTag, message: str) -> str | None:
        """Format and write one activity line to the configured stream."""
        if not self.enabled:
            return None
        target = self._stream or sys.stdout
        use_color = self._should_color(target)
        line = self.format_line(tag, message, color=use_color)
        with self._lock:
            click.echo(line, file=target, color=use_color)
            flush = getattr(target, "flush", None)
            if callable(flush):
                flush()
        return line


def configure_verbose_logging(
    verbose: bool,
    secrets: Iterable[str] = (),
    *,
    activity_log: ActivityLog | None = None,
    is_shutting_down: Callable[[], bool] | None = None,
) -> None:
    """Attach secret/shutdown filters and configure bro_cli and Uvicorn logging."""
    target_names = ("bro_cli", "uvicorn", "uvicorn.access", "uvicorn.error")
    secret_tuple = tuple(s for s in secrets if s)
    for name in target_names:
        target_logger = logging.getLogger(name)
        for existing in list(target_logger.filters):
            if isinstance(existing, SecretRedactingFilter):
                target_logger.removeFilter(existing)
        target_logger.addFilter(SecretRedactingFilter(secret_tuple))

    for name in ("uvicorn", "uvicorn.error"):
        target_logger = logging.getLogger(name)
        for existing in list(target_logger.filters):
            if isinstance(existing, ShutdownCancellationFilter):
                target_logger.removeFilter(existing)
        if is_shutting_down is not None:
            target_logger.addFilter(ShutdownCancellationFilter(is_shutting_down))

    uvicorn_error_logger = logging.getLogger("uvicorn.error")
    for handler in list(uvicorn_error_logger.handlers):
        if isinstance(handler, ActivityLogHandler):
            uvicorn_error_logger.removeHandler(handler)
    if not verbose and activity_log is not None:
        uvicorn_error_logger.addHandler(ActivityLogHandler(activity_log, secrets=secret_tuple))
        uvicorn_error_logger.propagate = False
    else:
        uvicorn_error_logger.propagate = True

    bro_logger = logging.getLogger("bro_cli")
    if verbose:
        bro_logger.setLevel(logging.DEBUG)
        if not bro_logger.handlers:
            handler = logging.StreamHandler()
            handler.setFormatter(logging.Formatter("%(levelname)s %(name)s: %(message)s"))
            bro_logger.addHandler(handler)
    else:
        bro_logger.setLevel(logging.WARNING)
