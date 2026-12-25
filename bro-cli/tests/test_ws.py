from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator
from starlette.websockets import WebSocketDisconnect

from bro_cli.api.schemas import SHELL_MAX_CHARS
from bro_cli.api.ws import CommandMessage, EmitFn, WsSessionManager
from bro_cli.app import create_app
from bro_cli.runners.terminal_manager import TerminalManager
from bro_cli.services.pairing import generate_api_key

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
                "text": "x" * (SHELL_MAX_CHARS + 1),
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
        # Agent mode allows up to 16000 characters.
        ws.send_json(
            {
                "type": "command",
                "task_id": "t-agent-ok",
                "mode": "agent",
                "agent_mode": "safe",
                "text": "x" * 16000,
            }
        )
        assert _assert_valid_server_frame(ws.receive_json())["type"] == "ack"
        assert _assert_valid_server_frame(ws.receive_json())["type"] == "done"

        # Agent mode rejects 16001 characters.
        ws.send_json(
            {
                "type": "command",
                "task_id": "t-agent-over",
                "mode": "agent",
                "agent_mode": "safe",
                "text": "x" * 16001,
            }
        )
        agent_err = _assert_valid_server_frame(ws.receive_json())
        assert agent_err["type"] == "error"
        assert agent_err["task_id"] == "t-agent-over"

        # Shell mode allows up to SHELL_MAX_CHARS (16000) characters.
        ws.send_json(
            {
                "type": "command",
                "task_id": "t-shell-ok",
                "mode": "shell",
                "agent_mode": "safe",
                "text": "x" * SHELL_MAX_CHARS,
            }
        )
        assert _assert_valid_server_frame(ws.receive_json())["type"] == "ack"
        assert _assert_valid_server_frame(ws.receive_json())["type"] == "done"

        # Shell mode rejects SHELL_MAX_CHARS + 1 characters with mode-specific error.
        ws.send_json(
            {
                "type": "command",
                "task_id": "t-shell-over",
                "mode": "shell",
                "agent_mode": "safe",
                "text": "x" * (SHELL_MAX_CHARS + 1),
            }
        )
        shell_err = _assert_valid_server_frame(ws.receive_json())
        assert shell_err["type"] == "error"
        assert shell_err["task_id"] == "t-shell-over"
        assert f"at most {SHELL_MAX_CHARS} characters" in shell_err["message"]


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


class _FakeSocket:
    def __init__(self) -> None:
        self.sent: list[dict[str, Any]] = []
        self.closed_args: tuple[int, str] | None = None

    async def send_json(self, data: dict[str, Any]) -> None:
        self.sent.append(data)

    async def close(self, code: int = 1000, reason: str = "") -> None:
        self.closed_args = (code, reason)


class _StubPtyBackend:
    def __init__(self, argv: list[str], cwd: Path, cols: int, rows: int) -> None:
        self.cols = cols
        self.rows = rows
        self.written: list[str] = []
        self.closed = False

    @property
    def pid(self) -> int | None:
        return None

    def is_alive(self) -> bool:
        return not self.closed

    def read(self, size: int = 4096) -> str:
        return ""

    def write(self, data: str) -> None:
        self.written.append(data)

    def resize(self, cols: int, rows: int) -> None:
        self.cols = cols
        self.rows = rows

    def exit_status(self) -> int | None:
        return 0 if self.closed else None

    def close(self) -> None:
        self.closed = True


def test_ws_attach_exclusive_replaces_stale_socket_and_replays_tabs(tmp_path: Path) -> None:
    async def run() -> None:
        tm = TerminalManager(
            tmp_path,
            backend_factory=_StubPtyBackend,
            shell_resolver=lambda: ["pwsh.exe"],
            provider_poll_sec=10.0,
        )
        manager = WsSessionManager("boot-excl", terminal_manager=tm)
        old_ws = _FakeSocket()
        new_ws = _FakeSocket()

        await manager.attach_exclusive(old_ws)  # type: ignore[arg-type]
        assert old_ws.sent == []

        await manager.handle_raw_message({"type": "create_terminal", "cols": 80, "rows": 24})
        assert old_ws.sent[-1]["type"] == "terminal_list"
        _assert_valid_server_frame(old_ws.sent[-1])
        tab_id = old_ws.sent[-1]["terminals"][0]["tab_id"]

        await manager.attach_exclusive(new_ws)  # type: ignore[arg-type]
        assert old_ws.closed_args == (1001, "Replaced by new connection")
        assert new_ws.sent[0]["type"] == "terminal_list"
        _assert_valid_server_frame(new_ws.sent[0])
        assert new_ws.sent[0]["terminals"][0]["tab_id"] == tab_id

        # Detaching superseded socket must NOT clear the active socket.
        manager.detach(old_ws)  # type: ignore[arg-type]
        await manager.handle_raw_message({"type": "close_terminal", "tab_id": tab_id})
        assert any(f["type"] == "terminal_closed" and f["tab_id"] == tab_id for f in new_ws.sent)
        await tm.kill_all()

    asyncio.run(run())


def test_ws_routes_terminal_messages_concurrently_while_task_running(tmp_path: Path) -> None:
    async def run() -> None:
        release = asyncio.Event()
        backends: list[_StubPtyBackend] = []

        def factory(argv: list[str], cwd: Path, cols: int, rows: int) -> _StubPtyBackend:
            b = _StubPtyBackend(argv, cwd, cols, rows)
            backends.append(b)
            return b

        async def slow_cmd(msg: CommandMessage, emit: EmitFn) -> None:
            await release.wait()
            await emit({"type": "done", "task_id": msg.task_id, "exit_code": 0})

        tm = TerminalManager(
            tmp_path,
            backend_factory=factory,
            shell_resolver=lambda: ["pwsh.exe"],
            provider_poll_sec=10.0,
        )
        manager = WsSessionManager("boot-pty", command_handler=slow_cmd, terminal_manager=tm)
        ws = _FakeSocket()
        await manager.attach_exclusive(ws)  # type: ignore[arg-type]

        await manager.handle_raw_message(
            {
                "type": "command",
                "task_id": "t-busy",
                "mode": "agent",
                "agent_mode": "safe",
                "text": "long task",
            }
        )
        assert manager.active_task_id == "t-busy"

        # Terminal ops must succeed concurrently even while legacy command is active.
        await manager.handle_raw_message({"type": "create_terminal", "cols": 80, "rows": 24})
        list_frame = next(f for f in ws.sent if f["type"] == "terminal_list")
        _assert_valid_server_frame(list_frame)
        tab_id = list_frame["terminals"][0]["tab_id"]

        await manager.handle_raw_message(
            {"type": "terminal_input", "tab_id": tab_id, "data": "ls\r"}
        )
        await manager.handle_raw_message(
            {"type": "terminal_resize", "tab_id": tab_id, "cols": 100, "rows": 35}
        )
        await manager.handle_raw_message({"type": "restart_terminal", "tab_id": tab_id})
        assert backends[0].written == ["ls\r"]
        assert (backends[0].cols, backends[0].rows) == (100, 35)
        assert backends[0].closed

        release.set()
        await asyncio.sleep(0.05)
        await manager.handle_raw_message({"type": "end_session"})
        assert tm.list_tabs() == []

    asyncio.run(run())
