from __future__ import annotations

import hashlib
import os
import subprocess
from collections import OrderedDict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

MAX_TRACKED_TURNS = 50


@dataclass(frozen=True)
class FileState:
    xy: str
    sha256: str | None


@dataclass(frozen=True)
class GitSnapshot:
    is_git_repo: bool
    entries: dict[str, FileState] = field(default_factory=dict)


@dataclass
class TurnRecord:
    created_files: list[str]
    staged_created_files: list[str]
    tracked_to_restore: list[str]
    pre_dirty_skipped: list[str]
    tab_id: str | None = None
    reverted: bool = False


def _run_git(args: list[str], cwd: Path) -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(
        ["git", *args],
        cwd=cwd,
        stdin=subprocess.DEVNULL,
        capture_output=True,
        timeout=15,
    )


def _hash_file(path: Path) -> str | None:
    if path.is_symlink():
        target = os.readlink(path)
        return hashlib.sha256(
            b"symlink:" + target.encode("utf-8", errors="surrogateescape")
        ).hexdigest()
    if not path.is_file():
        return None
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while True:
            chunk = handle.read(65536)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest()


def snapshot_git_state(project_root: Path) -> GitSnapshot:
    root = project_root.resolve()
    proc = _run_git(["status", "--porcelain=v1", "-uall", "-z"], root)
    if proc.returncode != 0:
        return GitSnapshot(is_git_repo=False)

    entries: dict[str, FileState] = {}
    tokens = proc.stdout.split(b"\x00")
    idx = 0
    while idx < len(tokens):
        raw = tokens[idx]
        idx += 1
        if len(raw) < 4:
            continue
        xy = raw[:2].decode("utf-8", errors="replace")
        rel_path = raw[3:].decode("utf-8", errors="replace").replace("\\", "/")
        if xy[0] in ("R", "C") or xy[1] in ("R", "C"):
            # Rename/copy entries include a second NUL-terminated source path.
            idx += 1
        if not rel_path or rel_path.startswith(".brogrammer/"):
            continue
        entries[rel_path] = FileState(xy=xy, sha256=_hash_file(root / rel_path))

    return GitSnapshot(is_git_repo=True, entries=entries)


def _classify_status(xy: str, *, is_new: bool) -> str:
    if "D" in xy and not is_new:
        return "deleted"
    if xy == "??" or (xy[0] == "A" and xy[1] != "D"):
        return "added"
    if "D" in xy:
        return "deleted"
    return "modified"


def _build_summary_text(response: str, files: list[dict[str, str]]) -> str:
    cleaned = " ".join(line.strip() for line in response.splitlines() if line.strip())
    if cleaned:
        return cleaned[:240]
    if not files:
        return "No files changed."
    return f"{len(files)} file(s) changed."


