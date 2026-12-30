from __future__ import annotations

import io
import logging
from datetime import datetime
from pathlib import Path

from fastapi.testclient import TestClient

from bro_cli.app import create_app
from bro_cli.services.activity_log import (
    ALL_TAGS,
    REDACTED,
    ActivityLog,
    SecretRedactingFilter,
    configure_verbose_logging,
    preview_text,
    redact_secrets,
)
from bro_cli.services.agy_info import AgyInfoService
from bro_cli.services.pairing import generate_api_key
from bro_cli.services.state import load_usage_records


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


def test_secret_redacting_filter_preserves_uvicorn_access_and_color_message() -> None:
    from uvicorn.logging import AccessFormatter, DefaultFormatter

    runtime_key = generate_api_key()
    redacting_filter = SecretRedactingFilter(secrets=(runtime_key,))

    access_record = logging.LogRecord(
        name="uvicorn.access",
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg='%s - "%s %s HTTP/%s" %d',
        args=("192.168.1.5:43640", "GET", f"/ws?token=tok999&key={runtime_key}", "1.1", 200),
        exc_info=None,
    )
    assert redacting_filter.filter(access_record) is True
    assert isinstance(access_record.args, tuple)
    assert len(access_record.args) == 5
    assert access_record.args[4] == 200

    formatted = AccessFormatter(
        '%(levelprefix)s %(client_addr)s - "%(request_line)s" %(status_code)s',
        use_colors=False,
    ).format(access_record)
    assert runtime_key not in formatted
    assert "tok999" not in formatted
    assert (
        f'192.168.1.5:43640 - "GET /ws?token={REDACTED} HTTP/1.1" 200 OK'
        in formatted
    )

    color_record = logging.LogRecord(
        name="uvicorn.error",
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg="Running %s on %s",
        args=(runtime_key, "http://127.0.0.1:8420"),
        exc_info=None,
    )
    color_record.__dict__["color_message"] = "Running \x1b[1m%s\x1b[0m on %s"
    assert redacting_filter.filter(color_record) is True

    colored_formatted = DefaultFormatter(
        "%(levelprefix)s %(message)s",
        use_colors=True,
    ).format(color_record)
    assert runtime_key not in colored_formatted
    assert REDACTED in colored_formatted
    assert "http://127.0.0.1:8420" in colored_formatted
    assert "%s" not in colored_formatted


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


def test_agent_activity_log_includes_model_quota_and_usage_record(
    tmp_path: Path, monkeypatch
) -> None:
    import sys

    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    fixture = tmp_path / "agent.ndjson"
    fixture.write_text(
        '{"event":"init","conversation_id":"conv-log-1","init":{}}\n'
        '{"event":"result","result":{"conversation_id":"conv-log-1","status":"SUCCESS","response":"done"}}\n',
        encoding="utf-8",
    )
    fake_agy = tmp_path / "fake_agy.py"
    fake_agy.write_text(
        "import sys\nfrom pathlib import Path\n"
        "for line in sys.stdin:\n"
        "  if line.strip():\n"
        "    print(Path(sys.argv[1]).read_text(encoding='utf-8').strip(), flush=True)\n",
        encoding="utf-8",
    )

    from bro_cli.runners.agent_runner import AgentRunner

    async def fake_run(argv: list[str], _timeout: float) -> tuple[int, str, str]:
        if argv[1] == "usage":
            return 0, "Gemini Models\tFive Hour Limit Remaining\t48%\t2026-12-11T04:36:37Z\n", ""
        return 0, "", ""

    key = generate_api_key()
    buf = io.StringIO()
    log = ActivityLog(
        stream=buf,
        color=False,
        secrets=(key,),
        clock=lambda: datetime(2026, 12, 11, 9, 0, 0),
    )
    runner = AgentRunner(
        tmp_path,
        argv_builder=lambda _m, _c: [sys.executable, str(fake_agy), str(fixture)],
    )
    client = TestClient(
        create_app(
            tmp_path,
            api_key=key,
            agent_runner=runner,
            activity_log=log,
            agy_info=AgyInfoService(run_cmd=fake_run),
        )
    )

    with client.websocket_connect("/ws", headers={"Authorization": f"Bearer {key}"}) as ws:
        ws.send_json(
            {
                "type": "command",
                "task_id": "ag-q-1",
                "mode": "agent",
                "agent_mode": "safe",
                "model": "gemini-4-neon-high",
                "effort": "high",
                "text": f"Check tests with key {key}",
            }
        )
        while True:
            frame = ws.receive_json()
            if frame["type"] in ("done", "error"):
                break

    output = buf.getvalue()
    assert "model=gemini-4-neon-high" in output
    assert "[09:00:00] [QUOTA] Gemini Models 5h 48%" in output

    records = load_usage_records()
    assert len(records) == 1
    assert records[0]["model"] == "gemini-4-neon-high"
    assert records[0]["effort"] == "high"
    assert key not in records[0]["prompt_preview"]
    assert REDACTED in records[0]["prompt_preview"]


