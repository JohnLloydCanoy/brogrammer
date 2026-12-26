from __future__ import annotations

import json
import logging
import os
import stat
import subprocess
from pathlib import Path
from typing import Any

from bro_cli.common import utc_now_iso
from bro_cli.services.state import context_map_path, init_project_state

logger = logging.getLogger(__name__)

HOOK_START_MARKER = "# >>> brogrammer context-map >>>"
HOOK_END_MARKER = "# <<< brogrammer context-map <<<"
HOOK_SNIPPET = (
    f"{HOOK_START_MARKER}\n"
    "if command -v brogrammer >/dev/null 2>&1; then\n"
    "  brogrammer context-map >/dev/null 2>&1 || true\n"
    "fi\n"
    f"{HOOK_END_MARKER}"
)

FALLBACK_IGNORE_DIRS = {
    ".git",
    ".brogrammer",
    ".venv",
    "venv",
    "node_modules",
    "__pycache__",
    ".pytest_cache",
    "dist",
    "build",
}


def _run_git(args: list[str], cwd: Path) -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(
        ["git", *args],
        cwd=cwd,
        stdin=subprocess.DEVNULL,
        capture_output=True,
        timeout=10,
    )


def _walk_fallback_files(project_root: Path) -> list[str]:
    files: list[str] = []
    for dirpath, dirnames, filenames in os.walk(project_root):
        dirnames[:] = sorted(d for d in dirnames if d not in FALLBACK_IGNORE_DIRS)
        rel_dir = Path(dirpath).relative_to(project_root)
        for name in sorted(filenames):
            rel = (rel_dir / name).as_posix()
            if rel.startswith("./"):
                rel = rel[2:]
            files.append(rel)
    return sorted(set(files))


def collect_project_files(project_root: Path) -> list[str]:
    proc = _run_git(["ls-files", "--cached", "--others", "--exclude-standard", "-z"], project_root)
    if proc.returncode != 0:
        return _walk_fallback_files(project_root)

    entries = [
        item.decode("utf-8", errors="replace").replace("\\", "/")
        for item in proc.stdout.split(b"\x00")
        if item
    ]
    return sorted({p for p in entries if not p.startswith(".brogrammer/")})


def generate_context_map(project_root: Path) -> dict[str, Any]:
    init_project_state(project_root)
    payload: dict[str, Any] = {
        "project_root": project_root.name,
        "generated_at": utc_now_iso(),
        "files": collect_project_files(project_root),
    }
    out_path = context_map_path(project_root)
    out_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return payload


def load_or_generate_context_map(project_root: Path) -> dict[str, Any]:
    """Return the cached context-map JSON, regenerating if missing or corrupted."""
    path = context_map_path(project_root)
    if path.exists():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            logger.warning("Failed to read %s; regenerating: %s", path, exc)
        else:
            if isinstance(data, dict):
                return data
            logger.warning("Unexpected JSON root in %s; regenerating.", path)
    return generate_context_map(project_root)


def _resolve_hooks_dir(project_root: Path) -> Path | None:
    proc = _run_git(["rev-parse", "--git-path", "hooks"], project_root)
    if proc.returncode != 0:
        return None
    raw = proc.stdout.decode("utf-8", errors="replace").strip()
    if not raw:
        return None
    candidate = Path(raw)
    return candidate if candidate.is_absolute() else (project_root / candidate).resolve()


def install_pre_commit_hook(project_root: Path) -> Path | None:
    hooks_dir = _resolve_hooks_dir(project_root)
    if hooks_dir is None:
        return None

    hooks_dir.mkdir(parents=True, exist_ok=True)
    hook_path = hooks_dir / "pre-commit"

    if hook_path.exists():
        existing = hook_path.read_text(encoding="utf-8", errors="replace")
        if HOOK_START_MARKER in existing:
            return hook_path
        separator = "\n" if existing.endswith("\n") else "\n\n"
        updated = f"{existing}{separator}{HOOK_SNIPPET}\n"
        with hook_path.open("w", encoding="utf-8", newline="\n") as handle:
            handle.write(updated)
    else:
        with hook_path.open("w", encoding="utf-8", newline="\n") as handle:
            handle.write(f"#!/bin/sh\n\n{HOOK_SNIPPET}\n")

    current_mode = hook_path.stat().st_mode
    hook_path.chmod(current_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
    return hook_path
