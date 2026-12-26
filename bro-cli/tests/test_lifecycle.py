from __future__ import annotations

import asyncio
import json
import os
import socket
import ssl
import sys
import time
from pathlib import Path

import psutil
import websockets
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from bro_cli.services.daemon import is_running, pid_file_path, spawn_background, wait_for_daemon_pid
from bro_cli.services.pairing import generate_api_key
from bro_cli.app import create_app
from bro_cli.services.state import load_sessions, runtime_info_path, upsert_session

REPO_ROOT = Path(__file__).resolve().parents[2]
WS_SERVER_VALIDATOR = Draft202012Validator(
    json.loads((REPO_ROOT / "shared" / "schemas" / "ws-server.schema.json").read_text(encoding="utf-8"))
)


def test_cancel_while_waiting_for_confirmation_frees_lock(tmp_path: Path) -> None:
    key = generate_api_key()
    client = TestClient(create_app(tmp_path, api_key=key, confirm_timeout_sec=30.0))

    with client.websocket_connect("/ws", headers={"Authorization": f"Bearer {key}"}) as ws:
        ws.send_json(
            {
                "type": "command",
                "task_id": "t-confirm-cancel",
                "mode": "shell",
                "agent_mode": "safe",
                "text": "Remove-Item missing.txt" if os.name == "nt" else "rm missing.txt",
            }
        )
        assert ws.receive_json()["type"] == "ack"
        req = ws.receive_json()
        WS_SERVER_VALIDATOR.validate(req)
        assert req["type"] == "confirm_request"

        ws.send_json({"type": "cancel", "task_id": "t-confirm-cancel"})
        canceled = ws.receive_json()
        WS_SERVER_VALIDATOR.validate(canceled)
        assert canceled["type"] == "error"
        assert "canceled" in canceled["message"]

        # Subsequent command works immediately (single-task lock was freed).
        ws.send_json(
            {
                "type": "command",
                "task_id": "t-after-cancel",
                "mode": "shell",
                "agent_mode": "safe",
                "text": "echo free",
            }
        )
        assert ws.receive_json()["type"] == "ack"
        while True:
            frame = ws.receive_json()
            WS_SERVER_VALIDATOR.validate(frame)
            if frame["type"] == "done":
                assert frame["exit_code"] == 0
                break


def test_end_session_kills_active_shell_tree_and_preserves_sessions(
    tmp_path: Path, monkeypatch
) -> None:
    repo = tmp_path / "repo"
    repo.mkdir()
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    upsert_session(repo, "conv-keep", last_prompt="keep this history")

    key = generate_api_key()
    shutdown_called = False

    def on_end() -> None:
        nonlocal shutdown_called
        shutdown_called = True

    client = TestClient(create_app(repo, api_key=key, on_end_session=on_end))
    (repo / "spawn_child.py").write_text(
        "import subprocess, sys, time\n"
        "p = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(30)'])\n"
        "open('child.pid', 'w').write(str(p.pid))\n"
        "time.sleep(30)\n",
        encoding="utf-8",
    )

    with client.websocket_connect("/ws", headers={"Authorization": f"Bearer {key}"}) as ws:
        ws.send_json(
            {
                "type": "command",
                "task_id": "t-active-end",
                "mode": "shell",
                "agent_mode": "safe",
                "text": "python spawn_child.py",
            }
        )
        assert ws.receive_json()["type"] == "ack"

        # Wait briefly for grandchild PID file if created.
        deadline = time.monotonic() + 2.0
        while not (repo / "child.pid").exists() and time.monotonic() < deadline:
            time.sleep(0.05)

        ws.send_json({"type": "end_session"})
        frames = []
        while True:
            frame = ws.receive_json()
            WS_SERVER_VALIDATOR.validate(frame)
            frames.append(frame)
            if frame["type"] == "session_ended":
                break

    assert shutdown_called
    assert any(f["type"] == "session_ended" for f in frames)
    if (repo / "child.pid").exists():
        child_pid = int((repo / "child.pid").read_text(encoding="utf-8").strip())
        time.sleep(0.2)
        assert not psutil.pid_exists(child_pid)

    sessions = load_sessions(repo)
    assert len(sessions) == 1
    assert sessions[0]["conversation_id"] == "conv-keep"


def test_live_daemon_shuts_down_on_ws_end_session_within_2s(
    tmp_path: Path, monkeypatch
) -> None:
    repo = tmp_path / "repo"
    repo.mkdir()
    bro_home = tmp_path / "bro_home"
    monkeypatch.setenv("BROGRAMMER_HOME", str(bro_home))
    upsert_session(repo, "conv-survive", last_prompt="survive shutdown")

    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]

    key = generate_api_key()
    env = {
        **os.environ,
        "BROGRAMMER_HOME": str(bro_home),
        "BROGRAMMER_API_KEY": key,
        "BROGRAMMER_DAEMON_CHILD": "1",
    }
    proc = spawn_background(
        [sys.executable, "-m", "bro_cli", "start", "--host", "127.0.0.1", "--port", str(port)],
        cwd=repo,
        env=env,
    )
    pid = wait_for_daemon_pid(repo, proc, timeout=8.0)

    async def send_end_session() -> dict:
        uri = f"wss://127.0.0.1:{port}/ws"
        ssl_ctx = ssl.create_default_context(cafile=str(bro_home / "tls" / "cert.pem"))
        # Retry briefly while Uvicorn finishes binding after lifespan startup.
        for _ in range(20):
            try:
                async with websockets.connect(
                    uri,
                    ssl=ssl_ctx,
                    additional_headers={"Authorization": f"Bearer {key}"},
                    proxy=None,
                ) as ws:
                    await ws.send(json.dumps({"type": "end_session"}))
                    raw = await asyncio.wait_for(ws.recv(), timeout=3.0)
                    return json.loads(raw)
            except OSError:
                await asyncio.sleep(0.1)
        raise RuntimeError("Could not connect to live daemon WebSocket")

    try:
        t0 = time.monotonic()
        ended = asyncio.run(send_end_session())
        WS_SERVER_VALIDATOR.validate(ended)
        assert ended["type"] == "session_ended"

        # Wait up to 2s for graceful daemon exit and cleanup.
        deadline = t0 + 2.0
        while is_running(pid) and time.monotonic() < deadline:
            time.sleep(0.05)

        assert not is_running(pid), f"Daemon PID {pid} did not exit within 2s"
        assert not pid_file_path(repo).exists()
        assert not runtime_info_path(repo).exists()
    finally:
        if is_running(pid):
            psutil.Process(pid).kill()

    sessions = load_sessions(repo)
    assert len(sessions) == 1
    assert sessions[0]["conversation_id"] == "conv-survive"
