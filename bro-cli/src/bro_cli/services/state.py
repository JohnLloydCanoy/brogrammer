from __future__ import annotations

import json
import logging
import math
import os
import secrets
import sys
import threading
import time
from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import psutil

from bro_cli.common import (
    DEFAULT_PORT,
    parse_utc_timestamp,
    utc_now_iso,
    write_json_atomic,
)
from bro_cli.services.activity_log import preview_text, redact_secrets

logger = logging.getLogger(__name__)

STATE_DIR_NAME = ".brogrammer"
CONFIG_FILE_NAME = "config.json"
HOST_KEY_FILE_NAME = "host-key"
SESSIONS_FILE_NAME = "sessions.json"
USAGE_LOG_FILE_NAME = "usage-log.jsonl"
USAGE_PREVIEW_MAX_LEN = 100
RUNTIME_FILE_NAME = "runtime.json"
CONTEXT_MAP_FILE_NAME = "context-map.json"
DEFAULT_SESSION_RETENTION_HOURS = 24.0
MAX_SESSION_RETENTION_HOURS = 8760.0
DEFAULT_CONFIG: dict[str, Any] = {"version": 1, "default_port": DEFAULT_PORT}
_SESSIONS_THREAD_LOCK = threading.RLock()
_SESSIONS_LOCK_TIMEOUT_SEC = 5.0


