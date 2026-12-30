from __future__ import annotations

import base64
import binascii
import logging
import re
import secrets
import shutil
import threading
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

from bro_cli.services.state import STATE_DIR_NAME

logger = logging.getLogger(__name__)

MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
MAX_ATTACHMENT_HTTP_BODY_BYTES = 14 * 1024 * 1024
MAX_ATTACHMENTS_PER_PROMPT = 5
MAX_TOTAL_STAGED_BYTES = 50 * 1024 * 1024
ATTACHMENTS_DIR_NAME = "attachments"
ATTACHMENT_ID_PATTERN = r"^[a-f0-9]{16,32}$"

_SAFE_NAME_CHARS_RE = re.compile(r"[^A-Za-z0-9._-]+")
_SAFE_REL_PATH_RE = re.compile(r"^[A-Za-z0-9._/-]+$")

_ALLOWED_IMAGE_MIMES = frozenset(
    {
        "image/png",
        "image/jpeg",
        "image/webp",
        "image/gif",
        "image/svg+xml",
    }
)

_ALLOWED_DOC_MIMES = frozenset(
    {
        "application/pdf",
        "application/json",
        "application/xml",
        "application/javascript",
        "application/x-javascript",
        "application/typescript",
        "application/x-yaml",
        "application/yaml",
        "application/toml",
        "application/csv",
        "application/rtf",
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    }
)

_BLOCKED_EXTENSIONS = frozenset(
    {
        ".exe",
        ".dll",
        ".bat",
        ".cmd",
        ".com",
        ".msi",
        ".scr",
        ".ps1",
        ".vbs",
        ".apk",
        ".ipa",
        ".dmg",
        ".pkg",
        ".so",
        ".dylib",
        ".zip",
        ".tar",
        ".gz",
        ".7z",
        ".rar",
    }
)

_EXTENSION_MIME_FALLBACKS: dict[str, str] = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
    ".pdf": "application/pdf",
    ".txt": "text/plain",
    ".md": "text/markdown",
    ".markdown": "text/markdown",
    ".json": "application/json",
    ".yaml": "application/yaml",
    ".yml": "application/yaml",
    ".toml": "application/toml",
    ".xml": "application/xml",
    ".csv": "text/csv",
    ".tsv": "text/tab-separated-values",
    ".log": "text/plain",
    ".ini": "text/plain",
    ".cfg": "text/plain",
    ".conf": "text/plain",
    ".py": "text/x-python",
    ".ts": "text/typescript",
    ".tsx": "text/typescript",
    ".js": "text/javascript",
    ".jsx": "text/javascript",
    ".mjs": "text/javascript",
    ".cjs": "text/javascript",
    ".html": "text/html",
    ".css": "text/css",
    ".scss": "text/css",
    ".sql": "text/sql",
    ".sh": "text/x-shellscript",
    ".rs": "text/x-rust",
    ".go": "text/x-go",
    ".java": "text/x-java-source",
    ".kt": "text/plain",
    ".swift": "text/plain",
    ".c": "text/x-c",
    ".h": "text/x-c",
    ".cpp": "text/x-c++",
    ".hpp": "text/x-c++",
    ".cs": "text/plain",
    ".rb": "text/plain",
    ".php": "text/plain",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
}


