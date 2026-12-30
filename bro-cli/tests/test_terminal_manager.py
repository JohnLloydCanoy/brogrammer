from __future__ import annotations

import asyncio
import json
import queue
import threading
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
    detect_terminal_providers_batch,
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


def test_pty_ws_guardrails_git_revert_and_plan_capture(tmp_path: Path) -> None:
    import subprocess

    from fastapi.testclient import TestClient

    from bro_cli.app import create_app
    from bro_cli.runners.guardrails import ConfirmationManager
    from bro_cli.services.git_revert import TurnChangeTracker
    from bro_cli.services.pairing import generate_api_key

    repo = tmp_path / "repo"
    repo.mkdir()
    subprocess.run(["git", "init"], cwd=repo, check=True, capture_output=True)
    subprocess.run(["git", "config", "user.email", "t@example.com"], cwd=repo, check=True, capture_output=True)
    subprocess.run(["git", "config", "user.name", "Test"], cwd=repo, check=True, capture_output=True)
    target = repo / "app.py"
    target.write_text("v1\n", encoding="utf-8")
    subprocess.run(["git", "add", "."], cwd=repo, check=True, capture_output=True)
    subprocess.run(["git", "commit", "-m", "init"], cwd=repo, check=True, capture_output=True)

    brain_dir = tmp_path / "brain"
    brain_dir.mkdir()
    created_backends: list[FakeBackend] = []
    detected: dict[int, str] = {}

    def factory(argv: list[str], cwd: Path, cols: int, rows: int) -> FakeBackend:
        b = FakeBackend(argv, cwd, cols, rows, pid=3000 + len(created_backends))
        created_backends.append(b)
        return b

    confirm_mgr = ConfirmationManager(timeout_sec=2.0)
    tracker = TurnChangeTracker(repo)
    manager = TerminalManager(
        repo,
        backend_factory=factory,
        provider_detector=lambda pid: detected.get(pid or -1, "shell"),  # type: ignore[return-value]
        shell_resolver=lambda: ["pwsh.exe"],
        provider_poll_sec=0.05,
        confirm_manager=confirm_mgr,
        change_tracker=tracker,
        agy_brain_dir=brain_dir,
    )

    async def _revert(msg: Any, emit: Any) -> None:
        await emit(tracker.revert(msg.task_id))

    key = generate_api_key()
    client = TestClient(
        create_app(
            repo,
            api_key=key,
            terminal_manager=manager,
            confirm_handler=confirm_mgr.resolve,
            revert_handler=_revert,
        )
    )

    def _recv_type(ws: Any, wanted: str, max_frames: int = 20) -> dict[str, Any]:
        for _ in range(max_frames):
            frame = ws.receive_json()
            _WS_SERVER_VALIDATOR.validate(frame)
            if frame["type"] == wanted:
                return frame
        raise AssertionError(f"Did not receive frame type {wanted!r} within {max_frames} frames")

    with client.websocket_connect("/ws", headers={"Authorization": f"Bearer {key}"}) as ws:
        ws.send_json({"type": "create_terminal", "title": "sh", "cols": 80, "rows": 24})
        list_frame = _recv_type(ws, "terminal_list")
        tab_id = list_frame["terminals"][0]["tab_id"]
        backend = created_backends[0]
        backend.push("> ")

        # 1. Chat View hard block & confirm-deny & confirm-approve.
        ws.send_json({"type": "terminal_chat_submit", "tab_id": tab_id, "text": "cat /etc/passwd"})
        err = _recv_type(ws, "error")
        assert "escapes project root" in err["message"]
        assert backend.written == []

        ws.send_json({"type": "terminal_chat_submit", "tab_id": tab_id, "text": "rm old.txt"})
        req = _recv_type(ws, "confirm_request")
        assert req["tab_id"] == tab_id
        ws.send_json({"type": "confirm_response", "action_id": req["action_id"], "approved": False})
        denied = _recv_type(ws, "error")
        assert "denied" in denied["message"]
        assert backend.written == []

        ws.send_json({"type": "terminal_chat_submit", "tab_id": tab_id, "text": "rm old.txt"})
        req2 = _recv_type(ws, "confirm_request")
        ws.send_json({"type": "confirm_response", "action_id": req2["action_id"], "approved": True})
        import time
        deadline = time.monotonic() + 1.0
        while not backend.written and time.monotonic() < deadline:
            time.sleep(0.02)
        assert backend.written == ["rm old.txt\r"]

        # 2. Term View keystroke + Enter guardrail sends Ctrl+C on block.
        ws.send_json({"type": "terminal_input", "tab_id": tab_id, "data": "cat /etc/passwd"})
        ws.send_json({"type": "terminal_input", "tab_id": tab_id, "data": "\r"})
        err2 = _recv_type(ws, "error")
        assert "escapes project root" in err2["message"]
        assert backend.written[-1] == "\x03"

        # 3. Direct PTY Git revert flow: edit file during turn -> edit_summary -> revert_changes.
        backend.push("\x1b[2J\x1b[H> ")
        ws.send_json({"type": "terminal_chat_submit", "tab_id": tab_id, "text": "echo update"})
        deadline = time.monotonic() + 1.0
        while "echo update\r" not in backend.written and time.monotonic() < deadline:
            time.sleep(0.02)
        target.write_text("v2\n", encoding="utf-8")
        backend.push("echo update\r\nupdated\r\n> ")
        summary = _recv_type(ws, "edit_summary", max_frames=30)
        assert summary["tab_id"] == tab_id
        assert summary["files"] == [{"path": "app.py", "status": "modified"}]

        ws.send_json({"type": "revert_changes", "task_id": summary["task_id"]})
        rev = _recv_type(ws, "revert_result")
        assert rev["reverted"] is True and rev["tab_id"] == tab_id
        assert target.read_text(encoding="utf-8") == "v1\n"

        # 4. Switch tab to agy: /plan captures artifact from brain dir AND skips shell guardrails.
        detected[backend.pid or -1] = "agy"
        _recv_type(ws, "terminal_provider_changed")
        ws.send_json({"type": "terminal_chat_submit", "tab_id": tab_id, "text": "/plan fix auth"})
        deadline = time.monotonic() + 1.0
        while "/plan fix auth\r" not in backend.written and time.monotonic() < deadline:
            time.sleep(0.02)
        assert "/plan fix auth\r" in backend.written
        conv_dir = brain_dir / "conv-123"
        conv_dir.mkdir()
        (conv_dir / "implementation_plan.md").write_text("# Auth Fix\n\n- Step 1\n", encoding="utf-8")
        backend.push(
            "\x1b[2J\x1b[H"
            "> /plan fix auth\r\n"
            "Created implementation plan.\r\n"
            "____________________________________\r\n"
            "? for shortcuts\r\n"
        )
        plan_frame = _recv_type(ws, "terminal_plan_document", max_frames=30)
        assert plan_frame["source"] == "artifact"
        assert "Auth Fix" in plan_frame["markdown"]
        assert len(manager.get_tab_plans(tab_id)) == 1


