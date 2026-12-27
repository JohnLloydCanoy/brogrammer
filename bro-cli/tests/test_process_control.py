from __future__ import annotations

import subprocess
import sys

import pytest

from bro_cli.services.process_control import WindowsProcessJob, apply_low_priority


def test_apply_low_priority_returns_bool_safely() -> None:
    result = apply_low_priority()
    assert isinstance(result, bool)


@pytest.mark.skipif(sys.platform != "win32", reason="Windows Job Object test")
def test_windows_process_job_kills_assigned_child_on_close() -> None:
    proc = subprocess.Popen(
        [sys.executable, "-c", "import time; time.sleep(30)"],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    job = WindowsProcessJob()
    try:
        assert job.assign_pid(proc.pid) is True
        job.close()
        exit_code = proc.wait(timeout=5.0)
        assert exit_code is not None
    finally:
        job.close()
        if proc.poll() is None:
            proc.kill()
            proc.wait(timeout=5.0)
