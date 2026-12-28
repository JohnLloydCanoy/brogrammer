from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from bro_cli.app import create_app
from bro_cli.runners.agent_runner import AgentMode, AgentRunner
from bro_cli.services.git_revert import TurnChangeTracker
from bro_cli.services.pairing import generate_api_key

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


def test_discard_turn_clears_pre_snapshot(tmp_path: Path) -> None:
    _init_committed_repo(tmp_path)
    tracker = TurnChangeTracker(tmp_path)
    tracker.begin_turn("t-leak")
    assert "t-leak" in tracker._pre_snapshots
    tracker.discard_turn("t-leak")
    assert "t-leak" not in tracker._pre_snapshots
    tracker.discard_turn("missing")  # idempotent


def test_symlink_revert_unlinks_symlink_without_deleting_target(tmp_path: Path, monkeypatch) -> None:
    import os

    import pytest

    from bro_cli.services.git_revert import TurnRecord, _hash_file

    _init_committed_repo(tmp_path)
    keep = tmp_path / "keep.py"
    tracker = TurnChangeTracker(tmp_path)

    # Deterministic mocked test verifying unlink() runs on the unresolved symlink, never target.
    sym_path = tmp_path / "link_to_keep.py"
    unlinked: list[Path] = []
    orig_is_symlink = Path.is_symlink
    orig_unlink = Path.unlink
    orig_readlink = os.readlink

    def fake_is_symlink(self: Path) -> bool:
        return True if self == sym_path else orig_is_symlink(self)

    def fake_readlink(path: os.PathLike[str] | str) -> str:
        if Path(path) == sym_path:
            return str(keep)
        return orig_readlink(path)

    def fake_unlink(self: Path, missing_ok: bool = False) -> None:
        unlinked.append(self)
        if self == sym_path:
            return
        orig_unlink(self, missing_ok=missing_ok)

    monkeypatch.setattr(Path, "is_symlink", fake_is_symlink)
    monkeypatch.setattr(os, "readlink", fake_readlink)
    monkeypatch.setattr(Path, "unlink", fake_unlink)

    assert _hash_file(sym_path) is not None
    tracker._turns["t-sym"] = TurnRecord(
        created_files=["link_to_keep.py"],
        staged_created_files=[],
        tracked_to_restore=[],
        pre_dirty_skipped=[],
        tab_id="tab-sym",
    )
    res = tracker.revert("t-sym")
    assert res["reverted"] is True
    assert res["tab_id"] == "tab-sym"
    assert unlinked == [sym_path]
    assert keep.exists() and keep.read_text(encoding="utf-8") == "v1\n"
    monkeypatch.undo()

    # Real symlink check when OS permits os.symlink.
    real_link = tmp_path / "real_link.py"
    try:
        os.symlink(keep, real_link)
    except OSError:
        pytest.skip("OS does not allow creating symlinks without privilege")
    tracker2 = TurnChangeTracker(tmp_path)
    tracker2._turns["t-real-sym"] = TurnRecord(
        created_files=["real_link.py"],
        staged_created_files=[],
        tracked_to_restore=[],
        pre_dirty_skipped=[],
    )
    res2 = tracker2.revert("t-real-sym")
    assert res2["reverted"] is True
    assert not real_link.is_symlink()
    assert keep.exists() and keep.read_text(encoding="utf-8") == "v1\n"


