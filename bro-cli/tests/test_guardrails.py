from __future__ import annotations

import json
import os
import time
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from bro_cli.runners.guardrails import inspect_shell_command, validate_path_in_project
from bro_cli.services.pairing import generate_api_key
from bro_cli.app import create_app

REPO_ROOT = Path(__file__).resolve().parents[2]
WS_SERVER_VALIDATOR = Draft202012Validator(
    json.loads((REPO_ROOT / "shared" / "schemas" / "ws-server.schema.json").read_text(encoding="utf-8"))
)


def test_validate_path_in_project_and_latency(tmp_path: Path) -> None:
    inside = tmp_path / "src" / "app.py"
    outside = tmp_path.parent / "secret.txt"

    start = time.perf_counter()
    assert validate_path_in_project(inside, tmp_path) is True
    assert validate_path_in_project(outside, tmp_path) is False
    elapsed_ms = (time.perf_counter() - start) * 1000.0
    assert elapsed_ms < 10.0


def test_inspect_shell_command_classifies_allow_confirm_block(tmp_path: Path) -> None:
    sub = tmp_path / "sub"
    sub.mkdir()

    # Safe commands
    for safe_cmd in ("git status", "pytest tests/test_cli.py", "Write-Output 'ok'"):
        assert inspect_shell_command(safe_cmd, tmp_path, tmp_path).action == "allow"
    assert inspect_shell_command("cd ..", tmp_path, sub).action == "allow"

    # Destructive / unsafe commands -> confirm
    confirm_cases = [
        "rm -rf build",
        "del temp.txt",
        "rmdir old",
        "Remove-Item temp.txt",
        "chmod 777 script.sh",
        "sudo apt update",
        "git push --force origin main",
        "git push -f",
        "git reset --hard HEAD~1",
        "echo hi > out.txt",
        "git status; ls",
        "git status && ls",
        "cat ../secret.txt",
    ]
    for risky in confirm_cases:
        decision = inspect_shell_command(risky, tmp_path, tmp_path)
        assert decision.action == "confirm", f"Expected confirm for {risky!r}, got {decision}"
        assert decision.reason

    # Blocked commands
    assert inspect_shell_command("cd ..", tmp_path, tmp_path).action == "block"
    assert inspect_shell_command("type C:/Windows/win.ini", tmp_path, tmp_path).action == "block"
    assert inspect_shell_command("cat /etc/passwd", tmp_path, tmp_path).action == "block"
    assert inspect_shell_command("echo hi\x00bad", tmp_path, tmp_path).action == "block"


def test_ws_confirm_approve_deny_timeout_and_block(tmp_path: Path) -> None:
    delete_cmd = "Remove-Item victim.txt" if os.name == "nt" else "rm victim.txt"
    victim = tmp_path / "victim.txt"
    victim.write_text("keep me\n", encoding="utf-8")

    key = generate_api_key()
    client = TestClient(create_app(tmp_path, api_key=key, confirm_timeout_sec=0.4))

    with client.websocket_connect("/ws", headers={"Authorization": f"Bearer {key}"}) as ws:
        # 1. Hard-blocked out-of-project path -> immediate error without confirm_request.
        ws.send_json(
            {
                "type": "command",
                "task_id": "g-block",
                "mode": "shell",
                "agent_mode": "safe",
                "text": "cat /etc/passwd",
            }
        )
        assert ws.receive_json()["type"] == "ack"
        err = ws.receive_json()
        WS_SERVER_VALIDATOR.validate(err)
        assert err["type"] == "error"
        assert "escapes project root" in err["message"]

        # 2. Flagged destructive command -> denied by user -> file untouched.
        ws.send_json(
            {
                "type": "command",
                "task_id": "g-deny",
                "mode": "shell",
                "agent_mode": "safe",
                "text": delete_cmd,
            }
        )
        assert ws.receive_json()["type"] == "ack"
        req = ws.receive_json()
        WS_SERVER_VALIDATOR.validate(req)
        assert req["type"] == "confirm_request"
        assert req["task_id"] == "g-deny"

        ws.send_json(
            {"type": "confirm_response", "action_id": req["action_id"], "approved": False}
        )
        deny_err = ws.receive_json()
        WS_SERVER_VALIDATOR.validate(deny_err)
        assert deny_err["type"] == "error"
        assert "denied" in deny_err["message"]
        assert victim.exists()

        # 3. Flagged destructive command -> no response -> auto-expires after timeout.
        ws.send_json(
            {
                "type": "command",
                "task_id": "g-timeout",
                "mode": "shell",
                "agent_mode": "safe",
                "text": delete_cmd,
            }
        )
        assert ws.receive_json()["type"] == "ack"
        req_to = ws.receive_json()
        WS_SERVER_VALIDATOR.validate(req_to)
        assert req_to["type"] == "confirm_request"

        timeout_err = ws.receive_json()
        WS_SERVER_VALIDATOR.validate(timeout_err)
        assert timeout_err["type"] == "error"
        assert "timed out" in timeout_err["message"]
        assert victim.exists()

        # 4. Flagged destructive command -> approved -> executes and removes victim.txt.
        ws.send_json(
            {
                "type": "command",
                "task_id": "g-approve",
                "mode": "shell",
                "agent_mode": "safe",
                "text": delete_cmd,
            }
        )
        assert ws.receive_json()["type"] == "ack"
        req_ok = ws.receive_json()
        WS_SERVER_VALIDATOR.validate(req_ok)
        assert req_ok["type"] == "confirm_request"

        ws.send_json(
            {"type": "confirm_response", "action_id": req_ok["action_id"], "approved": True}
        )
        terminal: dict[str, Any] = {}
        while True:
            frame = ws.receive_json()
            WS_SERVER_VALIDATOR.validate(frame)
            if frame["type"] in ("done", "error"):
                terminal = frame
                break
        assert terminal["type"] == "done"
        assert terminal["exit_code"] == 0
        assert not victim.exists()


