from __future__ import annotations

import base64
import mimetypes
import subprocess
from pathlib import Path, PureWindowsPath

from bro_cli.api.schemas import FileContentResponse
from bro_cli.services.context_map import FALLBACK_IGNORE_DIRS

MAX_FILE_READ_BYTES = 512 * 1024
MAX_IMAGE_READ_BYTES = 2 * 1024 * 1024

_ALLOWED_BINARY_IMAGE_MIMES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
}

_BLOCKED_INTERNAL_DIRS = frozenset({".git", ".brogrammer"})
_ALLOWED_ENV_TEMPLATES = frozenset({".env.example", ".env.template", ".env.sample"})
_BLOCKED_KEY_SUFFIXES = frozenset({".pem", ".key", ".p12", ".pfx"})
_BLOCKED_KEY_NAMES = frozenset({"id_rsa", "id_ed25519", "id_ecdsa", "id_dsa"})
_IGNORED_DIRS_LOWER = frozenset(name.lower() for name in FALLBACK_IGNORE_DIRS)

_MIME_OVERRIDES = {
    ".md": "text/markdown",
    ".markdown": "text/markdown",
    ".svg": "image/svg+xml",
    ".ts": "text/typescript",
    ".tsx": "text/typescript",
    ".json": "application/json",
}
_ALLOWED_NON_TEXT_MIMES = frozenset(
    {
        "application/json",
        "application/xml",
        "application/javascript",
        "application/x-yaml",
    }
)


class FileReadError(Exception):
    """Raised when a project file cannot be safely read for preview."""

    def __init__(self, status_code: int, detail: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


def _is_sensitive_parts(parts: tuple[str, ...]) -> str | None:
    for part in parts:
        if part.lower() in _BLOCKED_INTERNAL_DIRS:
            return "Access to internal repository metadata is not allowed."
    if not parts:
        return "Invalid relative file path."
    name = parts[-1].lower()
    if name == ".env" or (name.startswith(".env.") and name not in _ALLOWED_ENV_TEMPLATES):
        return "Reading environment secret files is not allowed."
    if Path(name).suffix.lower() in _BLOCKED_KEY_SUFFIXES or name in _BLOCKED_KEY_NAMES:
        return "Reading private key files is not allowed."
    return None


def _has_ignored_dir(parts: tuple[str, ...]) -> bool:
    return any(part.lower() in _IGNORED_DIRS_LOWER for part in parts[:-1])


def _is_gitignored(root_resolved: Path, posix_rel_path: str, parts: tuple[str, ...]) -> bool:
    if (root_resolved / ".git").exists():
        try:
            proc = subprocess.run(
                ["git", "-C", str(root_resolved), "check-ignore", "-q", "--", posix_rel_path],
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                timeout=5,
                check=False,
            )
            return proc.returncode == 0
        except (FileNotFoundError, subprocess.TimeoutExpired):
            return _has_ignored_dir(parts)
    return _has_ignored_dir(parts)


def _detect_mime_type(name: str) -> str:
    suffix = Path(name).suffix.lower()
    override = _MIME_OVERRIDES.get(suffix)
    if override is not None:
        return override
    guessed, _ = mimetypes.guess_type(name)
    if guessed and (guessed.startswith("text/") or guessed in _ALLOWED_NON_TEXT_MIMES):
        return guessed
    return "text/plain"


def _normalize_relative_parts(rel_path: str) -> tuple[str, ...]:
    if not rel_path or not rel_path.strip() or "\x00" in rel_path:
        raise FileReadError(400, "Invalid relative file path.")
    if rel_path.startswith(("/", "\\")):
        raise FileReadError(400, "Invalid relative file path.")
    if Path(rel_path).is_absolute() or PureWindowsPath(rel_path).is_absolute():
        raise FileReadError(400, "Invalid relative file path.")

    normalized = rel_path.replace("\\", "/")
    raw_segments = normalized.split("/")
    if raw_segments and ":" in raw_segments[0]:
        raise FileReadError(400, "Invalid relative file path.")

    parts: list[str] = []
    for segment in raw_segments:
        if segment in ("", "."):
            continue
        if segment == "..":
            raise FileReadError(400, "Invalid relative file path.")
        parts.append(segment)

    if not parts:
        raise FileReadError(400, "Invalid relative file path.")
    return tuple(parts)


def read_project_file(
    project_root: Path,
    rel_path: str,
    max_bytes: int = MAX_FILE_READ_BYTES,
    *,
    allow_images: bool = False,
) -> FileContentResponse:
    """Safely read a UTF-8 project file (or allowlisted base64 image) inside project_root."""
    parts = _normalize_relative_parts(rel_path)
    sensitive_reason = _is_sensitive_parts(parts)
    if sensitive_reason is not None:
        raise FileReadError(403, sensitive_reason)

    root_resolved = project_root.resolve()
    candidate = project_root.joinpath(*parts)
    if not candidate.exists():
        raise FileReadError(404, "File not found.")

    resolved = candidate.resolve()
    if not resolved.is_relative_to(root_resolved):
        raise FileReadError(403, "Path resolves outside project root.")

    resolved_parts = resolved.relative_to(root_resolved).parts
    resolved_sensitive = _is_sensitive_parts(resolved_parts)
    if resolved_sensitive is not None:
        raise FileReadError(403, resolved_sensitive)

    if not resolved.is_file():
        raise FileReadError(404, "Path is not a file.")

    posix_rel_path = "/".join(parts)
    if _is_gitignored(root_resolved, posix_rel_path, resolved_parts):
        raise FileReadError(403, "File is ignored by .gitignore.")

    image_mime = (
        _ALLOWED_BINARY_IMAGE_MIMES.get(resolved.suffix.lower())
        if allow_images
        else None
    )
    effective_max = max(max_bytes, MAX_IMAGE_READ_BYTES) if image_mime else max_bytes

    if resolved.stat().st_size > effective_max:
        raise FileReadError(413, f"File exceeds {effective_max // 1024} KiB preview limit.")

    raw = resolved.read_bytes()
    if len(raw) > effective_max:
        raise FileReadError(413, f"File exceeds {effective_max // 1024} KiB preview limit.")

    if image_mime is not None:
        return FileContentResponse(
            path=posix_rel_path,
            content=base64.b64encode(raw).decode("ascii"),
            mime_type=image_mime,
            size_bytes=len(raw),
            encoding="base64",
        )

    if b"\x00" in raw:
        raise FileReadError(415, "Binary files cannot be displayed as text.")

    try:
        content = raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise FileReadError(415, "File is not valid UTF-8 text.") from exc

    return FileContentResponse(
        path=posix_rel_path,
        content=content,
        mime_type=_detect_mime_type(resolved.name),
        size_bytes=len(raw),
        encoding="utf-8",
    )
