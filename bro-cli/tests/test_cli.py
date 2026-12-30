from __future__ import annotations

import sys
from pathlib import Path

from typer.testing import CliRunner

from bro_cli.cli import _daemon_start_cmd, app, build_uvicorn_config
from bro_cli.services.daemon import is_running, pid_file_path, read_pid, remove_pid, stop_daemon, write_pid

runner = CliRunner()


_PLAIN_ENV = {"NO_COLOR": "1", "TERM": "dumb"}


def test_cli_help_lists_start_and_stop() -> None:
    result = runner.invoke(app, ["--help"], env=_PLAIN_ENV)
    assert result.exit_code == 0
    assert "start" in result.output
    assert "stop" in result.output


def test_start_help_lists_required_options() -> None:
    result = runner.invoke(app, ["start", "--help"], env=_PLAIN_ENV)
    assert result.exit_code == 0
    assert "--background" in result.output
    assert "--host" in result.output
    assert "--port" in result.output
    assert "--verbose" in result.output


def test_stop_without_running_daemon(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.chdir(tmp_path)
    result = runner.invoke(app, ["stop"])
    assert result.exit_code == 1
    assert "No running Brogrammer daemon" in result.output


def test_pid_file_roundtrip_and_stale_cleanup(tmp_path: Path) -> None:
    assert read_pid(tmp_path) is None

    path = write_pid(tmp_path, 999999)
    assert path == pid_file_path(tmp_path)
    assert read_pid(tmp_path) == 999999
    assert not is_running(999999)

    stopped, msg = stop_daemon(tmp_path)
    assert not stopped
    assert "stale PID" in msg
    assert not path.exists()

    remove_pid(tmp_path)
    assert read_pid(tmp_path) is None


def test_background_start_rejects_duplicate_and_stops_cleanly(
    tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "global_home"))
    monkeypatch.chdir(tmp_path)

    first = runner.invoke(app, ["start", "--background", "--host", "127.0.0.1"])
    assert first.exit_code == 0, first.output
    pid = read_pid(tmp_path)
    assert pid is not None and is_running(pid)

    try:
        dup = runner.invoke(app, ["start", "--background"])
        assert dup.exit_code == 1
        assert "already running" in dup.output
    finally:
        stopped = runner.invoke(app, ["stop"])
        assert stopped.exit_code == 0, stopped.output

    assert not pid_file_path(tmp_path).exists()
    assert not is_running(pid)


def test_daemon_start_cmd_unfrozen_and_frozen(monkeypatch) -> None:
    monkeypatch.delattr(sys, "frozen", raising=False)
    assert _daemon_start_cmd(8765, None) == [sys.executable, "-m", "bro_cli", "start", "--port", "8765"]
    assert _daemon_start_cmd(9000, "192.168.1.50") == [
        sys.executable,
        "-m",
        "bro_cli",
        "start",
        "--port",
        "9000",
        "--host",
        "192.168.1.50",
    ]

    monkeypatch.setattr(sys, "frozen", True, raising=False)
    assert _daemon_start_cmd(8765, None) == [sys.executable, "start", "--port", "8765"]
    assert _daemon_start_cmd(9000, "192.168.1.50") == [
        sys.executable,
        "start",
        "--port",
        "9000",
        "--host",
        "192.168.1.50",
    ]


def test_daemon_start_cmd_forwards_verbose(monkeypatch) -> None:
    monkeypatch.delattr(sys, "frozen", raising=False)
    assert _daemon_start_cmd(8765, None, verbose=True) == [
        sys.executable,
        "-m",
        "bro_cli",
        "start",
        "--port",
        "8765",
        "--verbose",
    ]

    monkeypatch.setattr(sys, "frozen", True, raising=False)
    assert _daemon_start_cmd(8765, None, verbose=True) == [
        sys.executable,
        "start",
        "--port",
        "8765",
        "--verbose",
    ]


def test_build_uvicorn_config_verbose_toggle(tmp_path: Path) -> None:
    from bro_cli.app import create_app
    from bro_cli.services.pairing import generate_api_key

    fast_app = create_app(tmp_path, api_key=generate_api_key())
    quiet_cfg = build_uvicorn_config(fast_app, "127.0.0.1", 8765, verbose=False)
    assert quiet_cfg.access_log is False
    assert quiet_cfg.log_level == "warning"
    assert quiet_cfg.timeout_graceful_shutdown == 3

    verbose_cfg = build_uvicorn_config(fast_app, "127.0.0.1", 8765, verbose=True)
    assert verbose_cfg.access_log is True
    assert verbose_cfg.log_level == "debug"
    assert verbose_cfg.timeout_graceful_shutdown == 3


