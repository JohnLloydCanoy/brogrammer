from __future__ import annotations

import io
from datetime import datetime
from pathlib import Path

from typer.testing import CliRunner

from bro_cli.api.schemas import ClientLogMessage
from bro_cli.cli import app
from bro_cli.monitor import (
    MobileLogMonitor,
    format_mobile_log_entries,
    mobile_logs_path,
    read_mobile_logs,
)
from bro_cli.services.activity_log import ActivityLog


def _fixed_clock() -> datetime:
    return datetime(2026, 12, 16, 18, 45, 22)


def test_mobile_log_monitor_redacts_filters_and_caps_jsonl(tmp_path: Path) -> None:
    buf = io.StringIO()
    activity = ActivityLog(stream=buf, color=False, clock=_fixed_clock)
    log_path = mobile_logs_path(tmp_path)
    secret = "a" * 64

    monitor = MobileLogMonitor(
        activity,
        verbose=False,
        log_path=log_path,
        secrets=(secret,),
        max_entries=3,
    )

    info_out = monitor.record(
        ClientLogMessage(
            type="client_log",
            level="info",
            source="model",
            message="Loaded local GGUF",
            timestamp="2026-12-16T10:45:00Z",
        )
    )
    assert info_out is None
    assert buf.getvalue() == ""

    warn_out = monitor.record(
        ClientLogMessage(
            type="client_log",
            level="warn",
            source="stt",
            message=f"Fallback triggered with Bearer {secret}",
            timestamp="2026-12-16T10:45:10Z",
        )
    )
    assert warn_out == "[18:45:22] [MOBILE] [WARN] [stt] Fallback triggered with Bearer [REDACTED]"

    monitor.record(
        ClientLogMessage(
            type="client_log",
            level="error",
            source="llm",
            message="Out of memory",
            timestamp="2026-12-16T10:45:20Z",
        )
    )
    monitor.record(
        ClientLogMessage(
            type="client_log",
            level="error",
            source="ui",
            message="TypeError in render",
            timestamp="2026-12-16T10:45:30Z",
        )
    )

    # Max entries cap (3) drops the oldest (info) entry.
    all_entries = read_mobile_logs(log_path, tail=10, level="all")
    assert [e.source for e in all_entries] == ["stt", "llm", "ui"]
    assert secret not in all_entries[0].message

    warn_or_higher = read_mobile_logs(log_path, tail=10, level="warn")
    assert len(warn_or_higher) == 3

    errors_only = read_mobile_logs(log_path, tail=1, level="error")
    assert len(errors_only) == 1
    assert errors_only[0].source == "ui"


def test_mobile_log_monitor_verbose_shows_info_and_cli_command(
    tmp_path: Path, monkeypatch
) -> None:
    buf = io.StringIO()
    activity = ActivityLog(stream=buf, color=False, clock=_fixed_clock)
    log_path = mobile_logs_path(tmp_path)
    monitor = MobileLogMonitor(activity, verbose=True, log_path=log_path)

    line = monitor.record(
        ClientLogMessage(
            type="client_log",
            level="info",
            source="model",
            message="Speech pack ready",
            timestamp="2026-12-16T10:45:00Z",
        )
    )
    assert line == "[18:45:22] [MOBILE] [INFO] [model] Speech pack ready"

    monkeypatch.chdir(tmp_path)
    runner = CliRunner()
    res = runner.invoke(app, ["mobile-logs", "--tail", "5", "--level", "all"])
    assert res.exit_code == 0
    assert "[INFO ] [model  ] Speech pack ready" in res.stdout

    bad = runner.invoke(app, ["mobile-logs", "--level", "debug"])
    assert bad.exit_code == 1
    assert "must be one of" in bad.stderr

    empty_msg = format_mobile_log_entries([], tmp_path / "missing.jsonl")
    assert "No mobile logs found" in empty_msg


def test_mobile_log_monitor_record_async_append_compaction_and_recovery(tmp_path: Path) -> None:
    import asyncio

    buf = io.StringIO()
    activity = ActivityLog(stream=buf, color=False, clock=_fixed_clock)
    log_path = mobile_logs_path(tmp_path)
    monitor = MobileLogMonitor(activity, verbose=True, log_path=log_path, max_entries=2)

    async def scenario() -> None:
        await monitor.record_async(
            ClientLogMessage(type="client_log", level="info", source="ui", message="m1")
        )
        await monitor.record_async(
            ClientLogMessage(type="client_log", level="warn", source="ui", message="m2")
        )
        assert [e.message for e in read_mobile_logs(log_path, tail=10)] == ["m1", "m2"]

        # Third write hits max_entries=2 and compacts cleanly from memory cache.
        await monitor.record_async(
            ClientLogMessage(type="client_log", level="error", source="ui", message="m3")
        )
        assert [e.message for e in read_mobile_logs(log_path, tail=10)] == ["m2", "m3"]

        # External file deletion resets cache and recovers on next write.
        log_path.unlink()
        await monitor.record_async(
            ClientLogMessage(type="client_log", level="info", source="ui", message="m4")
        )
        assert [e.message for e in read_mobile_logs(log_path, tail=10)] == ["m4"]

    asyncio.run(scenario())
