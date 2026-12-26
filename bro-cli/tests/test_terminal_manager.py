from __future__ import annotations

import asyncio
import json
import queue
from pathlib import Path
from typing import Any

import pytest
from jsonschema import Draft202012Validator

from bro_cli.runners.terminal_manager import (
    MAX_TABS,
    TAB_BUFFER_BYTES,
    TerminalBuffer,
    TerminalManager,
    _with_compact_prompt_args,
    classify_provider_from_process,
    resolve_default_shell,
)

WS_SERVER_SCHEMA_PATH = (
    Path(__file__).resolve().parents[2] / "shared" / "schemas" / "ws-server.schema.json"
)
_WS_SERVER_VALIDATOR = Draft202012Validator(
    json.loads(WS_SERVER_SCHEMA_PATH.read_text(encoding="utf-8"))
)


class FakeBackend:
    def __init__(self, argv: list[str], cwd: Path, cols: int, rows: int, pid: int) -> None:
        self.argv = argv
        self.cwd = cwd
        self.cols = cols
        self.rows = rows
        self._pid = pid
        self._alive = True
        self._exit_status: int | None = None
        self._chunks: queue.Queue[str | None] = queue.Queue()
        self.written: list[str] = []
        self.closed = False
        self.resizes: list[tuple[int, int]] = []

    @property
    def pid(self) -> int | None:
        return self._pid

    def push(self, text: str) -> None:
        self._chunks.put(text)

    def finish(self, exit_code: int = 0) -> None:
        self._alive = False
        self._exit_status = exit_code
        self._chunks.put(None)

    def is_alive(self) -> bool:
        return self._alive

    def read(self, size: int = 4096) -> str:
        try:
            item = self._chunks.get(timeout=0.05)
        except queue.Empty:
            return ""
        return "" if item is None else item

    def write(self, data: str) -> None:
        self.written.append(data)

    def resize(self, cols: int, rows: int) -> None:
        self.cols = cols
        self.rows = rows
        self.resizes.append((cols, rows))

    def exit_status(self) -> int | None:
        return self._exit_status

    def close(self) -> None:
        self._alive = False
        if self._exit_status is None:
            self._exit_status = 0
        self.closed = True
        self._chunks.put(None)


def _make_emitter() -> tuple[list[dict[str, Any]], Any]:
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


def test_resolve_default_shell_keeps_user_profile() -> None:
    argv = resolve_default_shell()
    assert len(argv) == 1
    assert argv[0]
    assert "-NoProfile" not in argv


def test_with_compact_prompt_args_handles_powershell_and_other_shells() -> None:
    ps_argv = _with_compact_prompt_args(["powershell.exe"], Path(r"C:\dev\O'Brien\proj"))
    assert ps_argv[:3] == ["powershell.exe", "-NoExit", "-Command"]
    assert "-NoProfile" not in ps_argv
    assert "C:\\dev\\O''Brien\\proj" in ps_argv[3]
    assert "global:prompt" in ps_argv[3]

    # Non-PowerShell shells and pre-parameterized commands pass through unchanged.
    assert _with_compact_prompt_args(["/bin/bash"], Path("/tmp/proj")) == ["/bin/bash"]
    assert _with_compact_prompt_args(["pwsh.exe", "-File", "a.ps1"], Path("/tmp/proj")) == [
        "pwsh.exe",
        "-File",
        "a.ps1",
    ]


def test_classify_provider_handles_native_and_npm_wrappers() -> None:
    assert classify_provider_from_process("claude.exe", ["claude.exe"]) == "claude"
    assert (
        classify_provider_from_process(
            "node.exe",
            [
                "node.exe",
                r"C:\Users\dev\AppData\Roaming\npm\node_modules\@anthropic-ai\claude-code\cli.js",
            ],
        )
        == "claude"
    )
    assert classify_provider_from_process("codex.cmd", ["codex.cmd"]) == "codex"
    assert (
        classify_provider_from_process(
            "node",
            ["/usr/local/bin/node", "/usr/local/lib/node_modules/@openai/codex/bin/codex.js"],
        )
        == "codex"
    )
    assert classify_provider_from_process("agy.exe", ["agy.exe", "--help"]) == "agy"
    assert (
        classify_provider_from_process(
            "python.exe",
            ["python.exe", "/opt/antigravity-cli/main.py"],
        )
        == "agy"
    )
    assert classify_provider_from_process("pwsh.exe", ["pwsh.exe"]) is None


def test_terminal_buffer_caps_at_256kb_on_utf8_boundary() -> None:
    buf = TerminalBuffer(max_bytes=10)
    buf.append("abcdef")
    buf.append("éééé")  # 8 bytes; total 14 -> trims cleanly without invalid UTF-8
    decoded = buf.get_text()
    assert len(decoded.encode("utf-8")) <= 10
    assert "é" in decoded

    big = TerminalBuffer()
    assert big.max_bytes == TAB_BUFFER_BYTES
    big.append("A" * 100_000)
    big.append("B" * 200_000)
    text = big.get_text()
    assert len(text.encode("utf-8")) == TAB_BUFFER_BYTES
    assert text.startswith("A")
    assert text.endswith("B")


