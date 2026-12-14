from __future__ import annotations

import asyncio
import os
import re
import shlex
from pathlib import Path

from bro_cli.api.ws import EmitFn
from bro_cli.services.daemon import terminate_process_tree

DEFAULT_SHELL_TIMEOUT_SEC = 30.0
_CHAIN_RE = re.compile(r"[;&|\r\n]")
_CD_COMMANDS = {"cd", "set-location", "sl", "chdir"}


def build_shell_argv(command: str) -> list[str]:
    if os.name == "nt":
        # Preserve exact native exit codes instead of PowerShell flattening non-zero codes to 1.
        wrapped = (
            f"{command}\n"
            "if (-not $?) { "
            "if ($null -ne $LASTEXITCODE -and $LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; "
            "exit 1 }"
        )
        return ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", wrapped]
    shell_bin = "/bin/bash" if Path("/bin/bash").exists() else "/bin/sh"
    return [shell_bin, "-c", command]


def _parse_standalone_cd(command: str) -> tuple[bool, str | None]:
    stripped = command.strip()
    if not stripped or _CHAIN_RE.search(stripped):
        return False, None
    try:
        tokens = shlex.split(stripped, posix=(os.name != "nt"))
    except ValueError:
        return False, None
    if not tokens or tokens[0].lower() not in _CD_COMMANDS:
        return False, None
    if len(tokens) == 1:
        return True, None
    if len(tokens) == 2:
        return True, tokens[1].strip("\"'")
    return False, None


async def _pump_stream(
    stream: asyncio.StreamReader | None,
    stream_name: str,
    task_id: str,
    emit: EmitFn,
) -> None:
    if stream is None:
        return
    while True:
        chunk = await stream.read(4096)
        if not chunk:
            break
        text = chunk.decode("utf-8", errors="replace")
        if text:
            await emit(
                {
                    "type": "output_chunk",
                    "task_id": task_id,
                    "stream": stream_name,
                    "data": text,
                }
            )


class ShellRunner:
    def __init__(
        self,
        project_root: Path,
        timeout_sec: float = DEFAULT_SHELL_TIMEOUT_SEC,
    ) -> None:
        self.project_root = project_root.resolve()
        self.cwd = self.project_root
        self.timeout_sec = timeout_sec
        self._active_pid: int | None = None

    def kill_active(self) -> None:
        if self._active_pid is not None:
            terminate_process_tree(self._active_pid, timeout=1.0)
            self._active_pid = None

    async def _handle_cd(self, task_id: str, target: str | None, emit: EmitFn) -> None:
        if target is None:
            new_cwd = self.project_root
        else:
            candidate = Path(target)
            new_cwd = (candidate if candidate.is_absolute() else self.cwd / candidate).resolve()

        if not new_cwd.is_relative_to(self.project_root):
            await emit(
                {
                    "type": "error",
                    "task_id": task_id,
                    "message": "cwd escapes project root",
                }
            )
            return

        if not new_cwd.is_dir():
            await emit(
                {
                    "type": "error",
                    "task_id": task_id,
                    "message": f"directory not found: {target}",
                }
            )
            return

        self.cwd = new_cwd
        rel = new_cwd.relative_to(self.project_root).as_posix()
        display = "." if rel == "." else rel
        await emit(
            {
                "type": "output_chunk",
                "task_id": task_id,
                "stream": "stdout",
                "data": f"{display}\n",
            }
        )
        await emit({"type": "done", "task_id": task_id, "exit_code": 0})

    async def run(self, task_id: str, command: str, emit: EmitFn) -> None:
        is_cd, cd_target = _parse_standalone_cd(command)
        if is_cd:
            await self._handle_cd(task_id, cd_target, emit)
            return

        argv = build_shell_argv(command)
        proc = await asyncio.create_subprocess_exec(
            *argv,
            cwd=self.cwd,
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        self._active_pid = proc.pid
        stdout_task = asyncio.create_task(_pump_stream(proc.stdout, "stdout", task_id, emit))
        stderr_task = asyncio.create_task(_pump_stream(proc.stderr, "stderr", task_id, emit))

        try:
            await asyncio.wait_for(
                asyncio.gather(stdout_task, stderr_task, proc.wait()),
                timeout=self.timeout_sec,
            )
        except asyncio.TimeoutError:
            await asyncio.to_thread(terminate_process_tree, proc.pid, 1.5)
            stdout_task.cancel()
            stderr_task.cancel()
            await asyncio.gather(stdout_task, stderr_task, return_exceptions=True)
            await emit(
                {
                    "type": "error",
                    "task_id": task_id,
                    "message": f"command timed out after {self.timeout_sec:g}s",
                }
            )
            return
        except asyncio.CancelledError:
            terminate_process_tree(proc.pid, timeout=1.0)
            stdout_task.cancel()
            stderr_task.cancel()
            await asyncio.gather(stdout_task, stderr_task, return_exceptions=True)
            raise
        finally:
            self._active_pid = None

        exit_code = proc.returncode if proc.returncode is not None else 1
        await emit({"type": "done", "task_id": task_id, "exit_code": exit_code})
