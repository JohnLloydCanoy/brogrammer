from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator
from starlette.websockets import WebSocketDisconnect

from bro_cli.services.pairing import generate_api_key
from bro_cli.app import create_app
from bro_cli.api.ws import CommandMessage, EmitFn

WS_SERVER_SCHEMA_PATH = (
    Path(__file__).resolve().parents[2] / "shared" / "schemas" / "ws-server.schema.json"
)
_WS_SERVER_VALIDATOR = Draft202012Validator(
    json.loads(WS_SERVER_SCHEMA_PATH.read_text(encoding="utf-8"))
)


def _assert_valid_server_frame(frame: dict[str, Any]) -> dict[str, Any]:
    _WS_SERVER_VALIDATOR.validate(frame)
    return frame


def test_ws_rejects_missing_wrong_or_query_auth(tmp_path: Path) -> None:
    key = generate_api_key()
    client = TestClient(create_app(tmp_path, api_key=key))

    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws"):
            pass

    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws", headers={"Authorization": "Bearer wrong"}):
            pass

    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(f"/ws?key={key}"):
            pass


def test_ws_command_streams_ack_output_done_and_validates_schema(tmp_path: Path) -> None:
    key = generate_api_key()

    async def fake_runner(msg: CommandMessage, emit: EmitFn) -> None:
        await emit(
            {
                "type": "output_chunk",
                "task_id": msg.task_id,
                "stream": "stdout",
                "data": f"ran: {msg.text}\n",
            }
        )
        await emit({"type": "done", "task_id": msg.task_id, "exit_code": 0})

    app = create_app(
        tmp_path,
        api_key=key,
        session_boot_id="boot-ws-1",
        command_handler=fake_runner,
    )
    client = TestClient(app)

    with client.websocket_connect("/ws", headers={"Authorization": f"Bearer {key}"}) as ws:
        ws.send_json(
            {
                "type": "command",
                "task_id": "t-1",
                "mode": "shell",
                "agent_mode": "safe",
                "text": "git status",
            }
        )
        ack = _assert_valid_server_frame(ws.receive_json())
        chunk = _assert_valid_server_frame(ws.receive_json())
        done = _assert_valid_server_frame(ws.receive_json())

    assert ack == {"type": "ack", "seq": 1, "task_id": "t-1", "session_boot_id": "boot-ws-1"}
    assert chunk == {
        "type": "output_chunk",
        "seq": 2,
        "task_id": "t-1",
        "stream": "stdout",
        "data": "ran: git status\n",
    }
    assert done == {"type": "done", "seq": 3, "task_id": "t-1", "exit_code": 0}


def test_ws_single_task_lock_and_cancel(tmp_path: Path) -> None:
    key = generate_api_key()
    started = asyncio.Event()

    async def slow_runner(msg: CommandMessage, emit: EmitFn) -> None:
        started.set()
        await asyncio.sleep(30)
        await emit({"type": "done", "task_id": msg.task_id, "exit_code": 0})

    client = TestClient(create_app(tmp_path, api_key=key, command_handler=slow_runner))
    with client.websocket_connect("/ws", headers={"Authorization": f"Bearer {key}"}) as ws:
        ws.send_json(
            {
                "type": "command",
                "task_id": "t-slow",
                "mode": "shell",
                "agent_mode": "safe",
                "text": "sleep 30",
            }
        )
        ack = _assert_valid_server_frame(ws.receive_json())
        assert ack["type"] == "ack"

        # Overlapping command must be rejected immediately.
        ws.send_json(
            {
                "type": "command",
                "task_id": "t-second",
                "mode": "shell",
                "agent_mode": "safe",
                "text": "ls",
            }
        )
        busy_err = _assert_valid_server_frame(ws.receive_json())
        assert busy_err["type"] == "error"
        assert busy_err["task_id"] == "t-second"
        assert busy_err["message"] == "task already running"

        # Canceling active task frees the lock.
        ws.send_json({"type": "cancel", "task_id": "t-slow"})
        cancel_err = _assert_valid_server_frame(ws.receive_json())
        assert cancel_err["type"] == "error"
        assert cancel_err["task_id"] == "t-slow"
        assert "canceled" in cancel_err["message"]


def test_ws_invalid_payload_emits_error_without_closing(tmp_path: Path) -> None:
    key = generate_api_key()
    client = TestClient(create_app(tmp_path, api_key=key))

    with client.websocket_connect("/ws", headers={"Authorization": f"Bearer {key}"}) as ws:
        ws.send_json(
            {
                "type": "command",
                "task_id": "t-too-long",
                "mode": "shell",
                "agent_mode": "safe",
                "text": "x" * 501,
            }
        )
        err = _assert_valid_server_frame(ws.receive_json())
        assert err["type"] == "error"
        assert err["task_id"] == "t-too-long"

        # Socket remains usable after validation error.
        ws.send_json({"type": "end_session"})
        ended = _assert_valid_server_frame(ws.receive_json())
        assert ended["type"] == "session_ended"


