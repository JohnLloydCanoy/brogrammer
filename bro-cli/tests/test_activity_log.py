from __future__ import annotations

import io
import logging
from datetime import datetime
from pathlib import Path

from fastapi.testclient import TestClient

from bro_cli.activity_log import (
    ALL_TAGS,
    REDACTED,
    ActivityLog,
    SecretRedactingFilter,
    configure_verbose_logging,
    preview_text,
    redact_secrets,
)
from bro_cli.pairing import generate_api_key
from bro_cli.server import create_app


def test_activity_log_formats_all_tags_plain_and_colored(monkeypatch) -> None:
    def fixed_clock() -> datetime:
        return datetime(2026, 12, 10, 9, 5, 3)

    plain_buf = io.StringIO()
    plain_log = ActivityLog(stream=plain_buf, color=False, clock=fixed_clock)

    for tag in ALL_TAGS:
        plain_log.log(tag, f"hello\n{tag.lower()}")

    lines = plain_buf.getvalue().splitlines()
    assert lines == [f"[09:05:03] [{tag}] hello {tag.lower()}" for tag in ALL_TAGS]

    color_buf = io.StringIO()
    color_log = ActivityLog(stream=color_buf, color=True, clock=fixed_clock)
    color_log.log("HOST", "listening")
    assert "\x1b[" in color_buf.getvalue()

    monkeypatch.setenv("NO_COLOR", "1")
    auto_buf = io.StringIO()
    auto_log = ActivityLog(stream=auto_buf, color=None, clock=fixed_clock)
    auto_log.log("OUT", "done")
    assert "\x1b[" not in auto_buf.getvalue()
    assert auto_buf.getvalue().strip() == "[09:05:03] [OUT] done"

    assert preview_text("a   b\nc", max_len=20) == "a b c"
    assert preview_text("x" * 20, max_len=10) == "xxxxxxx..."


def test_redact_secrets_and_logging_filter() -> None:
    runtime_key = generate_api_key()
    raw = (
        f"Authorization: Bearer {runtime_key} "
        f"Bearer extra_tok_999 "
        f"http://host/ws?key=mykey123&token=tok456 "
        f"api_key=abc123def456 "
        f"AIzaSyDummyGoogleKey1234567890 "
        f"sk-proj1234567890abcdef "
        f"ghp_1234567890abcdefghij123456 "
        f"{'ab' * 32}"
    )
    cleaned = redact_secrets(raw, extra_secrets=(runtime_key,))
    for leaked in (
        runtime_key,
        "extra_tok_999",
        "mykey123",
        "tok456",
        "abc123def456",
        "AIzaSyDummyGoogleKey1234567890",
        "sk-proj1234567890abcdef",
        "ghp_1234567890abcdefghij123456",
        "ab" * 32,
    ):
        assert leaked not in cleaned
    assert REDACTED in cleaned

    record = logging.LogRecord(
        name="uvicorn.access",
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg="GET /health Authorization: Bearer %s",
        args=(runtime_key,),
        exc_info=None,
    )
    redacting_filter = SecretRedactingFilter(secrets=(runtime_key,))
    assert redacting_filter.filter(record) is True
    assert runtime_key not in record.getMessage()
    assert REDACTED in record.getMessage()

    bro_logger = logging.getLogger("bro_cli")
    prev_level = bro_logger.level
    try:
        configure_verbose_logging(True, secrets=(runtime_key,))
        assert bro_logger.level == logging.DEBUG
        assert any(isinstance(f, SecretRedactingFilter) for f in bro_logger.filters)

        configure_verbose_logging(False, secrets=(runtime_key,))
        assert bro_logger.level == logging.WARNING
    finally:
        bro_logger.setLevel(prev_level)


def test_live_activity_log_end_to_end_events_and_redaction(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    key = generate_api_key()
    buf = io.StringIO()
    log = ActivityLog(
        stream=buf,
        color=False,
        secrets=(key,),
        clock=lambda: datetime(2026, 12, 10, 12, 0, 0),
    )
    client = TestClient(create_app(tmp_path, api_key=key, activity_log=log))

    unauth = client.get("/health")
    assert unauth.status_code == 401

    pair = client.post("/pair/verify", headers={"Authorization": f"Bearer {key}"})
    assert pair.status_code == 200

    with client.websocket_connect("/ws", headers={"Authorization": f"Bearer {key}"}) as ws:
        ws.send_json(
            {
                "type": "command",
                "task_id": "t-ok",
                "mode": "shell",
                "agent_mode": "safe",
                "text": f"echo Bearer secret-tok-123 {key}",
            }
        )
        while True:
            frame = ws.receive_json()
            if frame["type"] in ("done", "error"):
                break

        ws.send_json(
            {
                "type": "command",
                "task_id": "t-block",
                "mode": "shell",
                "agent_mode": "safe",
                "text": "echo bad\x07cmd",
            }
        )
        assert ws.receive_json()["type"] == "ack"
        err_frame = ws.receive_json()
        assert err_frame["type"] == "error"

        ws.send_json({"type": "end_session"})
        assert ws.receive_json()["type"] == "session_ended"

    output = buf.getvalue()
    assert key not in output
    assert "secret-tok-123" not in output
    assert REDACTED in output
    for tag in ("PAIR", "WS", "IN", "RUN", "GUARD", "OUT", "SESS", "ERR"):
        assert f"[12:00:00] [{tag}]" in output
