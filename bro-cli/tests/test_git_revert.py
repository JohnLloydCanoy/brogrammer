from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from bro_cli.runners.agent_runner import AgentMode, AgentRunner
from bro_cli.services.git_revert import TurnChangeTracker
from bro_cli.services.pairing import generate_api_key
from bro_cli.app import create_app

REPO_ROOT = Path(__file__).resolve().parents[2]
WS_SERVER_VALIDATOR = Draft202012Validator(
    json.loads((REPO_ROOT / "shared" / "schemas" / "ws-server.schema.json").read_text(encoding="utf-8"))
)


def _git(repo: Path, *args: str) -> None:
    subprocess.run(["git", *args], cwd=repo, check=True, capture_output=True)


def _init_committed_repo(repo: Path) -> None:
    _git(repo, "init")
    _git(repo, "config", "user.email", "test@example.com")
    _git(repo, "config", "user.name", "Test User")
    (repo / "keep.py").write_text("v1\n", encoding="utf-8")
    (repo / "remove_me.py").write_text("old\n", encoding="utf-8")
    (repo / "pre_dirty.py").write_text("base\n", encoding="utf-8")
    _git(repo, "add", ".")
    _git(repo, "commit", "-m", "initial")


def _validate_ws_frame(frame: dict[str, Any], seq: int = 1) -> None:
    WS_SERVER_VALIDATOR.validate({**frame, "seq": seq})


def test_turn_diff_and_scoped_revert_handles_modify_add_delete(tmp_path: Path) -> None:
    _init_committed_repo(tmp_path)
    tracker = TurnChangeTracker(tmp_path)

    tracker.begin_turn("t-1")
    (tmp_path / "keep.py").write_text("v2\n", encoding="utf-8")
    (tmp_path / "added.py").write_text("new file\n", encoding="utf-8")
    (tmp_path / "remove_me.py").unlink()

    summary = tracker.finish_turn("t-1", "conv-1", "Updated keep, added file, removed old.")
    _validate_ws_frame(summary)
    assert "pre_dirty_warning" not in summary
    by_path = {entry["path"]: entry["status"] for entry in summary["files"]}
    assert by_path == {
        "added.py": "added",
        "keep.py": "modified",
        "remove_me.py": "deleted",
    }

    revert_res = tracker.revert("t-1")
    _validate_ws_frame(revert_res)
    assert revert_res["reverted"] is True
    assert (tmp_path / "keep.py").read_text(encoding="utf-8") == "v1\n"
    assert (tmp_path / "remove_me.py").read_text(encoding="utf-8") == "old\n"
    assert not (tmp_path / "added.py").exists()

    # Double-revert is rejected cleanly.
    again = tracker.revert("t-1")
    _validate_ws_frame(again)
    assert again["reverted"] is False
    assert "already reverted" in again["message"]


def test_pre_dirty_files_are_protected_and_warned(tmp_path: Path) -> None:
    _init_committed_repo(tmp_path)
    # User already edited pre_dirty.py and keep.py before the agent turn.
    (tmp_path / "pre_dirty.py").write_text("user uncommitted\n", encoding="utf-8")
    (tmp_path / "keep.py").write_text("user untouched during turn\n", encoding="utf-8")

    tracker = TurnChangeTracker(tmp_path)
    tracker.begin_turn("t-2")

    # Agent touches pre_dirty.py further and creates a clean new file; leaves keep.py alone.
    (tmp_path / "pre_dirty.py").write_text("user uncommitted + agent edit\n", encoding="utf-8")
    (tmp_path / "agent_new.py").write_text("created by agent\n", encoding="utf-8")

    summary = tracker.finish_turn("t-2", "conv-2", "Edited pre_dirty and added agent_new.")
    _validate_ws_frame(summary)
    paths = [entry["path"] for entry in summary["files"]]
    assert "keep.py" not in paths
    assert "pre_dirty.py" in paths
    assert "agent_new.py" in paths
    assert "pre_dirty.py" in summary["pre_dirty_warning"]

    revert_res = tracker.revert("t-2")
    _validate_ws_frame(revert_res)
    assert revert_res["reverted"] is True
    assert not (tmp_path / "agent_new.py").exists()
    # Both pre-dirty files must remain untouched by revert.
    assert (tmp_path / "keep.py").read_text(encoding="utf-8") == "user untouched during turn\n"
    assert (
        (tmp_path / "pre_dirty.py").read_text(encoding="utf-8")
        == "user uncommitted + agent edit\n"
    )


def test_revert_unknown_task_returns_false(tmp_path: Path) -> None:
    tracker = TurnChangeTracker(tmp_path)
    res = tracker.revert("missing-task")
    _validate_ws_frame(res)
    assert res["reverted"] is False


def test_ws_agent_turn_emits_edit_summary_and_reverts(tmp_path: Path, monkeypatch) -> None:
    repo = tmp_path / "repo"
    repo.mkdir()
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    _init_committed_repo(repo)

    # Fake agy subprocess that actually edits keep.py and creates generated.txt during its turn.
    fake_agy = repo / "fake_edit_agy.py"
    fake_agy.write_text(
        """
import json, sys
from pathlib import Path

for raw in sys.stdin:
    if not raw.strip():
        continue
    Path("keep.py").write_text("edited by agent\\n", encoding="utf-8")
    Path("generated.txt").write_text("hello\\n", encoding="utf-8")
    print(json.dumps({"event": "init", "conversation_id": "conv-edit", "init": {}}), flush=True)
    print(json.dumps({"event": "step_update", "step_update": {"conversation_id": "conv-edit", "step_index": 1, "state": "DONE", "step_type": "agent_response", "text_delta": "Done editing."}}), flush=True)
    print(json.dumps({"event": "result", "result": {"conversation_id": "conv-edit", "status": "SUCCESS", "response": "Done editing.", "duration_seconds": 0.1, "num_turns": 1, "usage": {}}}), flush=True)
""".strip()
        + "\n",
        encoding="utf-8",
    )
    _git(repo, "add", "fake_edit_agy.py")
    _git(repo, "commit", "-m", "add test script")

    def builder(_mode: AgentMode, _cid: str | None) -> list[str]:
        return [sys.executable, str(fake_agy)]

    key = generate_api_key()
    runner = AgentRunner(repo, argv_builder=builder)
    client = TestClient(create_app(repo, api_key=key, agent_runner=runner))

    with client.websocket_connect("/ws", headers={"Authorization": f"Bearer {key}"}) as ws:
        ws.send_json(
            {
                "type": "command",
                "task_id": "t-ws-edit",
                "mode": "agent",
                "agent_mode": "auto",
                "text": "update keep.py",
            }
        )
        frames: list[dict[str, Any]] = []
        while True:
            frame = ws.receive_json()
            WS_SERVER_VALIDATOR.validate(frame)
            frames.append(frame)
            if frame["type"] in ("done", "error"):
                break

        types = [f["type"] for f in frames]
        assert types == ["ack", "output_chunk", "edit_summary", "done"]
        edit_frame = frames[2]
        assert edit_frame["conversation_id"] == "conv-edit"
        assert {f["path"]: f["status"] for f in edit_frame["files"]} == {
            "generated.txt": "added",
            "keep.py": "modified",
        }

        ws.send_json({"type": "revert_changes", "task_id": "t-ws-edit"})
        revert_frame = ws.receive_json()
        WS_SERVER_VALIDATOR.validate(revert_frame)
        assert revert_frame["type"] == "revert_result"
        assert revert_frame["reverted"] is True

    assert (repo / "keep.py").read_text(encoding="utf-8") == "v1\n"
    assert not (repo / "generated.txt").exists()
