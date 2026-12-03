from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

STATE_DIR_NAME = ".brogrammer"
CONFIG_FILE_NAME = "config.json"
SESSIONS_FILE_NAME = "sessions.json"
RUNTIME_FILE_NAME = "runtime.json"
CONTEXT_MAP_FILE_NAME = "context-map.json"
DEFAULT_CONFIG: dict[str, Any] = {"version": 1, "default_port": 8765}


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def global_state_dir() -> Path:
    override = os.environ.get("BROGRAMMER_HOME", "").strip()
    if override:
        return Path(override).expanduser()
    return Path.home() / STATE_DIR_NAME


def project_state_dir(project_root: Path) -> Path:
    return project_root / STATE_DIR_NAME


def runtime_info_path(project_root: Path) -> Path:
    return project_state_dir(project_root) / RUNTIME_FILE_NAME


def context_map_path(project_root: Path) -> Path:
    return project_state_dir(project_root) / CONTEXT_MAP_FILE_NAME


def init_global_state() -> Path:
    root = global_state_dir()
    root.mkdir(parents=True, exist_ok=True)
    config_path = root / CONFIG_FILE_NAME
    if not config_path.exists():
        config_path.write_text(json.dumps(DEFAULT_CONFIG, indent=2) + "\n", encoding="utf-8")
    sessions_path = root / SESSIONS_FILE_NAME
    if not sessions_path.exists():
        sessions_path.write_text(json.dumps({"projects": {}}, indent=2) + "\n", encoding="utf-8")
    return root


def init_project_state(project_root: Path) -> Path:
    root = project_state_dir(project_root)
    root.mkdir(parents=True, exist_ok=True)
    return root


def write_runtime_info(project_root: Path, host: str, port: int, pid: int) -> Path:
    init_project_state(project_root)
    payload = {
        "host": host,
        "port": port,
        "pid": pid,
        "started_at": _utc_now_iso(),
    }
    path = runtime_info_path(project_root)
    path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return path


def read_runtime_info(project_root: Path) -> dict[str, Any] | None:
    path = runtime_info_path(project_root)
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def remove_runtime_info(project_root: Path) -> None:
    runtime_info_path(project_root).unlink(missing_ok=True)


def load_sessions(project_root: Path) -> list[dict[str, Any]]:
    sessions_path = global_state_dir() / SESSIONS_FILE_NAME
    if not sessions_path.exists():
        return []
    data = json.loads(sessions_path.read_text(encoding="utf-8"))
    projects = data.get("projects", {})
    return list(projects.get(str(project_root.resolve()), []))


def upsert_session(
    project_root: Path,
    conversation_id: str,
    last_prompt: str | None = None,
) -> dict[str, Any]:
    root = init_global_state()
    sessions_path = root / SESSIONS_FILE_NAME
    data = json.loads(sessions_path.read_text(encoding="utf-8"))
    projects: dict[str, list[dict[str, Any]]] = data.setdefault("projects", {})
    key = str(project_root.resolve())
    records = projects.setdefault(key, [])

    now = _utc_now_iso()
    trimmed_prompt = last_prompt[:500] if last_prompt is not None else None
    for record in records:
        if record["conversation_id"] == conversation_id:
            record["updated_at"] = now
            if trimmed_prompt is not None:
                record["last_prompt"] = trimmed_prompt
            sessions_path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
            return record

    entry: dict[str, Any] = {
        "conversation_id": conversation_id,
        "created_at": now,
        "updated_at": now,
    }
    if trimmed_prompt is not None:
        entry["last_prompt"] = trimmed_prompt
    records.append(entry)
    sessions_path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    return entry
