from __future__ import annotations

import asyncio
import json
import os
import sys
import time
from pathlib import Path
from typing import Any

import psutil
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from bro_cli.services.pairing import generate_api_key
from bro_cli.app import create_app
from bro_cli.runners.shell_runner import ShellRunner

WS_SERVER_SCHEMA_PATH = (
    Path(__file__).resolve().parents[2] / "shared" / "schemas" / "ws-server.schema.json"
)
_WS_SERVER_VALIDATOR = Draft202012Validator(
    json.loads(WS_SERVER_SCHEMA_PATH.read_text(encoding="utf-8"))
)


def _py_cmd(code: str) -> str:
    py = sys.executable.replace("\\", "/")
    if os.name == "nt":
        return f'& "{py}" -c "{code}"'
    return f'"{py}" -c "{code}"'


def _collect_frames() -> tuple[list[dict[str, Any]], Any]:
    frames: list[dict[str, Any]] = []
    seq = 0

    async def emit(frame: dict[str, Any]) -> dict[str, Any]:
        nonlocal seq
        seq += 1
        stamped = {**frame, "seq": seq}
        _WS_SERVER_VALIDATOR.validate(stamped)
        frames.append(stamped)
        return stamped

    return frames, emit


def test_shell_runner_streams_stdout_stderr_and_exit_codes(tmp_path: Path) -> None:
    runner = ShellRunner(tmp_path, timeout_sec=10.0)
    frames, emit = _collect_frames()

    cmd = _py_cmd("import sys; print('hello-out'); print('hello-err', file=sys.stderr)")
    asyncio.run(runner.run("t-1", cmd, emit))

    stdout_text = "".join(f["data"] for f in frames if f.get("stream") == "stdout")
    stderr_text = "".join(f["data"] for f in frames if f.get("stream") == "stderr")
    assert "hello-out" in stdout_text
    assert "hello-err" in stderr_text
    assert frames[-1]["type"] == "done"
    assert frames[-1]["exit_code"] == 0

    frames2, emit2 = _collect_frames()
    asyncio.run(runner.run("t-2", _py_cmd("import sys; sys.exit(7)"), emit2))
    assert frames2[-1]["type"] == "done"
    assert frames2[-1]["exit_code"] == 7


def test_shell_runner_stdin_is_devnull(tmp_path: Path) -> None:
    runner = ShellRunner(tmp_path, timeout_sec=5.0)
    frames, emit = _collect_frames()

    cmd = _py_cmd("import sys; data = sys.stdin.read(); print('LEN=' + str(len(data)))")
    asyncio.run(runner.run("t-stdin", cmd, emit))

    stdout_text = "".join(f["data"] for f in frames if f.get("stream") == "stdout")
    assert "LEN=0" in stdout_text
    assert frames[-1]["type"] == "done"
    assert frames[-1]["exit_code"] == 0


def test_shell_runner_scoped_cwd_and_escape_rejection(tmp_path: Path) -> None:
    sub = tmp_path / "nested"
    sub.mkdir()
    runner = ShellRunner(tmp_path, timeout_sec=10.0)

    frames, emit = _collect_frames()
    asyncio.run(runner.run("t-cd", "cd nested", emit))
    assert runner.cwd == sub.resolve()
    assert frames[-1]["type"] == "done"

    # Subsequent command runs in updated cwd.
    frames_pwd, emit_pwd = _collect_frames()
    asyncio.run(runner.run("t-pwd", _py_cmd("import os; print(os.getcwd())"), emit_pwd))
    out = "".join(f["data"] for f in frames_pwd if f.get("stream") == "stdout")
    assert "nested" in out

    # Escaping above project root must be blocked.
    frames_esc, emit_esc = _collect_frames()
    asyncio.run(runner.run("t-esc", "cd ../..", emit_esc))
    assert runner.cwd == sub.resolve()
    assert frames_esc[-1]["type"] == "error"
    assert "escapes project root" in frames_esc[-1]["message"]


def test_shell_runner_timeout_kills_process_tree(tmp_path: Path) -> None:
    runner = ShellRunner(tmp_path, timeout_sec=1.5)
    frames, emit = _collect_frames()
    pid_file = (tmp_path / "child.pid").as_posix()

    cmd = _py_cmd(
        "import subprocess, sys, time; "
        "p = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(30)']); "
        f"open('{pid_file}', 'w').write(str(p.pid)); "
        "time.sleep(30)"
    )
    asyncio.run(runner.run("t-timeout", cmd, emit))

    assert frames[-1]["type"] == "error"
    assert "timed out" in frames[-1]["message"]
    child_pid_path = tmp_path / "child.pid"
    if child_pid_path.exists():
        child_pid = int(child_pid_path.read_text(encoding="utf-8").strip())
        time.sleep(0.2)
        assert not psutil.pid_exists(child_pid)


def test_ws_shell_mode_end_to_end_and_cancel(tmp_path: Path) -> None:
    key = generate_api_key()
    client = TestClient(create_app(tmp_path, api_key=key, shell_timeout_sec=15.0))

    with client.websocket_connect("/ws", headers={"Authorization": f"Bearer {key}"}) as ws:
        ws.send_json(
            {
                "type": "command",
                "task_id": "ws-sh-1",
                "mode": "shell",
                "agent_mode": "safe",
                "text": "echo ws-shell-ok",
            }
        )
        received: list[dict[str, Any]] = []
        while True:
            frame = ws.receive_json()
            _WS_SERVER_VALIDATOR.validate(frame)
            received.append(frame)
            if frame["type"] in ("done", "error"):
                break

        assert received[0]["type"] == "ack"
        assert received[-1]["type"] == "done"
        assert received[-1]["exit_code"] == 0
        output = "".join(f["data"] for f in received if f["type"] == "output_chunk")
        assert "ws-shell-ok" in output

        # Cancel a running shell command mid-flight.
        ws.send_json(
            {
                "type": "command",
                "task_id": "ws-sh-cancel",
                "mode": "shell",
                "agent_mode": "safe",
                "text": "Start-Sleep -Seconds 30" if os.name == "nt" else "sleep 30",
            }
        )
        ack = ws.receive_json()
        assert ack["type"] == "ack"

        ws.send_json({"type": "cancel", "task_id": "ws-sh-cancel"})
        terminal = ws.receive_json()
        _WS_SERVER_VALIDATOR.validate(terminal)
        assert terminal["type"] == "error"
        assert "canceled" in terminal["message"]
