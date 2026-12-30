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

from bro_cli.app import create_app
from bro_cli.services.daemon import is_running, pid_file_path, spawn_background, wait_for_daemon_pid
from bro_cli.services.pairing import generate_api_key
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


def test_lifespan_cancelled_error_emits_shutdown_complete(tmp_path: Path) -> None:
    key = generate_api_key()
    shutdown_called = False

    def _on_shutdown() -> None:
        nonlocal shutdown_called
        shutdown_called = True

    fast_app = create_app(tmp_path, api_key=key, on_shutdown=_on_shutdown)
    sent: list[dict] = []
    calls = 0

    async def _receive() -> dict:
        nonlocal calls
        calls += 1
        if calls == 1:
            return {"type": "lifespan.startup"}
        raise asyncio.CancelledError()

    async def _send(message: dict) -> None:
        sent.append(message)

    scope = {
        "type": "lifespan",
        "asgi": {"version": "3.0", "spec_version": "2.0"},
        "state": {},
    }
    asyncio.run(fast_app(scope, _receive, _send))

    assert shutdown_called is True
    assert [m["type"] for m in sent] == [
        "lifespan.startup.complete",
        "lifespan.shutdown.complete",
    ]


def test_live_sigint_shutdown_with_active_ws_is_clean(tmp_path: Path, capsys) -> None:
    import io
    import logging
    import signal
    import threading
    from datetime import datetime

    from bro_cli.cli import _BrogrammerServer, build_uvicorn_config
    from bro_cli.services.activity_log import ActivityLog, configure_verbose_logging

    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]

    uvicorn_logger = logging.getLogger("uvicorn")
    uvicorn_error = logging.getLogger("uvicorn.error")
    uvicorn_access = logging.getLogger("uvicorn.access")
    bro_logger = logging.getLogger("bro_cli")
    saved = (
        uvicorn_logger.filters[:],
        uvicorn_logger.handlers[:],
        uvicorn_logger.level,
        uvicorn_error.filters[:],
        uvicorn_error.handlers[:],
        uvicorn_error.propagate,
        uvicorn_error.level,
        uvicorn_access.filters[:],
        uvicorn_access.handlers[:],
        uvicorn_access.propagate,
        uvicorn_access.level,
        bro_logger.filters[:],
        bro_logger.level,
    )
    try:
        key = generate_api_key()
        buf = io.StringIO()
        log = ActivityLog(
            stream=buf,
            color=False,
            secrets=(key,),
            clock=lambda: datetime(2026, 12, 30, 18, 10, 0),
        )
        shutdown_called = False

        def _on_shutdown() -> None:
            nonlocal shutdown_called
            shutdown_called = True

        fast_app = create_app(
            tmp_path,
            api_key=key,
            activity_log=log,
            on_shutdown=_on_shutdown,
        )
        cfg = build_uvicorn_config(fast_app, "127.0.0.1", port, verbose=False)
        server = _BrogrammerServer(cfg, activity_log=log)
        configure_verbose_logging(
            False,
            secrets=(key,),
            activity_log=log,
            is_shutting_down=lambda: server.should_exit or server.force_exit,
        )

        client_error: list[BaseException] = []

        def _send_sigint() -> None:
            if sys.platform == "win32":
                signal.raise_signal(signal.SIGINT)
            else:
                os.kill(os.getpid(), signal.SIGINT)

        def _client_worker() -> None:
            async def _connect_and_wait() -> None:
                deadline = time.monotonic() + 5.0
                while not server.started and time.monotonic() < deadline:
                    await asyncio.sleep(0.02)
                if not server.started:
                    raise TimeoutError("server did not start within 5s")
                async with websockets.connect(
                    f"ws://127.0.0.1:{port}/ws",
                    additional_headers={"Authorization": f"Bearer {key}"},
                    proxy=None,
                ) as ws:
                    wait_deadline = time.monotonic() + 2.0
                    while "Mobile connected" not in buf.getvalue() and time.monotonic() < wait_deadline:
                        await asyncio.sleep(0.02)
                    _send_sigint()
                    exit_deadline = time.monotonic() + 2.0
                    while not server.should_exit and time.monotonic() < exit_deadline:
                        await asyncio.sleep(0.02)
                    if not server.should_exit:
                        raise TimeoutError("SIGINT did not set server.should_exit")
                    try:
                        await asyncio.wait_for(ws.recv(), timeout=3.0)
                    except websockets.ConnectionClosed:
                        pass

            try:
                asyncio.run(_connect_and_wait())
            except BaseException as exc:
                client_error.append(exc)
            finally:
                if not server.should_exit:
                    server.should_exit = True

        worker = threading.Thread(target=_client_worker, daemon=True)
        worker.start()
        server.run()
        worker.join(timeout=3.0)

        assert not client_error, client_error
        assert shutdown_called is True
        output = buf.getvalue()
        stderr = capsys.readouterr().err
        assert "[WS] Mobile connected" in output
        assert "[WS] Mobile disconnected" in output
        assert "[HOST] Stopping host daemon..." in output
        assert "ERROR:" not in output
        assert "Traceback" not in output
        assert "ERROR:" not in stderr
        assert "Traceback" not in stderr
    finally:
        (
            uvicorn_logger.filters[:],
            uvicorn_logger.handlers[:],
            uvicorn_logger.level,
            uvicorn_error.filters[:],
            uvicorn_error.handlers[:],
            uvicorn_error.propagate,
            uvicorn_error.level,
            uvicorn_access.filters[:],
            uvicorn_access.handlers[:],
            uvicorn_access.propagate,
            uvicorn_access.level,
            bro_logger.filters[:],
            bro_logger.level,
        ) = saved