def test_brogrammer_server_single_and_double_sigint_clean_shutdown(
    tmp_path: Path, capsys
) -> None:
    import io
    import logging
    import signal
    import threading
    import time
    from datetime import datetime

    from bro_cli.app import create_app
    from bro_cli.cli import _BrogrammerServer
    from bro_cli.services.activity_log import ActivityLog, configure_verbose_logging
    from bro_cli.services.pairing import generate_api_key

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
        for double_sigint in (False, True):
            buf = io.StringIO()
            log = ActivityLog(
                stream=buf,
                color=False,
                clock=lambda: datetime(2026, 12, 30, 18, 5, 0),
            )
            shutdown_called = False

            def _on_shutdown() -> None:
                nonlocal shutdown_called
                shutdown_called = True

            fast_app = create_app(
                tmp_path,
                api_key=generate_api_key(),
                activity_log=log,
                on_shutdown=_on_shutdown,
            )
            cfg = build_uvicorn_config(fast_app, "127.0.0.1", 0, verbose=False)
            server = _BrogrammerServer(cfg, activity_log=log)
            configure_verbose_logging(
                False,
                activity_log=log,
                is_shutting_down=lambda srv=server: srv.should_exit or srv.force_exit,
            )

            def _send_sigint() -> None:
                import os

                if sys.platform == "win32":
                    signal.raise_signal(signal.SIGINT)
                else:
                    os.kill(os.getpid(), signal.SIGINT)

            trigger_errors: list[BaseException] = []

            def _trigger(
                srv: _BrogrammerServer = server,
                send_twice: bool = double_sigint,
                errs: list[BaseException] = trigger_errors,
            ) -> None:
                try:
                    deadline = time.monotonic() + 5.0
                    while not srv.started and time.monotonic() < deadline:
                        time.sleep(0.02)
                    if not srv.started:
                        errs.append(TimeoutError("server did not start within 5s"))
                        srv.should_exit = True
                        return
                    _send_sigint()
                    if send_twice:
                        time.sleep(0.02)
                        _send_sigint()
                    exit_deadline = time.monotonic() + 3.0
                    while not srv.should_exit and time.monotonic() < exit_deadline:
                        time.sleep(0.02)
                    if not srv.should_exit:
                        errs.append(TimeoutError("SIGINT did not set server.should_exit"))
                except BaseException as exc:
                    errs.append(exc)
                finally:
                    if not srv.should_exit:
                        srv.should_exit = True

            t = threading.Thread(target=_trigger, daemon=True)
            t.start()
            server.run()
            t.join(timeout=2.0)
            assert not trigger_errors, trigger_errors

            output = buf.getvalue()
            stderr = capsys.readouterr().err
            assert shutdown_called is True
            assert output.count("[18:05:00] [HOST] Stopping host daemon...") == 1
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


def test_brogrammer_server_bind_error_exits_and_logs_err(tmp_path: Path) -> None:
    import io
    import logging
    import socket

    import pytest

    from bro_cli.app import create_app
    from bro_cli.cli import _BrogrammerServer
    from bro_cli.services.activity_log import ActivityLog, configure_verbose_logging
    from bro_cli.services.pairing import generate_api_key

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
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as blocker:
            blocker.bind(("127.0.0.1", 0))
            blocker.listen(1)
            occupied_port = blocker.getsockname()[1]

            buf = io.StringIO()
            log = ActivityLog(stream=buf, color=False)
            fast_app = create_app(tmp_path, api_key=generate_api_key(), activity_log=log)
            cfg = build_uvicorn_config(fast_app, "127.0.0.1", occupied_port, verbose=False)
            server = _BrogrammerServer(cfg, activity_log=log)
            configure_verbose_logging(
                False,
                activity_log=log,
                is_shutting_down=lambda: server.should_exit or server.force_exit,
            )

            with pytest.raises(SystemExit) as exc_info:
                server.run()
            assert exc_info.value.code != 0
            assert "[ERR]" in buf.getvalue()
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


def test_stop_daemon_refuses_to_kill_reused_pid(tmp_path: Path, monkeypatch) -> None:
    import os

    import psutil

    from bro_cli.services.daemon import is_brogrammer_process
    from bro_cli.services.state import runtime_info_path, write_runtime_info

    my_pid = os.getpid()
    write_pid(tmp_path, my_pid)
    write_runtime_info(tmp_path, host="127.0.0.1", port=8765, pid=my_pid, create_time=100.0)

    assert not is_brogrammer_process(my_pid, expected_create_time=100.0)
    stopped, msg = stop_daemon(tmp_path)
    assert not stopped
    assert "stale PID" in msg and "reused" in msg
    assert psutil.pid_exists(my_pid)
    assert not pid_file_path(tmp_path).exists()
    assert not runtime_info_path(tmp_path).exists()

    class _FakeProc:
        def status(self) -> str:
            return psutil.STATUS_RUNNING

        def create_time(self) -> float:
            return 500.0

        def cmdline(self) -> list[str]:
            return ["python", "-m", "bro_cli", "start"]

        def name(self) -> str:
            return "python.exe"

    monkeypatch.setattr(psutil, "pid_exists", lambda _pid: True)
    monkeypatch.setattr(psutil, "Process", lambda _pid: _FakeProc())
    assert is_brogrammer_process(4242, expected_create_time=500.5)
    assert not is_brogrammer_process(4242, expected_create_time=490.0)


def test_start_help_and_daemon_cmd_include_eco_and_max_tabs(monkeypatch) -> None:
    help_res = runner.invoke(app, ["start", "--help"], env=_PLAIN_ENV)
    assert help_res.exit_code == 0
    assert "--max-tabs" in help_res.output
    assert "--eco" in help_res.output

    monkeypatch.delattr(sys, "frozen", raising=False)
    assert _daemon_start_cmd(8765, None) == [sys.executable, "-m", "bro_cli", "start", "--port", "8765"]
    assert _daemon_start_cmd(8765, None, max_tabs=3, eco=True) == [
        sys.executable,
        "-m",
        "bro_cli",
        "start",
        "--port",
        "8765",
        "--max-tabs",
        "3",
        "--eco",
    ]