def test_inspect_shell_command_blocks_newlines_flags_env_paths_and_flags_syntax_bypasses(
    tmp_path: Path, monkeypatch
) -> None:
    import pytest

    # Newline / CRLF command injection must be blocked.
    for injected in ("echo hi\nrm -rf .", "ls\r\ndel temp.txt", "echo hi\rdel x"):
        assert inspect_shell_command(injected, tmp_path, tmp_path).action == "block"

    # Flag-attached external paths and home/env expansions must be blocked.
    for escape in (
        "cat --file=/etc/passwd",
        "cat ~/secret.txt",
        "type $HOME/.ssh/id_rsa",
        "type %USERPROFILE%\\secret.txt",
        "Get-Content $env:USERPROFILE\\secret.txt",
    ):
        assert inspect_shell_command(escape, tmp_path, tmp_path).action == "block", escape

    # Pipe, subshell, env-var prefix, PowerShell call operator, and extended destructive git -> confirm.
    for risky in (
        "echo y | rm -i a.txt",
        "ls | head -n 5",
        "(rm -rf .)",
        "FOO=1 rm -rf .",
        '& "rm" victim.txt',
        "git -C . push --force origin main",
        "git checkout -- .",
        "git branch -D feature",
    ):
        decision = inspect_shell_command(risky, tmp_path, tmp_path)
        assert decision.action == "confirm", f"Expected confirm for {risky!r}, got {decision}"

    # Deterministic mocked symlink escape test (runs on unprivileged Windows CI too).
    escape_link = tmp_path / "escape_link"
    outside_target = tmp_path.parent / "outside_secret.txt"
    orig_is_symlink = Path.is_symlink
    orig_resolve = Path.resolve

    def fake_is_symlink(self: Path) -> bool:
        if self == escape_link:
            return True
        return orig_is_symlink(self)

    def fake_resolve(self: Path, strict: bool = False) -> Path:
        if self == escape_link or str(self).startswith(str(escape_link)):
            return outside_target
        return orig_resolve(self, strict=strict)

    monkeypatch.setattr(Path, "is_symlink", fake_is_symlink)
    monkeypatch.setattr(Path, "resolve", fake_resolve)
    assert inspect_shell_command("cat escape_link", tmp_path, tmp_path).action == "block"
    monkeypatch.undo()

    # Real symlink escape test when OS grants symlink privileges.
    real_outside = tmp_path.parent / f"bro_sym_outside_{time.time_ns()}.txt"
    real_outside.write_text("secret\n", encoding="utf-8")
    real_link = tmp_path / "real_escape"
    try:
        os.symlink(real_outside, real_link)
    except OSError:
        real_outside.unlink(missing_ok=True)
        pytest.skip("OS does not allow creating symlinks without privilege")
    try:
        assert inspect_shell_command("cat real_escape", tmp_path, tmp_path).action == "block"
    finally:
        real_link.unlink(missing_ok=True)
        real_outside.unlink(missing_ok=True)

