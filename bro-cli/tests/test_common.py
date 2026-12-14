from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

from bro_cli.common import (
    DEFAULT_PORT,
    format_model_label,
    parse_utc_timestamp,
    utc_now_iso,
    write_json_atomic,
)


def test_utc_now_iso_and_parse_roundtrip() -> None:
    stamp = utc_now_iso()
    assert stamp.endswith("Z")
    parsed = parse_utc_timestamp(stamp)
    assert parsed is not None
    assert parsed.tzinfo == timezone.utc


def test_parse_utc_timestamp_handles_naive_and_invalid() -> None:
    naive = parse_utc_timestamp("2026-12-14T12:00:00")
    assert naive == datetime(2026, 12, 14, 12, 0, 0, tzinfo=timezone.utc)
    assert parse_utc_timestamp("") is None
    assert parse_utc_timestamp(None) is None
    assert parse_utc_timestamp("not-a-timestamp", context="test") is None


def test_write_json_atomic(tmp_path: Path) -> None:
    target = tmp_path / "data.json"
    write_json_atomic(target, {"port": DEFAULT_PORT, "ok": True})
    assert json.loads(target.read_text(encoding="utf-8")) == {"port": 8765, "ok": True}
    assert not list(tmp_path.glob(".*.tmp"))


def test_format_model_label_log_and_stats_styles() -> None:
    assert format_model_label(None, None) == "default"
    assert format_model_label(None, "high") == "default (high)"
    assert format_model_label("gemini-4-neon", "high") == "gemini-4-neon (high)"
    assert format_model_label("gemini-4-neon-high", "high") == "gemini-4-neon-high"
    assert (
        format_model_label(None, None, {"planner": "pro", "executor": "flash"})
        == "orchestrator(pro -> flash)"
    )

    assert format_model_label(None, None, mode="shell", title_case=True) == "shell"
    assert format_model_label(None, None, title_case=True) == "Host Default"
    assert format_model_label(None, "low", title_case=True) == "Host Default (low)"
    assert (
        format_model_label(None, None, {"planner": "pro", "executor": "flash"}, title_case=True)
        == "Orchestrator (pro -> flash)"
    )