def test_revert_protects_post_turn_manual_edits(tmp_path: Path) -> None:
    _init_committed_repo(tmp_path)
    tracker = TurnChangeTracker(tmp_path)

    # 1. Partial revert: keep.py edited manually after turn, added.py untouched -> only added.py reverts.
    tracker.begin_turn("t-partial")
    (tmp_path / "keep.py").write_text("agent edit\n", encoding="utf-8")
    (tmp_path / "added.py").write_text("agent new\n", encoding="utf-8")
    summary = tracker.finish_turn("t-partial", "conv-p", "Changed keep and added file.")
    _validate_ws_frame(summary)

    (tmp_path / "keep.py").write_text("manual edit after turn\n", encoding="utf-8")
    rev = tracker.revert("t-partial")
    _validate_ws_frame(rev)
    assert rev["reverted"] is True
    assert "keep.py" in rev["message"]
    assert (tmp_path / "keep.py").read_text(encoding="utf-8") == "manual edit after turn\n"
    assert not (tmp_path / "added.py").exists()

    # 2. All-skipped: remove_me.py edited manually after turn -> reverted=False and not locked.
    tracker.begin_turn("t-all-skip")
    (tmp_path / "remove_me.py").write_text("agent edit\n", encoding="utf-8")
    tracker.finish_turn("t-all-skip", "conv-s", "Edited remove_me.")
    (tmp_path / "remove_me.py").write_text("user newer edit\n", encoding="utf-8")

    skip_res = tracker.revert("t-all-skip")
    _validate_ws_frame(skip_res)
    assert skip_res["reverted"] is False
    assert "remove_me.py" in skip_res["message"]
    assert tracker._turns["t-all-skip"].reverted is False
    assert (tmp_path / "remove_me.py").read_text(encoding="utf-8") == "user newer edit\n"

    # 3. Deleted file manually recreated after turn -> preserved.
    _git(tmp_path, "restore", "--worktree", "remove_me.py")
    tracker.begin_turn("t-recreate")
    (tmp_path / "remove_me.py").unlink()
    tracker.finish_turn("t-recreate", "conv-r", "Deleted remove_me.")
    (tmp_path / "remove_me.py").write_text("recreated by user\n", encoding="utf-8")

    rec_res = tracker.revert("t-recreate")
    _validate_ws_frame(rec_res)
    assert rec_res["reverted"] is False
    assert (tmp_path / "remove_me.py").read_text(encoding="utf-8") == "recreated by user\n"