@contextmanager
def _sessions_file_lock(
    sessions_path: Path,
    timeout_sec: float = _SESSIONS_LOCK_TIMEOUT_SEC,
) -> Iterator[None]:
    """Serialize multi-thread and multi-process access to sessions.json using stdlib locks."""
    lock_path = sessions_path.with_name(f"{sessions_path.name}.lock")
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    with _SESSIONS_THREAD_LOCK:
        with lock_path.open("a+b") as fh:
            if fh.tell() == 0:
                fh.write(b"0")
                fh.flush()
            deadline = time.monotonic() + timeout_sec
            acquired = False
            if sys.platform == "win32":
                import msvcrt

                while not acquired:
                    try:
                        fh.seek(0)
                        msvcrt.locking(fh.fileno(), msvcrt.LK_NBLCK, 1)
                        acquired = True
                    except OSError as exc:
                        if time.monotonic() >= deadline:
                            raise TimeoutError(
                                f"Timed out waiting for lock on {sessions_path}"
                            ) from exc
                        time.sleep(0.01)
                try:
                    yield
                finally:
                    if acquired:
                        try:
                            fh.seek(0)
                            msvcrt.locking(fh.fileno(), msvcrt.LK_UNLCK, 1)
                        except OSError as exc:
                            logger.debug("Failed to unlock %s: %s", lock_path, exc)
            else:
                import fcntl

                while not acquired:
                    try:
                        fcntl.flock(fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                        acquired = True
                    except OSError as exc:
                        if time.monotonic() >= deadline:
                            raise TimeoutError(
                                f"Timed out waiting for lock on {sessions_path}"
                            ) from exc
                        time.sleep(0.01)
                try:
                    yield
                finally:
                    if acquired:
                        try:
                            fcntl.flock(fh.fileno(), fcntl.LOCK_UN)
                        except OSError as exc:
                            logger.debug("Failed to unlock %s: %s", lock_path, exc)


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


def usage_log_path() -> Path:
    return global_state_dir() / USAGE_LOG_FILE_NAME


def host_key_path() -> Path:
    return global_state_dir() / HOST_KEY_FILE_NAME


def load_or_create_host_key(*, rotate: bool = False) -> str:
    """Return the persistent 256-bit host Bearer key, generating or rotating it atomically."""
    init_global_state()
    path = host_key_path()
    if not rotate and path.exists():
        existing = path.read_text(encoding="utf-8").strip()
        if len(existing) == 64:
            try:
                int(existing, 16)
                return existing
            except ValueError:
                pass

    new_key = secrets.token_hex(32)
    tmp_path = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    try:
        tmp_path.write_text(new_key + "\n", encoding="utf-8")
        if os.name != "nt":
            try:
                os.chmod(tmp_path, 0o600)
            except OSError:
                pass
        os.replace(tmp_path, path)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise
    return new_key


def init_global_state() -> Path:
    root = global_state_dir()
    root.mkdir(parents=True, exist_ok=True)
    config_path = root / CONFIG_FILE_NAME
    if not config_path.exists():
        write_json_atomic(config_path, DEFAULT_CONFIG)
    sessions_path = root / SESSIONS_FILE_NAME
    with _sessions_file_lock(sessions_path):
        if not sessions_path.exists():
            write_json_atomic(sessions_path, {"projects": {}})
    return root


def init_project_state(project_root: Path) -> Path:
    root = project_state_dir(project_root)
    root.mkdir(parents=True, exist_ok=True)
    return root


def write_runtime_info(
    project_root: Path,
    host: str,
    port: int,
    pid: int,
    *,
    create_time: float | None = None,
) -> Path:
    init_project_state(project_root)
    resolved_create_time = create_time
    if resolved_create_time is None and pid > 0:
        try:
            resolved_create_time = psutil.Process(pid).create_time()
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            resolved_create_time = None
    payload: dict[str, Any] = {
        "host": host,
        "port": port,
        "pid": pid,
        "started_at": utc_now_iso(),
    }
    if resolved_create_time is not None:
        payload["create_time"] = resolved_create_time
    path = runtime_info_path(project_root)
    write_json_atomic(path, payload)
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
    with _sessions_file_lock(sessions_path):
        if not sessions_path.exists():
            return []
        data = json.loads(sessions_path.read_text(encoding="utf-8"))
    projects = data.get("projects", {})
    return list(projects.get(str(project_root.resolve()), []))


def _parse_session_timestamp(record: dict[str, Any]) -> datetime | None:
    """Parse updated_at (falling back to created_at) as UTC, logging malformed values."""
    raw = record.get("updated_at") or record.get("created_at")
    if not isinstance(raw, str) or not raw.strip():
        logger.warning(
            "Skipping expiry check for session with missing timestamp: %r",
            record.get("conversation_id"),
        )
        return None
    return parse_utc_timestamp(
        raw,
        context=f"session {record.get('conversation_id')!r}",
    )


def prune_expired_sessions(
    project_root: Path,
    max_age_hours: float = DEFAULT_SESSION_RETENTION_HOURS,
    *,
    now: datetime | None = None,
) -> list[dict[str, Any]]:
    """Delete expired sessions for project_root from sessions.json and return remaining records."""
    if not math.isfinite(max_age_hours) or max_age_hours < 0:
        raise ValueError("max_age_hours must be a finite non-negative number")
    sessions_path = global_state_dir() / SESSIONS_FILE_NAME
    if not sessions_path.exists():
        return []

    with _sessions_file_lock(sessions_path):
        if not sessions_path.exists():
            return []
        data = json.loads(sessions_path.read_text(encoding="utf-8"))
        projects = data.get("projects")
        if not isinstance(projects, dict):
            return []

        key = str(project_root.resolve())
        records = list(projects.get(key, []))
        if max_age_hours == 0 or not records:
            return records

        reference = now if now is not None else datetime.now(UTC)
        if reference.tzinfo is None:
            reference = reference.replace(tzinfo=UTC)
        cutoff = reference - timedelta(hours=max_age_hours)

        kept: list[dict[str, Any]] = []
        for record in records:
            ts = _parse_session_timestamp(record) if isinstance(record, dict) else None
            if ts is None or ts >= cutoff:
                kept.append(record)

        if len(kept) != len(records):
            projects[key] = kept
            write_json_atomic(sessions_path, data)
        return kept


def upsert_session(
    project_root: Path,
    conversation_id: str,
    last_prompt: str | None = None,
) -> dict[str, Any]:
    root = init_global_state()
    sessions_path = root / SESSIONS_FILE_NAME
    with _sessions_file_lock(sessions_path):
        data = (
            json.loads(sessions_path.read_text(encoding="utf-8"))
            if sessions_path.exists()
            else {"projects": {}}
        )
        projects: dict[str, list[dict[str, Any]]] = data.setdefault("projects", {})
        key = str(project_root.resolve())
        records = projects.setdefault(key, [])

        now = utc_now_iso()
        trimmed_prompt = last_prompt[:500] if last_prompt is not None else None
        for record in records:
            if record["conversation_id"] == conversation_id:
                record["updated_at"] = now
                if trimmed_prompt is not None:
                    record["last_prompt"] = trimmed_prompt
                write_json_atomic(sessions_path, data)
                return record

        entry: dict[str, Any] = {
            "conversation_id": conversation_id,
            "created_at": now,
            "updated_at": now,
        }
        if trimmed_prompt is not None:
            entry["last_prompt"] = trimmed_prompt
        records.append(entry)
        write_json_atomic(sessions_path, data)
        return entry


def append_usage_record(
    project_root: Path,
    mode: str,
    status: str,
    duration_ms: int,
    *,
    agent_mode: str | None = None,
    exit_code: int | None = None,
    files_changed: int = 0,
    model: str | None = None,
    effort: str | None = None,
    orchestrator: dict[str, str] | None = None,
    conversation_id: str | None = None,
    prompt_text: str | None = None,
    extra_secrets: Iterable[str] = (),
) -> dict[str, Any]:
    """Append a redacted turn accounting record to ~/.brogrammer/usage-log.jsonl."""
    init_global_state()
    resolved = project_root.resolve()
    prompt_preview = (
        preview_text(
            redact_secrets(prompt_text, extra_secrets),
            max_len=USAGE_PREVIEW_MAX_LEN,
        )
        if prompt_text
        else ""
    )
    record: dict[str, Any] = {
        "timestamp": utc_now_iso(),
        "project": resolved.name,
        "project_root": str(resolved),
        "mode": mode,
        "agent_mode": agent_mode,
        "model": model,
        "effort": effort,
        "orchestrator": orchestrator,
        "conversation_id": conversation_id,
        "duration_ms": max(0, int(duration_ms)),
        "status": status,
        "exit_code": exit_code,
        "files_changed": max(0, int(files_changed)),
        "prompt_preview": prompt_preview,
    }
    log_file = usage_log_path()
    with log_file.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(record, separators=(",", ":")) + "\n")
    return record


def load_usage_records() -> list[dict[str, Any]]:
    """Read persisted turn accounting records from ~/.brogrammer/usage-log.jsonl."""
    log_file = usage_log_path()
    if not log_file.exists():
        return []
    records: list[dict[str, Any]] = []
    for line_num, raw_line in enumerate(
        log_file.read_text(encoding="utf-8").splitlines(),
        start=1,
    ):
        stripped = raw_line.strip()
        if not stripped:
            continue
        try:
            parsed = json.loads(stripped)
        except json.JSONDecodeError as exc:
            logger.warning("Skipping corrupt usage-log line %d: %s", line_num, exc)
            continue
        if isinstance(parsed, dict):
            records.append(parsed)
    return records
