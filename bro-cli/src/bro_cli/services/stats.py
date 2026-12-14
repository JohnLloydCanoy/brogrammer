from __future__ import annotations

from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import Any

from bro_cli.common import format_model_label, parse_utc_timestamp


def _record_model_label(record: dict[str, Any]) -> str:
    return format_model_label(
        record.get("model") if isinstance(record.get("model"), str) else None,
        record.get("effort") if isinstance(record.get("effort"), str) else None,
        record.get("orchestrator") if isinstance(record.get("orchestrator"), dict) else None,
        mode=str(record.get("mode") or "agent"),
        title_case=True,
    )


def _summarize_window(label: str, items: list[dict[str, Any]]) -> str:
    count = len(items)
    if count == 0:
        return f"{label}: 0 prompts"
    ok_count = sum(1 for item in items if item.get("status") == "ok")
    rate = round((ok_count / count) * 100)
    total_ms = sum(int(item.get("duration_ms") or 0) for item in items)
    avg_sec = (total_ms / count) / 1000.0
    files = sum(int(item.get("files_changed") or 0) for item in items)
    return f"{label}: {count} prompt(s) | {rate}% ok | avg {avg_sec:.1f}s | {files} file(s)"


def format_usage_stats(
    records: list[dict[str, Any]],
    *,
    now: datetime | None = None,
    days: int = 7,
    recent: int = 10,
) -> str:
    """Format Today, N-day rollup, model/project breakdown, and recent turns."""
    if not records:
        return "No Brogrammer usage recorded yet."

    ref_now = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    today_date = ref_now.date()
    cutoff = ref_now - timedelta(days=days)

    parsed_rows: list[tuple[datetime | None, dict[str, Any]]] = [
        (parse_utc_timestamp(row.get("timestamp"), context="usage"), row) for row in records
    ]
    today_items = [row for dt, row in parsed_rows if dt is not None and dt.date() == today_date]
    window_rows = [(dt, row) for dt, row in parsed_rows if dt is None or dt >= cutoff]
    window_items = [row for _, row in window_rows]

    model_counts = Counter(_record_model_label(row) for row in window_items)
    project_counts = Counter(str(row.get("project") or "unknown") for row in window_items)
    top_models = ", ".join(f"{name} ({cnt})" for name, cnt in model_counts.most_common(3)) or "none"
    top_projects = (
        ", ".join(f"{name} ({cnt})" for name, cnt in project_counts.most_common(3)) or "none"
    )

    lines = [
        _summarize_window("Today", today_items),
        _summarize_window(f"Last {days}d", window_items),
        f"Top models: {top_models}",
        f"Top projects: {top_projects}",
        "",
        "Recent turns:",
    ]

    status_map = {"ok": "OK", "error": "ERR", "canceled": "CANC"}
    for dt, row in reversed(window_rows[-recent:]):
        hhmm = dt.astimezone().strftime("%H:%M") if dt is not None else "--:--"
        project = str(row.get("project") or "unknown")[:18]
        model_label = _record_model_label(row)
        dur_sec = int(row.get("duration_ms") or 0) / 1000.0
        status_label = status_map.get(str(row.get("status") or ""), "ERR")
        files = int(row.get("files_changed") or 0)
        preview = str(row.get("prompt_preview") or "").strip()
        preview_part = f'  "{preview}"' if preview else ""
        lines.append(
            f"  {hhmm}  {project}  {model_label}  {dur_sec:.1f}s  {status_label}  "
            f"{files} file(s){preview_part}"
        )
    return "\n".join(lines)