class TurnChangeTracker:
    def __init__(self, project_root: Path) -> None:
        self.project_root = project_root.resolve()
        self._pre_snapshots: dict[str, GitSnapshot] = {}
        self._turns: OrderedDict[str, TurnRecord] = OrderedDict()

    def begin_turn(self, task_id: str) -> GitSnapshot:
        snap = snapshot_git_state(self.project_root)
        self._pre_snapshots[task_id] = snap
        return snap

    def discard_turn(self, task_id: str) -> None:
        self._pre_snapshots.pop(task_id, None)

    def finish_turn(
        self,
        task_id: str,
        conversation_id: str,
        response: str,
        *,
        tab_id: str | None = None,
    ) -> dict[str, Any]:
        pre = self._pre_snapshots.pop(task_id, GitSnapshot(is_git_repo=False))
        post = snapshot_git_state(self.project_root) if pre.is_git_repo else GitSnapshot(False)

        files: list[dict[str, str]] = []
        created: list[str] = []
        staged_created: list[str] = []
        tracked_restore: list[str] = []
        pre_dirty_skipped: list[str] = []

        if pre.is_git_repo and post.is_git_repo:
            for path, post_state in sorted(post.entries.items()):
                pre_state = pre.entries.get(path)
                if pre_state is None:
                    status = _classify_status(post_state.xy, is_new=True)
                    files.append({"path": path, "status": status})
                    if status == "added":
                        created.append(path)
                        if post_state.xy[0] == "A":
                            staged_created.append(path)
                    else:
                        tracked_restore.append(path)
                elif post_state != pre_state:
                    status = _classify_status(post_state.xy, is_new=False)
                    files.append({"path": path, "status": status})
                    pre_dirty_skipped.append(path)

        record = TurnRecord(
            created_files=created,
            staged_created_files=staged_created,
            tracked_to_restore=tracked_restore,
            pre_dirty_skipped=pre_dirty_skipped,
            tab_id=tab_id,
        )
        self._turns[task_id] = record
        while len(self._turns) > MAX_TRACKED_TURNS:
            self._turns.popitem(last=False)

        frame: dict[str, Any] = {
            "type": "edit_summary",
            "task_id": task_id,
            "conversation_id": conversation_id,
            "files": files,
            "summary": _build_summary_text(response, files),
        }
        if tab_id is not None:
            frame["tab_id"] = tab_id
        if pre_dirty_skipped:
            listed = ", ".join(pre_dirty_skipped)
            frame["pre_dirty_warning"] = (
                f"Files already had uncommitted edits before this turn and are excluded "
                f"from auto-revert: {listed}"
            )
        return frame

    def revert(self, task_id: str) -> dict[str, Any]:
        record = self._turns.get(task_id)
        if record is None:
            return {
                "type": "revert_result",
                "task_id": task_id,
                "reverted": False,
                "message": f"No recorded changes for task {task_id}.",
            }
        if record.reverted:
            res: dict[str, Any] = {
                "type": "revert_result",
                "task_id": task_id,
                "reverted": False,
                "message": f"Changes for task {task_id} were already reverted.",
            }
            if record.tab_id is not None:
                res["tab_id"] = record.tab_id
            return res
        if not record.tracked_to_restore and not record.created_files:
            msg = "No safely revertible files for this turn."
            if record.pre_dirty_skipped:
                msg = (
                    "Skipped pre-dirty files to protect prior uncommitted work: "
                    + ", ".join(record.pre_dirty_skipped)
                )
            res = {
                "type": "revert_result",
                "task_id": task_id,
                "reverted": False,
                "message": msg,
            }
            if record.tab_id is not None:
                res["tab_id"] = record.tab_id
            return res

        reverted_count = 0
        if record.tracked_to_restore:
            proc = _run_git(
                ["restore", "--staged", "--worktree", "--source=HEAD", "--", *record.tracked_to_restore],
                self.project_root,
            )
            if proc.returncode != 0:
                err = proc.stderr.decode("utf-8", errors="replace").strip()
                res = {
                    "type": "revert_result",
                    "task_id": task_id,
                    "reverted": False,
                    "message": f"git restore failed: {err or 'unknown error'}",
                }
                if record.tab_id is not None:
                    res["tab_id"] = record.tab_id
                return res
            reverted_count += len(record.tracked_to_restore)

        if record.staged_created_files:
            _run_git(["reset", "-q", "HEAD", "--", *record.staged_created_files], self.project_root)

        for rel in record.created_files:
            rel_path = Path(rel)
            if rel_path.is_absolute() or ".." in rel_path.parts:
                continue
            raw_target = self.project_root / rel_path
            if not raw_target.parent.resolve().is_relative_to(self.project_root):
                continue
            # Unlink symlinks directly without resolving so targets are never deleted.
            if raw_target.is_symlink():
                raw_target.unlink()
                reverted_count += 1
                continue
            target = raw_target.resolve()
            if not target.is_relative_to(self.project_root):
                continue
            if target.exists() and target.is_file():
                target.unlink()
            reverted_count += 1

        record.reverted = True
        message = f"Reverted {reverted_count} file(s)."
        if record.pre_dirty_skipped:
            message += " Preserved pre-dirty file(s): " + ", ".join(record.pre_dirty_skipped)
        res = {
            "type": "revert_result",
            "task_id": task_id,
            "reverted": True,
            "message": message,
        }
        if record.tab_id is not None:
            res["tab_id"] = record.tab_id
        return res
