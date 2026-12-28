from __future__ import annotations

import logging
import os
import sys
import threading

import psutil

logger = logging.getLogger(__name__)

if sys.platform == "win32":
    import ctypes
    from ctypes import wintypes

    _JOB_OBJECT_EXTENDED_LIMIT_INFORMATION = 9
    _JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000
    _PROCESS_SET_QUOTA = 0x0100
    _PROCESS_TERMINATE = 0x0001

    class _IoCounters(ctypes.Structure):
        _fields_ = [
            ("ReadOperationCount", ctypes.c_uint64),
            ("WriteOperationCount", ctypes.c_uint64),
            ("OtherOperationCount", ctypes.c_uint64),
            ("ReadTransferCount", ctypes.c_uint64),
            ("WriteTransferCount", ctypes.c_uint64),
            ("OtherTransferCount", ctypes.c_uint64),
        ]

    class _JobObjectBasicLimitInformation(ctypes.Structure):
        _fields_ = [
            ("PerProcessUserTimeLimit", ctypes.c_int64),
            ("PerJobUserTimeLimit", ctypes.c_int64),
            ("LimitFlags", wintypes.DWORD),
            ("MinimumWorkingSetSize", ctypes.c_size_t),
            ("MaximumWorkingSetSize", ctypes.c_size_t),
            ("ActiveProcessLimit", wintypes.DWORD),
            ("Affinity", ctypes.c_size_t),
            ("PriorityClass", wintypes.DWORD),
            ("SchedulingClass", wintypes.DWORD),
        ]

    class _JobObjectExtendedLimitInformation(ctypes.Structure):
        _fields_ = [
            ("BasicLimitInformation", _JobObjectBasicLimitInformation),
            ("IoInfo", _IoCounters),
            ("ProcessMemoryLimit", ctypes.c_size_t),
            ("JobMemoryLimit", ctypes.c_size_t),
            ("PeakProcessMemoryUsed", ctypes.c_size_t),
            ("PeakJobMemoryUsed", ctypes.c_size_t),
        ]

    _kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    _kernel32.CreateJobObjectW.argtypes = [wintypes.LPVOID, wintypes.LPCWSTR]
    _kernel32.CreateJobObjectW.restype = wintypes.HANDLE
    _kernel32.SetInformationJobObject.argtypes = [
        wintypes.HANDLE,
        ctypes.c_int,
        wintypes.LPVOID,
        wintypes.DWORD,
    ]
    _kernel32.SetInformationJobObject.restype = wintypes.BOOL
    _kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    _kernel32.OpenProcess.restype = wintypes.HANDLE
    _kernel32.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    _kernel32.AssignProcessToJobObject.restype = wintypes.BOOL
    _kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    _kernel32.CloseHandle.restype = wintypes.BOOL

    def _win32_create_job_handle() -> int | None:
        handle = _kernel32.CreateJobObjectW(None, None)
        if not handle:
            logger.debug("CreateJobObjectW failed (winerr=%d)", ctypes.get_last_error())
            return None
        info = _JobObjectExtendedLimitInformation()
        info.BasicLimitInformation.LimitFlags = _JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        ok = _kernel32.SetInformationJobObject(
            handle,
            _JOB_OBJECT_EXTENDED_LIMIT_INFORMATION,
            ctypes.byref(info),
            ctypes.sizeof(info),
        )
        if not ok:
            logger.debug("SetInformationJobObject failed (winerr=%d)", ctypes.get_last_error())
            _kernel32.CloseHandle(handle)
            return None
        return int(handle)

    def _win32_assign_pid(job_handle: int, pid: int) -> bool:
        proc_handle = _kernel32.OpenProcess(_PROCESS_SET_QUOTA | _PROCESS_TERMINATE, False, pid)
        if not proc_handle:
            logger.debug("OpenProcess failed for pid=%d (winerr=%d)", pid, ctypes.get_last_error())
            return False
        try:
            ok = _kernel32.AssignProcessToJobObject(job_handle, proc_handle)
            if not ok:
                logger.debug(
                    "AssignProcessToJobObject failed for pid=%d (winerr=%d)",
                    pid,
                    ctypes.get_last_error(),
                )
                return False
            return True
        finally:
            _kernel32.CloseHandle(proc_handle)

    def _win32_close_handle(handle: int) -> None:
        _kernel32.CloseHandle(handle)
else:
    def _win32_create_job_handle() -> int | None:
        return None

    def _win32_assign_pid(_job_handle: int, _pid: int) -> bool:
        return False

    def _win32_close_handle(_handle: int) -> None:
        return None


class WindowsProcessJob:
    """Windows Job Object configured with KILL_ON_JOB_CLOSE to prevent orphan PTY trees."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._handle: int | None = None
        self._unavailable = sys.platform != "win32"

    def _ensure_handle_locked(self) -> int | None:
        if self._unavailable:
            return None
        if self._handle is not None:
            return self._handle
        handle = _win32_create_job_handle()
        if handle is None:
            self._unavailable = True
            return None
        self._handle = handle
        return handle

    def assign_pid(self, pid: int) -> bool:
        """Assign a spawned process PID to the job object; returns False if unavailable/failed."""
        if sys.platform != "win32" or pid <= 0:
            return False
        with self._lock:
            job_handle = self._ensure_handle_locked()
            if job_handle is None:
                return False
            return _win32_assign_pid(job_handle, pid)

    def close(self) -> None:
        """Close the job handle, terminating all assigned child processes on Windows."""
        with self._lock:
            handle = self._handle
            self._handle = None
        if handle is not None:
            _win32_close_handle(handle)


_DEFAULT_JOB_LOCK = threading.Lock()
_DEFAULT_JOB: WindowsProcessJob | None = None


def get_default_process_job() -> WindowsProcessJob:
    """Return the daemon-wide WindowsProcessJob singleton."""
    global _DEFAULT_JOB
    with _DEFAULT_JOB_LOCK:
        if _DEFAULT_JOB is None:
            _DEFAULT_JOB = WindowsProcessJob()
        return _DEFAULT_JOB


def apply_low_priority() -> bool:
    """Lower the host daemon's OS scheduling priority so foreground tasks stay responsive."""
    if sys.platform == "win32":
        try:
            psutil.Process().nice(psutil.BELOW_NORMAL_PRIORITY_CLASS)
            return True
        except (psutil.Error, OSError) as exc:
            logger.debug("Could not lower process priority on Windows: %s", exc)
            return False
    try:
        os.nice(5)
        return True
    except OSError as exc:
        logger.debug("Could not lower process priority via os.nice: %s", exc)
        return False
