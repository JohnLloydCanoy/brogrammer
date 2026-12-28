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

    verbose_cfg = build_uvicorn_config(fast_app, "127.0.0.1", 8765, verbose=True)
    assert verbose_cfg.access_log is True
    assert verbose_cfg.log_level == "debug"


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