class AttachmentError(Exception):
    """Raised when an uploaded attachment fails validation or staging limits."""

    def __init__(self, status_code: int, detail: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


@dataclass(frozen=True)
class StagedAttachment:
    id: str
    filename: str
    mime_type: str
    size_bytes: int
    rel_path: str
    abs_path: Path


def sanitize_attachment_filename(raw: str) -> str:
    """Strip directory parts and unsafe characters while preserving file extension."""
    basename = Path(raw.replace("\\", "/")).name.strip()
    cleaned = _SAFE_NAME_CHARS_RE.sub("_", basename).lstrip("._")
    if not cleaned:
        return "attachment"
    if len(cleaned) <= 120:
        return cleaned
    stem = Path(cleaned).stem
    suffix = Path(cleaned).suffix[:20]
    max_stem = max(1, 120 - len(suffix))
    return f"{stem[:max_stem]}{suffix}"


def _resolve_allowed_mime(filename: str, raw_mime: str) -> str:
    ext = Path(filename).suffix.lower()
    if ext in _BLOCKED_EXTENSIONS:
        raise AttachmentError(415, f"Attachment type '{ext}' is not supported.")

    normalized_mime = raw_mime.split(";")[0].strip().lower()
    if normalized_mime in _ALLOWED_IMAGE_MIMES or normalized_mime in _ALLOWED_DOC_MIMES:
        return normalized_mime
    if normalized_mime.startswith("text/"):
        return normalized_mime

    # Android document pickers frequently send application/octet-stream for source/config files.
    if normalized_mime in ("", "application/octet-stream"):
        fallback = _EXTENSION_MIME_FALLBACKS.get(ext)
        if fallback is not None:
            return fallback

    raise AttachmentError(415, f"Unsupported attachment type: {raw_mime or ext or 'unknown'}.")


def format_prompt_with_attachments(
    text: str,
    rel_paths: Sequence[str],
    *,
    provider: str,
) -> str:
    """Format staged attachment paths alongside a prompt for AI CLI or shell tabs."""
    if not rel_paths:
        return text
    safe_paths: list[str] = []
    for rel in rel_paths:
        if not _SAFE_REL_PATH_RE.match(rel):
            raise ValueError(f"Unsafe attachment relative path: {rel!r}")
        safe_paths.append(rel)

    stripped = text.strip()
    if provider == "shell":
        joined = " ".join(safe_paths)
        return f"{stripped} {joined}".strip()
    refs = " ".join(f"@{path}" for path in safe_paths)
    return f"{refs} {stripped}".strip()


def _decode_base64_payload(data_base64: str) -> bytes:
    cleaned = data_base64.strip()
    if cleaned.startswith("data:") and ";base64," in cleaned:
        cleaned = cleaned.split(";base64,", 1)[1].strip()
    if not cleaned:
        raise AttachmentError(400, "Attachment data is empty.")
    try:
        raw = base64.b64decode(cleaned, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise AttachmentError(400, "Attachment data is not valid base64.") from exc
    if not raw:
        raise AttachmentError(400, "Attachment data is empty.")
    return raw


class AttachmentStore:
    """Stages uploaded device attachments under .brogrammer/attachments/<boot_id>/."""

    def __init__(
        self,
        project_root: Path,
        session_boot_id: str,
        *,
        max_bytes: int = MAX_ATTACHMENT_BYTES,
        max_total_bytes: int = MAX_TOTAL_STAGED_BYTES,
    ) -> None:
        self._project_root = project_root.resolve()
        self._base_dir = self._project_root / STATE_DIR_NAME / ATTACHMENTS_DIR_NAME
        safe_boot = _SAFE_NAME_CHARS_RE.sub("_", session_boot_id).strip("._") or "session"
        self._session_dir = self._base_dir / safe_boot[:64]
        self._max_bytes = max_bytes
        self._max_total_bytes = max_total_bytes
        self._lock = threading.Lock()
        self._items: dict[str, StagedAttachment] = {}
        self._total_bytes = 0

    def stage_base64(
        self,
        *,
        filename: str,
        mime_type: str,
        data_base64: str,
    ) -> StagedAttachment:
        safe_name = sanitize_attachment_filename(filename)
        resolved_mime = _resolve_allowed_mime(safe_name, mime_type)
        raw = _decode_base64_payload(data_base64)
        size = len(raw)
        if size > self._max_bytes:
            raise AttachmentError(
                413,
                f"Attachment exceeds {self._max_bytes // (1024 * 1024)} MiB limit.",
            )

        with self._lock:
            if self._total_bytes + size > self._max_total_bytes:
                raise AttachmentError(
                    413,
                    f"Session attachment storage exceeds "
                    f"{self._max_total_bytes // (1024 * 1024)} MiB limit.",
                )

            attachment_id = secrets.token_hex(12)
            self._session_dir.mkdir(parents=True, exist_ok=True)
            target = (self._session_dir / f"{attachment_id}-{safe_name}").resolve()
            if not target.is_relative_to(self._session_dir.resolve()):
                raise AttachmentError(400, "Invalid attachment filename.")

            target.write_bytes(raw)
            rel_path = target.relative_to(self._project_root).as_posix()
            item = StagedAttachment(
                id=attachment_id,
                filename=safe_name,
                mime_type=resolved_mime,
                size_bytes=size,
                rel_path=rel_path,
                abs_path=target,
            )
            self._items[attachment_id] = item
            self._total_bytes += size
            return item

    def resolve_rel_paths(self, attachment_ids: Sequence[str]) -> list[str]:
        with self._lock:
            paths: list[str] = []
            for aid in attachment_ids:
                item = self._items.get(aid)
                if item is None or not item.abs_path.is_file():
                    raise KeyError(f"Unknown or expired attachment id: {aid}")
                paths.append(item.rel_path)
            return paths

    def cleanup_stale(self) -> None:
        if not self._base_dir.is_dir():
            return
        active_name = self._session_dir.name
        for entry in list(self._base_dir.iterdir()):
            if entry.name == active_name:
                continue
            try:
                if entry.is_dir() and not entry.is_symlink():
                    shutil.rmtree(entry)
                else:
                    entry.unlink(missing_ok=True)
            except OSError as exc:
                logger.debug("Failed to prune stale attachment entry %s: %s", entry, exc)

    def cleanup(self) -> None:
        with self._lock:
            self._items.clear()
            self._total_bytes = 0
        if self._session_dir.exists():
            try:
                shutil.rmtree(self._session_dir)
            except OSError as exc:
                logger.debug("Failed to remove attachment dir %s: %s", self._session_dir, exc)
        if self._base_dir.is_dir():
            try:
                if not any(self._base_dir.iterdir()):
                    self._base_dir.rmdir()
            except OSError as exc:
                logger.debug("Failed to remove empty attachments dir %s: %s", self._base_dir, exc)