def test_terminal_manager_resize_tab_offloads_backend_and_handles_edges(tmp_path: Path) -> None:
    async def _run() -> None:
        frames, emit = _make_emitter()
        created: list[FakeBackend] = []
        resize_started = threading.Event()
        release_resize = threading.Event()

        class BlockingResizeBackend(FakeBackend):
            def resize(self, cols: int, rows: int) -> None:
                if cols == 100 and rows == 35:
                    resize_started.set()
                    release_resize.wait(timeout=5.0)
                super().resize(cols, rows)

        def _factory(argv: list[str], cwd: Path, cols: int, rows: int) -> BlockingResizeBackend:
            backend = BlockingResizeBackend(argv, cwd, cols, rows, pid=9000 + len(created))
            created.append(backend)
            return backend

        manager = TerminalManager(
            tmp_path,
            emit=emit,
            backend_factory=_factory,
            provider_detector=lambda _pid: "shell",
            shell_resolver=lambda: ["fake-shell"],
            provider_poll_sec=10.0,
        )

        with pytest.raises(KeyError, match="missing-tab"):
            await manager.resize_tab("missing-tab", 80, 24)

        tab = await manager.create_tab(title="resize-test", cols=80, rows=24)
        tab_id = tab["tab_id"]
        backend = created[0]

        # Updates dimensions and skips duplicate size.
        await manager.resize_tab(tab_id, 110, 32)
        await manager.resize_tab(tab_id, 110, 32)
        assert backend.resizes == [(110, 32)]
        assert manager.get_chat_state(tab_id)["tab_id"] == tab_id
        assert manager._tabs[tab_id].chat_middleware.screen.cols == 110
        assert manager._tabs[tab_id].chat_middleware.screen.rows == 32

        # Concurrent resize_tab calls while streaming output complete cleanly.
        for i in range(40):
            backend.push(f"chunk-{i}\r\n")
        await asyncio.gather(
            manager.resize_tab(tab_id, 60, 20),
            manager.resize_tab(tab_id, 90, 28),
            manager.resize_tab(tab_id, 70, 22),
        )
        await asyncio.sleep(0.1)
        assert manager._tabs[tab_id].cols == 70
        assert manager._tabs[tab_id].rows == 22

        # Closing a tab while backend.resize is in flight finishes cleanly without error.
        resize_task = asyncio.create_task(manager.resize_tab(tab_id, 100, 35))
        assert await asyncio.to_thread(resize_started.wait, 2.0)
        assert await manager.close_tab(tab_id) is True
        frames_after_close = len(frames)
        release_resize.set()
        await resize_task
        await asyncio.sleep(0.12)
        assert not manager.list_tabs()
        assert len(frames) == frames_after_close

        await manager.kill_all()

    asyncio.run(_run())


