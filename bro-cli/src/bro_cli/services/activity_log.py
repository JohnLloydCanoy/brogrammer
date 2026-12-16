from __future__ import annotations

import logging
import os
import re
import sys
import threading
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


def configure_verbose_logging(verbose: bool, secrets: Iterable[str] = ()) -> None:
    """Attach secret redaction filters and configure bro_cli debug logging."""
    target_names = ("bro_cli", "uvicorn", "uvicorn.access", "uvicorn.error")
    secret_tuple = tuple(s for s in secrets if s)
    for name in target_names:
        target_logger = logging.getLogger(name)
        for existing in list(target_logger.filters):
            if isinstance(existing, SecretRedactingFilter):
                target_logger.removeFilter(existing)
        target_logger.addFilter(SecretRedactingFilter(secret_tuple))

    bro_logger = logging.getLogger("bro_cli")
    if verbose:
        bro_logger.setLevel(logging.DEBUG)
        if not bro_logger.handlers:
            handler = logging.StreamHandler()
            handler.setFormatter(logging.Formatter("%(levelname)s %(name)s: %(message)s"))
            bro_logger.addHandler(handler)
    else:
        bro_logger.setLevel(logging.WARNING)