def test_subdir_launch_resolves_git_toplevel_and_reverts(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    sub = repo / "backend"
    sub.mkdir(parents=True)
    _git(repo, "init")
    _git(repo, "config", "user.email", "test@example.com")
    _git(repo, "config", "user.name", "Test User")
    app_file = sub / "app.py"
    app_file.write_text("v1\n", encoding="utf-8")
    _git(repo, "add", ".")
    _git(repo, "commit", "-m", "initial")

    tracker = TurnChangeTracker(sub)
    tracker.begin_turn("t-sub")
    app_file.write_text("v2\n", encoding="utf-8")
    new_file = sub / "new.py"
    new_file.write_text("created\n", encoding="utf-8")
    bro_dir = sub / ".brogrammer"
    bro_dir.mkdir()
    (bro_dir / "ignore.json").write_text("{}\n", encoding="utf-8")

    summary = tracker.finish_turn("t-sub", "conv-sub", "Updated backend.")
    _validate_ws_frame(summary)
    by_path = {entry["path"]: entry["status"] for entry in summary["files"]}
    assert by_path == {"backend/app.py": "modified", "backend/new.py": "added"}

    rev = tracker.revert("t-sub")
    _validate_ws_frame(rev)
    assert rev["reverted"] is True
    assert app_file.read_text(encoding="utf-8") == "v1\n"
    assert not new_file.exists()
    assert (bro_dir / "ignore.json").exists()


def test_unborn_head_reverts_untracked_and_staged_created_files(tmp_path: Path) -> None:
    _git(tmp_path, "init")
    _git(tmp_path, "config", "user.email", "test@example.com")
    _git(tmp_path, "config", "user.name", "Test User")

    tracker = TurnChangeTracker(tmp_path)
    tracker.begin_turn("t-unborn")
    (tmp_path / "untracked.py").write_text("u\n", encoding="utf-8")
    (tmp_path / "staged.py").write_text("s\n", encoding="utf-8")
    _git(tmp_path, "add", "staged.py")
    (tmp_path / "staged_mod.py").write_text("sm1\n", encoding="utf-8")
    _git(tmp_path, "add", "staged_mod.py")
    (tmp_path / "staged_mod.py").write_text("sm2\n", encoding="utf-8")

    summary = tracker.finish_turn("t-unborn", "conv-u", "Created initial files.")
    _validate_ws_frame(summary)
    by_path = {entry["path"]: entry["status"] for entry in summary["files"]}
    assert by_path == {
        "staged.py": "added",
        "staged_mod.py": "added",
        "untracked.py": "added",
    }

    rev = tracker.revert("t-unborn")
    _validate_ws_frame(rev)
    assert rev["reverted"] is True
    for name in ("untracked.py", "staged.py", "staged_mod.py"):
        assert not (tmp_path / name).exists()
    status = subprocess.run(
        ["git", "status", "--porcelain"],
        cwd=tmp_path,
        check=True,
        capture_output=True,
        text=True,
    )
    assert status.stdout.strip() == ""


def test_git_rename_revert_restores_source_and_removes_destination(tmp_path: Path) -> None:
    _init_committed_repo(tmp_path)
    tracker = TurnChangeTracker(tmp_path)

    tracker.begin_turn("t-rename")
    _git(tmp_path, "mv", "keep.py", "renamed.py")
    summary = tracker.finish_turn("t-rename", "conv-rn", "Renamed keep.py.")
    _validate_ws_frame(summary)
    by_path = {entry["path"]: entry["status"] for entry in summary["files"]}
    assert by_path == {"keep.py": "deleted", "renamed.py": "added"}

    rev = tracker.revert("t-rename")
    _validate_ws_frame(rev)
    assert rev["reverted"] is True
    assert (tmp_path / "keep.py").read_text(encoding="utf-8") == "v1\n"
    assert not (tmp_path / "renamed.py").exists()
    status = subprocess.run(
        ["git", "status", "--porcelain"],
        cwd=tmp_path,
        check=True,
        capture_output=True,
        text=True,
    )
    assert status.stdout.strip() == ""

    # Post-turn manual edit on rename destination preserves it while restoring source.
    tracker.begin_turn("t-rename-edit")
    _git(tmp_path, "mv", "keep.py", "renamed_edited.py")
    tracker.finish_turn("t-rename-edit", "conv-rn2", "Renamed keep.py again.")
    (tmp_path / "renamed_edited.py").write_text("user edit on renamed\n", encoding="utf-8")
    rev2 = tracker.revert("t-rename-edit")
    _validate_ws_frame(rev2)
    assert rev2["reverted"] is True
    assert (tmp_path / "keep.py").read_text(encoding="utf-8") == "v1\n"
    assert (tmp_path / "renamed_edited.py").read_text(encoding="utf-8") == "user edit on renamed\n"


def test_snapshot_fast_path_skips_rehashing_unchanged_dirty_files(
    tmp_path: Path, monkeypatch
) -> None:
    import os
    import time

    from bro_cli.services import git_revert

    _init_committed_repo(tmp_path)
    old_dirty = tmp_path / "pre_dirty.py"
    old_dirty.write_text("dirty v1\n", encoding="utf-8")
    old_ts = time.time() - 10.0
    os.utime(old_dirty, (old_ts, old_ts))

    hashed: list[str] = []
    orig_hash = git_revert._hash_file

    def _spy_hash(path: Path) -> str | None:
        hashed.append(path.name)
        return orig_hash(path)

    monkeypatch.setattr(git_revert, "_hash_file", _spy_hash)

    tracker = TurnChangeTracker(tmp_path)
    tracker.begin_turn("t-fast")
    assert hashed == ["pre_dirty.py"]

    hashed.clear()
    (tmp_path / "keep.py").write_text("changed now\n", encoding="utf-8")
    tracker.finish_turn("t-fast", "conv-fast", "Edited keep.py.")
    assert "pre_dirty.py" not in hashed
    assert "keep.py" in hashed

