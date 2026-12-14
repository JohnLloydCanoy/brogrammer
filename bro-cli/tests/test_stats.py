from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

from typer.testing import CliRunner

from bro_cli.cli import app
from bro_cli.services.stats import format_usage_stats
from bro_cli.services.state import append_usage_record, load_usage_records, usage_log_path


def test_usage_log_persistence_redacts_secrets_and_skips_corrupt_lines(
    tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    long_prompt = (
        "Fix auth with Bearer secret-token-999 and AIzaSyDummyGoogleKey1234567890 "
        + ("details " * 20)
    )

    rec = append_usage_record(
        tmp_path,
        "agent",
        "ok",
        2500,
        agent_mode="safe",
        exit_code=0,
        files_changed=2,
        model="gemini-4-neon-high",
        effort="high",
        conversation_id="conv-123",
        prompt_text=long_prompt,
        extra_secrets=("custom-pairing-secret",),
    )

    assert len(rec["prompt_preview"]) <= 100
    assert rec["prompt_preview"].endswith("...")
    assert "secret-token-999" not in rec["prompt_preview"]
    assert "AIzaSyDummyGoogleKey1234567890" not in rec["prompt_preview"]
    assert "[REDACTED]" in rec["prompt_preview"]

    with usage_log_path().open("a", encoding="utf-8") as fh:
        fh.write("{corrupt json line\n")
        fh.write(json.dumps("not-a-dict") + "\n")

    loaded = load_usage_records()
    assert len(loaded) == 1
    assert loaded[0]["model"] == "gemini-4-neon-high"


def test_format_usage_stats_rollups_and_cli_stats_command(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    assert format_usage_stats([]) == "No Brogrammer usage recorded yet."

    now = datetime(2026, 12, 11, 12, 0, tzinfo=timezone.utc)
    records = [
        {
            "timestamp": (now - timedelta(days=10)).isoformat().replace("+00:00", "Z"),
            "project": "older-proj",
            "mode": "agent",
            "model": "gemini-4-neon-low",
            "effort": "low",
            "orchestrator": None,
            "duration_ms": 10000,
            "status": "ok",
            "files_changed": 1,
            "prompt_preview": "old turn",
        },
        {
            "timestamp": (now - timedelta(days=2)).isoformat().replace("+00:00", "Z"),
            "project": "alpha",
            "mode": "agent",
            "model": "claude-opus-5-5-high",
            "effort": "high",
            "orchestrator": None,
            "duration_ms": 4000,
            "status": "error",
            "files_changed": 0,
            "prompt_preview": "investigate crash",
        },
        {
            "timestamp": (now - timedelta(minutes=15)).isoformat().replace("+00:00", "Z"),
            "project": "alpha",
            "mode": "agent",
            "model": "gemini-pro-orchestrator",
            "effort": None,
            "orchestrator": {
                "planner": "Gemini 4 Neon (Medium)",
                "executor": "Gemini 4 Hydrogen (Medium)",
            },
            "duration_ms": 6000,
            "status": "ok",
            "files_changed": 3,
            "prompt_preview": "refactor voice menu",
        },
    ]

    summary = format_usage_stats(records, now=now, days=7, recent=5)
    assert "Today: 1 prompt(s) | 100% ok | avg 6.0s | 3 file(s)" in summary
    assert "Last 7d: 2 prompt(s) | 50% ok | avg 5.0s | 3 file(s)" in summary
    assert "Orchestrator (Gemini 4 Neon (Medium) -> Gemini 4 Hydrogen (Medium))" in summary
    assert '"refactor voice menu"' in summary
    assert "older-proj" not in summary

    append_usage_record(
        tmp_path,
        "agent",
        "ok",
        3200,
        agent_mode="safe",
        exit_code=0,
        files_changed=1,
        model="gemini-4-neon-medium",
        effort="medium",
        prompt_text="check health endpoint",
    )
    runner = CliRunner()
    result = runner.invoke(app, ["stats"])
    assert result.exit_code == 0
    assert "Today: 1 prompt(s) | 100% ok" in result.stdout
    assert "gemini-4-neon-medium" in result.stdout
    assert '"check health endpoint"' in result.stdout