def test_detect_terminal_providers_batch_uses_single_scan_and_cache(monkeypatch) -> None:
    import psutil

    iter_calls = 0
    cmdline_calls: list[int] = []

    class _FakeProc:
        def __init__(self, pid: int, ppid: int, name: str, ct: float, cmd: list[str]) -> None:
            self.info = {"pid": pid, "ppid": ppid, "name": name, "create_time": ct}
            self._pid = pid
            self._cmd = cmd

        def cmdline(self) -> list[str]:
            cmdline_calls.append(self._pid)
            return self._cmd

    snapshot = [
        _FakeProc(100, 1, "pwsh.exe", 10.0, ["pwsh.exe"]),
        _FakeProc(101, 100, "claude.exe", 11.0, ["claude.exe"]),
        _FakeProc(200, 1, "pwsh.exe", 12.0, ["pwsh.exe"]),
        _FakeProc(
            201,
            200,
            "node.exe",
            13.0,
            ["node.exe", "/usr/local/lib/node_modules/@openai/codex/bin/codex.js"],
        ),
        _FakeProc(300, 1, "pwsh.exe", 14.0, ["pwsh.exe"]),
        _FakeProc(301, 300, "python.exe", 15.0, ["python.exe", "script.py"]),
    ]

    def _fake_iter(_attrs: list[str]) -> list[_FakeProc]:
        nonlocal iter_calls
        iter_calls += 1
        return list(snapshot)

    monkeypatch.setattr(psutil, "process_iter", _fake_iter)
    cache: dict[tuple[int, float], Any] = {}

    first = detect_terminal_providers_batch([100, 200, 300], cache=cache)
    assert first == {100: "claude", 200: "codex", 300: "shell"}
    assert iter_calls == 1
    # Native claude.exe is classified by name alone; only wrapper binaries call cmdline().
    assert 101 not in cmdline_calls
    assert set(cmdline_calls) == {201, 301}

    # Second pass reuses cached wrapper results with zero extra cmdline() calls.
    cmdline_calls.clear()
    second = detect_terminal_providers_batch([100, 200, 300], cache=cache)
    assert second == {100: "claude", 200: "codex", 300: "shell"}
    assert iter_calls == 2
    assert cmdline_calls == []

    # Prunes exited PIDs from cache.
    snapshot.pop()  # remove pid 301
    detect_terminal_providers_batch([100, 200, 300], cache=cache)
    assert (301, 15.0) not in cache


def test_terminal_manager_coalesces_output_and_pauses_when_disconnected(tmp_path: Path) -> None:
    async def _run() -> None:
        frames, emit = _make_emitter()
        created: list[FakeBackend] = []
        detect_calls = 0

        def _factory(argv: list[str], cwd: Path, cols: int, rows: int) -> FakeBackend:
            b = FakeBackend(argv, cwd, cols, rows, pid=7000 + len(created))
            created.append(b)
            return b

        def _detector(_pid: int | None) -> Any:
            nonlocal detect_calls
            detect_calls += 1
            return "shell"

        manager = TerminalManager(
            tmp_path,
            emit=emit,
            backend_factory=_factory,
            provider_detector=_detector,
            shell_resolver=lambda: ["fake-shell"],
            provider_poll_sec=0.05,
            output_coalesce_sec=0.05,
        )

        tab = await manager.create_tab(title="coal", cols=80, rows=24)
        tab_id = tab["tab_id"]
        backend = created[0]

        # Rapid small chunks coalesce into fewer frames with intact order.
        for i in range(10):
            backend.push(f"c{i};")
        await asyncio.sleep(0.14)
        out_frames = [f for f in frames if f["type"] == "terminal_output" and f["tab_id"] == tab_id]
        assert 1 <= len(out_frames) < 10
        assert "".join(f["data"] for f in out_frames) == "".join(f"c{i};" for i in range(10))

        # Disconnect pauses raw emits and provider polling while keeping replay buffer intact.
        frames.clear()
        manager.set_client_connected(False)
        await asyncio.sleep(0.06)
        calls_while_disconnected = detect_calls
        backend.push("offline-chunk;")
        await asyncio.sleep(0.18)
        assert detect_calls == calls_while_disconnected
        assert not [f for f in frames if f["type"] == "terminal_output"]
        assert "offline-chunk;" in manager.get_replay_data(tab_id)

        # Reconnect wakes shared monitor immediately.
        manager.set_client_connected(True)
        await asyncio.sleep(0.08)
        assert detect_calls > calls_while_disconnected

        # Trailing buffered output flushes before terminal_exited.
        frames.clear()
        backend.push("bye!")
        backend.finish(exit_code=0)
        await asyncio.sleep(0.15)
        types = [f["type"] for f in frames if f.get("tab_id") == tab_id]
        assert "terminal_output" in types and "terminal_exited" in types
        assert types.index("terminal_output") < types.index("terminal_exited")
        assert any("bye!" in f.get("data", "") for f in frames if f["type"] == "terminal_output")

        await manager.kill_all()

    asyncio.run(_run())