def test_shutdown_cancellation_filter_only_suppresses_during_shutdown() -> None:
    import asyncio

    from bro_cli.services.activity_log import ShutdownCancellationFilter

    shutting_down = False
    filt = ShutdownCancellationFilter(lambda: shutting_down)

    def _make_record(msg: str, exc: BaseException | None = None) -> logging.LogRecord:
        exc_info = (type(exc), exc, None) if exc is not None else None
        return logging.LogRecord(
            name="uvicorn.error",
            level=logging.ERROR,
            pathname=__file__,
            lineno=1,
            msg=msg,
            args=(),
            exc_info=exc_info,
        )

    cancelled_rec = _make_record("Exception in 'lifespan' protocol", asyncio.CancelledError())
    kb_rec = _make_record("Interrupted", KeyboardInterrupt())
    starlette_tb_rec = _make_record(
        "Traceback (most recent call last):\n"
        "  File 'queues.py', line 158, in get\n"
        "asyncio.exceptions.CancelledError\n"
    )
    runtime_rec = _make_record("Real failure", RuntimeError("boom"))
    warn_rec = logging.LogRecord(
        name="uvicorn.error",
        level=logging.WARNING,
        pathname=__file__,
        lineno=1,
        msg="Graceful shutdown warning",
        args=(),
        exc_info=None,
    )

    # During normal runtime, nothing is suppressed.
    for rec in (cancelled_rec, kb_rec, starlette_tb_rec, runtime_rec, warn_rec):
        assert filt.filter(rec) is True

    # During shutdown, only expected cancellations/interrupts are suppressed.
    shutting_down = True
    assert filt.filter(cancelled_rec) is False
    assert filt.filter(kb_rec) is False
    assert filt.filter(starlette_tb_rec) is False
    assert filt.filter(runtime_rec) is True
    assert filt.filter(warn_rec) is True


def test_activity_log_handler_formats_uvicorn_errors_and_respects_verbose() -> None:
    from bro_cli.services.activity_log import ActivityLogHandler

    runtime_key = generate_api_key()
    buf = io.StringIO()
    log = ActivityLog(
        stream=buf,
        color=False,
        secrets=(runtime_key,),
        clock=lambda: datetime(2026, 12, 30, 18, 0, 0),
    )

    uvicorn_logger = logging.getLogger("uvicorn")
    uvicorn_error = logging.getLogger("uvicorn.error")
    bro_logger = logging.getLogger("bro_cli")
    saved = (
        uvicorn_logger.filters[:],
        uvicorn_error.filters[:],
        uvicorn_error.handlers[:],
        uvicorn_error.propagate,
        uvicorn_error.level,
        bro_logger.level,
        bro_logger.filters[:],
    )
    try:
        configure_verbose_logging(
            False,
            secrets=(runtime_key,),
            activity_log=log,
            is_shutting_down=lambda: False,
        )
        assert uvicorn_error.propagate is False
        assert any(isinstance(h, ActivityLogHandler) for h in uvicorn_error.handlers)

        uvicorn_error.warning("warn token %s", runtime_key)
        try:
            raise RuntimeError(f"boom {runtime_key}")
        except RuntimeError:
            uvicorn_error.exception("Exception in ASGI application")

        output = buf.getvalue()
        assert f"[18:00:00] [HOST] warn token {REDACTED}" in output
        assert "[18:00:00] [ERR] Exception in ASGI application" in output
        assert f"RuntimeError: boom {REDACTED}" in output
        assert runtime_key not in output

        configure_verbose_logging(
            True,
            secrets=(runtime_key,),
            activity_log=log,
            is_shutting_down=lambda: False,
        )
        assert uvicorn_error.propagate is True
        assert not any(isinstance(h, ActivityLogHandler) for h in uvicorn_error.handlers)
    finally:
        (
            uvicorn_logger.filters[:],
            uvicorn_error.filters[:],
            uvicorn_error.handlers[:],
            uvicorn_error.propagate,
            uvicorn_error.level,
            bro_logger.level,
            bro_logger.filters[:],
        ) = saved
