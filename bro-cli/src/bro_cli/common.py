from __future__ import annotations

import json
import logging
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

DEFAULT_PORT = 8765


def utc_now_iso() -> str:
    """Return the current UTC timestamp in ISO-8601 format with trailing Z."""
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def parse_utc_timestamp(raw: Any, *, context: str | None = None) -> datetime | None:
    """Parse an ISO-8601 timestamp string as UTC, returning None on missing/invalid input."""
    if not isinstance(raw, str) or not raw.strip():
        return None
    normalized = raw.strip().replace("Z", "+00:00")
    try:
        dt = datetime.fromisoformat(normalized)
    except ValueError as exc:
        if context:
            logger.warning("Skipping invalid %s timestamp %r: %s", context, raw, exc)
        else:
            logger.warning("Skipping invalid timestamp %r: %s", raw, exc)
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def write_json_atomic(path: Path, payload: Any) -> None:
    """Write JSON atomically via a sibling temp file to prevent partial writes."""
    tmp_path = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    try:
        tmp_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
        os.replace(tmp_path, path)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise


def format_model_label(
    model: str | None,
    effort: str | None,
    orchestrator: dict[str, Any] | None = None,
    *,
    mode: str = "agent",
    title_case: bool = False,
) -> str:
    """Format a human-readable model/orchestrator label for host logs or CLI stats."""
    if isinstance(orchestrator, dict) and orchestrator:
        planner = orchestrator.get("planner") or "default"
        executor = orchestrator.get("executor") or "default"
        if title_case:
            return f"Orchestrator ({planner} -> {executor})"
        return f"orchestrator({planner} -> {executor})"
    if isinstance(model, str) and model:
        if isinstance(effort, str) and effort and not model.lower().endswith(f"-{effort.lower()}"):
            return f"{model} ({effort})"
        return model
    if title_case and mode == "shell":
        return "shell"
    default_name = "Host Default" if title_case else "default"
    if isinstance(effort, str) and effort:
        return f"{default_name} ({effort})"
    return default_name
