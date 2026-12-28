from __future__ import annotations

import hashlib
import os
import re
import secrets
from pathlib import Path

from bro_cli.services.state import global_state_dir, init_global_state

HOST_ID_FILE_NAME = "host-id"
_HEX_32_RE = re.compile(r"^[0-9a-f]{32}$")


def compute_project_id(project_root: Path) -> str:
    """Return a deterministic 16-hex ID for the resolved project directory."""
    resolved = str(project_root.resolve())
    return hashlib.sha256(resolved.encode("utf-8")).hexdigest()[:16]


def load_or_create_host_id() -> str:
    """Return the persistent 32-hex host identifier, creating it atomically if missing or invalid."""
    init_global_state()
    path = global_state_dir() / HOST_ID_FILE_NAME
    if path.exists():
        existing = path.read_text(encoding="utf-8").strip().lower()
        if _HEX_32_RE.fullmatch(existing):
            return existing

    new_id = secrets.token_hex(16)
    tmp_path = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    try:
        tmp_path.write_text(new_id + "\n", encoding="utf-8")
        if os.name != "nt":
            os.chmod(tmp_path, 0o600)
        os.replace(tmp_path, path)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise
    return new_id