def test_terminal_manager_lifecycle_cap_exit_retention_and_restart(tmp_path: Path) -> None:
    async def run() -> None:
        created_backends: list[FakeBackend] = []
        detected_by_pid: dict[int, str] = {}
        frames, emit = _make_emitter()

        def factory(argv: list[str], cwd: Path, cols: int, rows: int) -> FakeBackend:
            b = FakeBackend(argv, cwd, cols, rows, pid=1000 + len(created_backends))
            created_backends.append(b)
            return b

        manager = TerminalManager(
            tmp_path,
            emit=emit,
            backend_factory=factory,
            provider_detector=lambda pid: detected_by_pid.get(pid or -1, "shell"),  # type: ignore[return-value]
            shell_resolver=lambda: ["pwsh.exe"],
            provider_poll_sec=0.05,
        )

        # Create up to MAX_TABS (6); 7th must fail.
        tabs = []
        for idx in range(MAX_TABS):
            tab = await manager.create_tab(title=f"t{idx}", cols=90, rows=30)
            tabs.append(tab)
            _WS_SERVER_VALIDATOR.validate(
                {"type": "terminal_list", "seq": 1, "terminals": manager.list_tabs()}
            )
        with pytest.raises(RuntimeError, match="maximum of 6"):
            await manager.create_tab()

        first_id = tabs[0]["tab_id"]
        first_backend = created_backends[0]

        # Input and resize forward to backend; duplicate size is skipped.
        manager.send_input(first_id, "echo hi\r")
        manager.resize(first_id, 120, 40)
        manager.resize(first_id, 120, 40)
        assert first_backend.written == ["echo hi\r"]
        assert first_backend.resizes == [(120, 40)]

        # Output is buffered and emitted.
        first_backend.push("hello world\r\n")
        await asyncio.sleep(0.1)
        assert "hello world" in manager.get_replay_data(first_id)
        assert any(
            f["type"] == "terminal_output" and f["tab_id"] == first_id and "hello world" in f["data"]
            for f in frames
        )

        # Provider change emits terminal_provider_changed.
        detected_by_pid[first_backend.pid or -1] = "claude"
        await asyncio.sleep(0.12)
        assert any(
            f["type"] == "terminal_provider_changed"
            and f["tab_id"] == first_id
            and f["provider"] == "claude"
            for f in frames
        )

        # Process exit keeps tab open with status="exited" and exit_code.
        first_backend.finish(exit_code=42)
        await asyncio.sleep(0.12)
        exited_info = next(t for t in manager.list_tabs() if t["tab_id"] == first_id)
        assert exited_info["status"] == "exited"
        assert exited_info["exit_code"] == 42
        assert exited_info["provider"] == "shell"
        assert any(
            f["type"] == "terminal_exited" and f["tab_id"] == first_id and f["exit_code"] == 42
            for f in frames
        )
        with pytest.raises(RuntimeError, match="exited"):
            manager.send_input(first_id, "ls\r")

        # Restart reuses tab slot, clears buffer, resets provider/status/exit_code.
        restarted = await manager.restart_tab(first_id)
        assert restarted["tab_id"] == first_id
        assert restarted["status"] == "running"
        assert restarted["exit_code"] is None
        assert restarted["provider"] == "shell"
        assert manager.get_replay_data(first_id) == ""
        assert first_backend.closed

        # Close removes tab and closes backend.
        assert await manager.close_tab(first_id) is True
        assert await manager.close_tab(first_id) is False
        assert len(manager.list_tabs()) == MAX_TABS - 1

        # kill_all closes everything.
        await manager.kill_all()
        assert manager.list_tabs() == []
        assert all(b.closed for b in created_backends)

    asyncio.run(run())


def test_terminal_manager_chat_dirty_emits_trailing_burst_and_syncs_get_chat_state(
    tmp_path: Path,
) -> None:
    async def run() -> None:
        created_backends: list[FakeBackend] = []
        frames: list[dict[str, Any]] = []
        emit_started = asyncio.Event()
        release_emit = asyncio.Event()
        seq = 0

        async def emit(frame: dict[str, Any]) -> dict[str, Any]:
            nonlocal seq
            seq += 1
            stamped = {**frame, "seq": seq}
            _WS_SERVER_VALIDATOR.validate(stamped)
            frames.append(stamped)
            if stamped["type"] in ("terminal_chat_state", "terminal_chat_patch") and not emit_started.is_set():
                emit_started.set()
                await release_emit.wait()
            return stamped

        def factory(argv: list[str], cwd: Path, cols: int, rows: int) -> FakeBackend:
            b = FakeBackend(argv, cwd, cols, rows, pid=2000 + len(created_backends))
            created_backends.append(b)
            return b

        manager = TerminalManager(
            tmp_path,
            emit=emit,
            backend_factory=factory,
            provider_detector=lambda _pid: "shell",
            shell_resolver=lambda: ["pwsh.exe"],
            provider_poll_sec=10.0,
        )

        tab = await manager.create_tab(title="burst", cols=80, rows=24)
        tab_id = tab["tab_id"]
        backend = created_backends[0]

        # Seed initial baseline via get_chat_state (full snapshot).
        initial = manager.get_chat_state(tab_id)
        assert initial["type"] == "terminal_chat_state"
        _WS_SERVER_VALIDATOR.validate({**initial, "seq": 1})

        # Trigger first output and wait until emit is paused mid-flight.
        manager.submit_chat_prompt(tab_id, "echo one")
        backend.push("echo one\r\none\r\n> ")
        await asyncio.wait_for(emit_started.wait(), timeout=1.0)

        # Output arriving while the first emit is suspended must trigger a follow-up patch.
        manager.submit_chat_prompt(tab_id, "echo two")
        backend.push("echo two\r\ntwo\r\n> ")
        await asyncio.sleep(0.02)
        release_emit.set()
        await asyncio.sleep(0.35)

        chat_frames = [
            f for f in frames if f["type"] in ("terminal_chat_state", "terminal_chat_patch")
        ]
        assert len(chat_frames) >= 2
        assert any("two" in json.dumps(f) for f in chat_frames)

        await manager.kill_all()

    asyncio.run(run())

