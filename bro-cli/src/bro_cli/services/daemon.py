from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path

import psutil

from bro_cli.services.state import STATE_DIR_NAME, read_runtime_info, remove_runtime_info

PID_FILE_NAME = "daemon.pid"
LOG_FILE_NAME = "daemon.log"
CREATE_TIME_TOLERANCE_SEC = 2.0


def pid_file_path(project_root: Path) -> Path:
    return project_root / STATE_DIR_NAME / PID_FILE_NAME


def log_file_path(project_root: Path) -> Path:
    return project_root / STATE_DIR_NAME / LOG_FILE_NAME


def read_pid(project_root: Path) -> int | None:
    path = pid_file_path(project_root)
    if not path.exists():
        return None
    raw = path.read_text(encoding="utf-8").strip()
    if not raw:
        return None
    return int(raw)


def write_pid(project_root: Path, pid: int) -> Path:
    path = pid_file_path(project_root)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(f"{pid}\n", encoding="utf-8")
    return path


def remove_pid(project_root: Path) -> None:
    pid_file_path(project_root).unlink(missing_ok=True)


def is_running(pid: int) -> bool:
    if pid <= 0 or not psutil.pid_exists(pid):
        return False
    try:
        return psutil.Process(pid).status() != psutil.STATUS_ZOMBIE
    except (psutil.NoSuchProcess, psutil.AccessDenied):
        return False


def is_brogrammer_process(
    pid: int,
    *,
    expected_create_time: float | None = None,
    create_time_tolerance_sec: float = CREATE_TIME_TOLERANCE_SEC,
) -> bool:
    """Return True iff pid is a live Brogrammer daemon matching expected_create_time."""
    if pid <= 0 or not psutil.pid_exists(pid):
        return False
    try:
        proc = psutil.Process(pid)
        if proc.status() == psutil.STATUS_ZOMBIE:
            return False
        if expected_create_time is not None:
            if abs(proc.create_time() - expected_create_time) > create_time_tolerance_sec:
                return False
        cmdline = " ".join(proc.cmdline()).lower()
        name = proc.name().lower()
    except (psutil.NoSuchProcess, psutil.AccessDenied):
        return False
    return "bro_cli" in cmdline or "brogrammer" in cmdline or "brogrammer" in name


def _expected_create_time_for_pid(project_root: Path, pid: int) -> float | None:
    try:
        info = read_runtime_info(project_root)
    except (OSError, json.JSONDecodeError):
        return None
    if not isinstance(info, dict) or info.get("pid") != pid:
        return None
    ct = info.get("create_time")
    return float(ct) if isinstance(ct, (int, float)) else None


def is_daemon_running(project_root: Path) -> int | None:
    """Return the verified Brogrammer daemon PID for project_root, or None if stale/stopped."""
    pid = read_pid(project_root)
    if pid is None:
        return None
    expected_ct = _expected_create_time_for_pid(project_root, pid)
    if is_brogrammer_process(pid, expected_create_time=expected_ct):
        return pid
    return None


def spawn_background(
    cmd: list[str],
    cwd: Path,
    env: dict[str, str] | None = None,
) -> subprocess.Popen[bytes]:
    log_path = log_file_path(cwd)
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with log_path.open("ab") as log_handle:
        if sys.platform == "win32":
            return subprocess.Popen(
                cmd,
                cwd=cwd,
                stdin=subprocess.DEVNULL,
                stdout=log_handle,
                stderr=subprocess.STDOUT,
                env=env,
                creationflags=(
                    subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.DETACHED_PROCESS
                ),
            )
        return subprocess.Popen(
            cmd,
            cwd=cwd,
            stdin=subprocess.DEVNULL,
            stdout=log_handle,
            stderr=subprocess.STDOUT,
            env=env,
            start_new_session=True,
        )


def wait_for_daemon_pid(
    project_root: Path, proc: subprocess.Popen[bytes], timeout: float = 5.0
) -> int:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        pid = read_pid(project_root)
        if pid is not None and is_running(pid):
            return pid
        if proc.poll() is not None:
            raise RuntimeError(
                f"Background daemon exited early (code {proc.returncode}). "
                f"Check {log_file_path(project_root)}."
            )
        time.sleep(0.05)
    raise TimeoutError(
        f"Timed out waiting for background daemon PID file ({pid_file_path(project_root)})."
    )


def terminate_process_tree(pid: int, timeout: float = 5.0) -> None:
    try:
        root = psutil.Process(pid)
        targets = root.children(recursive=True) + [root]
    except psutil.NoSuchProcess:
        return
    for proc in targets:
        try:
            proc.terminate()
        except psutil.NoSuchProcess:
            continue
    _, alive = psutil.wait_procs(targets, timeout=timeout)
    for proc in alive:
        try:
            proc.kill()
        except psutil.NoSuchProcess:
            continue
    if alive:
        psutil.wait_procs(alive, timeout=2.0)


def stop_daemon(project_root: Path, timeout: float = 5.0) -> tuple[bool, str]:
    pid = read_pid(project_root)
    if pid is None:
        return False, "No running Brogrammer daemon found."
    if not is_running(pid):
        remove_pid(project_root)
        remove_runtime_info(project_root)
        return False, f"Removed stale PID file (process {pid} is not running)."
    expected_ct = _expected_create_time_for_pid(project_root, pid)
    if not is_brogrammer_process(pid, expected_create_time=expected_ct):
        remove_pid(project_root)
        remove_runtime_info(project_root)
        return (
            False,
            f"Removed stale PID file (process {pid} is not a Brogrammer daemon; PID was reused).",
        )
    terminate_process_tree(pid, timeout=timeout)
    remove_pid(project_root)
    remove_runtime_info(project_root)
    return True, f"Stopped Brogrammer daemon (PID {pid})."