def test_terminal_manager_clear_from_chat_and_raw_terminal_syncs_state(tmp_path: Path) -> None:
    async def _run() -> None:
        created: list[FakeBackend] = []
        frames: list[dict[str, Any]] = []
        seq = 0

        async def emit(frame: dict[str, Any]) -> dict[str, Any]:
            nonlocal seq
            seq += 1
            stamped = {**frame, "seq": seq}
            _WS_SERVER_VALIDATOR.validate(stamped)
            frames.append(stamped)
            return stamped

        def factory(argv: list[str], cwd: Path, cols: int, rows: int) -> FakeBackend:
            b = FakeBackend(argv, cwd, cols, rows, pid=3000 + len(created))
            created.append(b)
            return b

        manager = TerminalManager(
            tmp_path,
            emit=emit,
            backend_factory=factory,
            provider_detector=lambda _pid: "agy",
            shell_resolver=lambda: ["fake-shell"],
            provider_poll_sec=0.05,
        )

        tab = await manager.create_tab(title="agy-clr", cols=80, rows=24)
        tab_id = tab["tab_id"]
        backend = created[0]
        await asyncio.sleep(0.1)  # let monitor detect provider="agy"
        manager.get_chat_state(tab_id)

        # Path 1: Chat submit /clear clears middleware, buffer, plans, and emits empty turns.
        await manager.submit_chat_prompt_guarded(tab_id, "hello")
        backend.push("hello\r\nHi there!\r\n> ")
        await asyncio.sleep(0.25)
        internal_tab = manager._tabs[tab_id]
        internal_tab.plans.append({"turn_id": "turn-1", "markdown": "# plan"})
        assert len(manager.get_chat_state(tab_id)["turns"]) == 1

        frames.clear()
        await manager.submit_chat_prompt_guarded(tab_id, "/clear")
        await asyncio.sleep(0.25)
        assert manager.get_replay_data(tab_id) == ""
        assert internal_tab.plans == []
        clear_states = [f for f in frames if f["type"] == "terminal_chat_state"]
        assert clear_states and clear_states[-1]["turns"] == []

        # Path 2: Raw Terminal keystrokes typing "/clear" + "\r" clear Chat state.
        await manager.submit_chat_prompt_guarded(tab_id, "second")
        backend.push("second\r\nSecond reply\r\n> ")
        await asyncio.sleep(0.25)
        assert len(manager.get_chat_state(tab_id)["turns"]) == 1

        frames.clear()
        await manager.send_input_guarded(tab_id, "/cl")
        await manager.send_input_guarded(tab_id, "ear")
        await manager.send_input_guarded(tab_id, "\r")
        await asyncio.sleep(0.25)
        assert manager.get_replay_data(tab_id) == ""
        clear_states = [f for f in frames if f["type"] == "terminal_chat_state"]
        assert clear_states and clear_states[-1]["turns"] == []

        # Path 3: Autocomplete Enter when visible screen prompt holds "> /clear".
        await manager.submit_chat_prompt_guarded(tab_id, "third")
        backend.push("third\r\nThird reply\r\n> /clear\r\nctrl+c to exit")
        await asyncio.sleep(0.25)
        assert len(manager.get_chat_state(tab_id)["turns"]) == 1

        frames.clear()
        await manager.send_input_guarded(tab_id, "\r")
        await asyncio.sleep(0.25)
        assert manager.get_replay_data(tab_id) == ""
        clear_states = [f for f in frames if f["type"] == "terminal_chat_state"]
        assert clear_states and clear_states[-1]["turns"] == []

        await manager.kill_all()

    asyncio.run(_run())