def test_unhandled_endpoint_runtime_error_still_logs_err(tmp_path: Path) -> None:
    import io
    import logging
    import threading
    import urllib.error
    import urllib.request

    from bro_cli.cli import _BrogrammerServer, build_uvicorn_config
    from bro_cli.services.activity_log import ActivityLog, configure_verbose_logging

    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]

    uvicorn_logger = logging.getLogger("uvicorn")
    uvicorn_error = logging.getLogger("uvicorn.error")
    uvicorn_access = logging.getLogger("uvicorn.access")
    bro_logger = logging.getLogger("bro_cli")
    saved = (
        uvicorn_logger.filters[:],
        uvicorn_logger.handlers[:],
        uvicorn_logger.level,
        uvicorn_error.filters[:],
        uvicorn_error.handlers[:],
        uvicorn_error.propagate,
        uvicorn_error.level,
        uvicorn_access.filters[:],
        uvicorn_access.handlers[:],
        uvicorn_access.propagate,
        uvicorn_access.level,
        bro_logger.filters[:],
        bro_logger.level,
    )
    try:
        buf = io.StringIO()
        log = ActivityLog(stream=buf, color=False)
        fast_app = create_app(tmp_path, api_key=generate_api_key(), activity_log=log)

        @fast_app.get("/boom")
        async def _boom() -> dict[str, str]:
            raise RuntimeError("boom-endpoint-failure")

        cfg = build_uvicorn_config(fast_app, "127.0.0.1", port, verbose=False)
        server = _BrogrammerServer(cfg, activity_log=log)
        configure_verbose_logging(
            False,
            activity_log=log,
            is_shutting_down=lambda: server.should_exit or server.force_exit,
        )

        status_codes: list[int] = []
        worker_errors: list[BaseException] = []

        def _hit_boom() -> None:
            try:
                deadline = time.monotonic() + 5.0
                while not server.started and time.monotonic() < deadline:
                    time.sleep(0.02)
                if not server.started:
                    raise TimeoutError("server did not start within 5s")
                try:
                    with urllib.request.urlopen(f"http://127.0.0.1:{port}/boom", timeout=3.0) as resp:
                        status_codes.append(resp.status)
                except urllib.error.HTTPError as exc:
                    status_codes.append(exc.code)
            except BaseException as exc:
                worker_errors.append(exc)
            finally:
                server.should_exit = True

        worker = threading.Thread(target=_hit_boom, daemon=True)
        worker.start()
        server.run()
        worker.join(timeout=3.0)

        assert not worker_errors, worker_errors
        output = buf.getvalue()
        assert status_codes == [500]
        assert "[ERR]" in output
        assert "boom-endpoint-failure" in output
    finally:
        (
            uvicorn_logger.filters[:],
            uvicorn_logger.handlers[:],
            uvicorn_logger.level,
            uvicorn_error.filters[:],
            uvicorn_error.handlers[:],
            uvicorn_error.propagate,
            uvicorn_error.level,
            uvicorn_access.filters[:],
            uvicorn_access.handlers[:],
            uvicorn_access.propagate,
            uvicorn_access.level,
            bro_logger.filters[:],
            bro_logger.level,
        ) = saved