def test_ws_replay_buffer_500_limit_and_resume_stream(tmp_path: Path) -> None:
    key = generate_api_key()
    app = create_app(tmp_path, api_key=key, session_boot_id="boot-replay")
    manager = app.state.bro.ws_manager

    # Emit 505 frames while disconnected; buffer must keep seq 6..505.
    async def populate() -> None:
        for idx in range(505):
            await manager.emit(
                {
                    "type": "output_chunk",
                    "task_id": "t-bulk",
                    "stream": "stdout",
                    "data": f"line-{idx + 1}",
                }
            )

    asyncio.run(populate())
    assert manager.current_seq == 505

    client = TestClient(app)
    with client.websocket_connect("/ws", headers={"Authorization": f"Bearer {key}"}) as ws:
        # Ask for everything after seq 502 -> should replay seq 503, 504, 505.
        ws.send_json({"type": "resume_stream", "last_seq": 502})
        replayed = [_assert_valid_server_frame(ws.receive_json()) for _ in range(3)]
        assert [f["seq"] for f in replayed] == [503, 504, 505]
        assert [f["data"] for f in replayed] == ["line-503", "line-504", "line-505"]

    # Asking from seq 0 replays only the retained 500 frames (seq 6..505).
    with client.websocket_connect("/ws", headers={"Authorization": f"Bearer {key}"}) as ws:
        ws.send_json({"type": "resume_stream", "last_seq": 0})
        first = _assert_valid_server_frame(ws.receive_json())
        assert first["seq"] == 6


def test_ws_end_session_invokes_callback_and_closes(tmp_path: Path) -> None:
    key = generate_api_key()
    shutdown_called = False

    def on_end() -> None:
        nonlocal shutdown_called
        shutdown_called = True

    client = TestClient(create_app(tmp_path, api_key=key, on_end_session=on_end))
    with client.websocket_connect("/ws", headers={"Authorization": f"Bearer {key}"}) as ws:
        ws.send_json({"type": "end_session"})
        ended = _assert_valid_server_frame(ws.receive_json())
        assert ended == {"type": "session_ended", "seq": 1}
        with pytest.raises(WebSocketDisconnect):
            ws.receive_json()

    assert shutdown_called


def test_ws_command_length_limits_are_mode_aware(tmp_path: Path) -> None:
    key = generate_api_key()

    async def fake_runner(msg: CommandMessage, emit: EmitFn) -> None:
        await emit({"type": "done", "task_id": msg.task_id, "exit_code": 0})

    app = create_app(tmp_path, api_key=key, command_handler=fake_runner)
    client = TestClient(app)

    with client.websocket_connect("/ws", headers={"Authorization": f"Bearer {key}"}) as ws:
        # Agent mode allows up to 4000 characters.
        ws.send_json(
            {
                "type": "command",
                "task_id": "t-agent-ok",
                "mode": "agent",
                "agent_mode": "safe",
                "text": "x" * 4000,
            }
        )
        assert _assert_valid_server_frame(ws.receive_json())["type"] == "ack"
        assert _assert_valid_server_frame(ws.receive_json())["type"] == "done"

        # Agent mode rejects 4001 characters.
        ws.send_json(
            {
                "type": "command",
                "task_id": "t-agent-over",
                "mode": "agent",
                "agent_mode": "safe",
                "text": "x" * 4001,
            }
        )
        agent_err = _assert_valid_server_frame(ws.receive_json())
        assert agent_err["type"] == "error"
        assert agent_err["task_id"] == "t-agent-over"

        # Shell mode allows up to 500 characters.
        ws.send_json(
            {
                "type": "command",
                "task_id": "t-shell-ok",
                "mode": "shell",
                "agent_mode": "safe",
                "text": "x" * 500,
            }
        )
        assert _assert_valid_server_frame(ws.receive_json())["type"] == "ack"
        assert _assert_valid_server_frame(ws.receive_json())["type"] == "done"

        # Shell mode rejects 501 characters with mode-specific error.
        ws.send_json(
            {
                "type": "command",
                "task_id": "t-shell-over",
                "mode": "shell",
                "agent_mode": "safe",
                "text": "x" * 501,
            }
        )
        shell_err = _assert_valid_server_frame(ws.receive_json())
        assert shell_err["type"] == "error"
        assert shell_err["task_id"] == "t-shell-over"
        assert "shell commands are limited to 500 characters" in shell_err["message"]


def test_ws_client_log_is_non_blocking_and_does_not_bump_seq(tmp_path: Path) -> None:
    key = "a" * 64
    app = create_app(tmp_path, api_key=key)
    client = TestClient(app)

    with client.websocket_connect("/ws", headers={"Authorization": f"Bearer {key}"}) as ws:
        ws.send_json(
            {
                "type": "client_log",
                "level": "error",
                "source": "llm",
                "message": "ensureRuntimeLoaded: Error: OOM",
                "timestamp": "2026-12-16T10:45:22Z",
            }
        )
        ws.send_json({"type": "end_session"})
        ended = _assert_valid_server_frame(ws.receive_json())
        assert ended["type"] == "session_ended"
        assert ended["seq"] == 1

    log_file = tmp_path / ".brogrammer" / "mobile-logs.jsonl"
    assert log_file.exists()
    content = log_file.read_text(encoding="utf-8")
    assert "ensureRuntimeLoaded: Error: OOM" in content
