from __future__ import annotations

import hashlib
import os
import stat
import subprocess
import time
from collections import OrderedDict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

MAX_TRACKED_TURNS = 50
_RACY_MTIME_WINDOW_NS = 1_000_000_000


@dataclass(frozen=True)
class FileState:
    xy: str
    sha256: str | None
    mtime_ns: int | None = field(default=None, compare=False)
    size: int | None = field(default=None, compare=False)


@dataclass(frozen=True)
class GitSnapshot:
    is_git_repo: bool
    entries: dict[str, FileState] = field(default_factory=dict)
    repo_root: Path | None = None
    has_head: bool = True


@dataclass
class TurnRecord:
    created_files: list[str]
    staged_created_files: list[str]
    tracked_to_restore: list[str]
    pre_dirty_skipped: list[str]
    tab_id: str | None = None
    reverted: bool = False
    post_hashes: dict[str, str | None] = field(default_factory=dict)
    repo_root: Path | None = None
    has_head: bool = True


def _run_git(args: list[str], cwd: Path) -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(
        ["git", *args],
        cwd=cwd,
        stdin=subprocess.DEVNULL,
        capture_output=True,
        timeout=15,
    )


def _is_brogrammer_path(rel_path: str) -> bool:
    return (
        rel_path == ".brogrammer"
        or rel_path.startswith(".brogrammer/")
        or "/.brogrammer/" in rel_path
    )


def _resolve_git_root(project_root: Path) -> Path | None:
    proc = _run_git(["rev-parse", "--show-toplevel"], project_root.resolve())
    if proc.returncode != 0:
        return None
    raw = proc.stdout.decode("utf-8", errors="replace").strip()
    return Path(raw).resolve() if raw else None


def _has_git_head(repo_root: Path) -> bool:
    return _run_git(["rev-parse", "--verify", "--quiet", "HEAD"], repo_root).returncode == 0


def _path_exists_in_head(repo_root: Path, rel_path: str) -> bool:
    return _run_git(["cat-file", "-e", f"HEAD:{rel_path}"], repo_root).returncode == 0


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


def _stat_and_hash_file(
    path: Path,
    prev_state: FileState | None,
    *,
    now_ns: int,
) -> tuple[str | None, int | None, int | None]:
    try:
        st = path.lstat()
    except OSError:
        return None, None, None
    if stat.S_ISLNK(st.st_mode):
        return _hash_file(path), None, None
    if not stat.S_ISREG(st.st_mode):
        return None, None, None
    mtime_ns, size = st.st_mtime_ns, st.st_size
    if (
        prev_state is not None
        and prev_state.sha256 is not None
        and prev_state.mtime_ns == mtime_ns
        and prev_state.size == size
        # Skip cache on recent mtimes to avoid same-tick racy-git misses.
        and (now_ns - mtime_ns) > _RACY_MTIME_WINDOW_NS
    ):
        return prev_state.sha256, mtime_ns, size
    return _hash_file(path), mtime_ns, size


def snapshot_git_state(
    project_root: Path,
    *,
    prev_snapshot: GitSnapshot | None = None,
) -> GitSnapshot:
    used_cached_root = (
        prev_snapshot is not None
        and prev_snapshot.is_git_repo
        and prev_snapshot.repo_root is not None
        and prev_snapshot.repo_root.is_dir()
    )
    repo_root = (
        prev_snapshot.repo_root
        if (used_cached_root and prev_snapshot is not None and prev_snapshot.repo_root is not None)
        else _resolve_git_root(project_root)
    )
    if repo_root is None:
        return GitSnapshot(is_git_repo=False)

    proc = _run_git(["status", "--porcelain=v1", "-uall", "-z"], repo_root)
    if proc.returncode != 0 and used_cached_root:
        used_cached_root = False
        repo_root = _resolve_git_root(project_root)
        if repo_root is None:
            return GitSnapshot(is_git_repo=False)
        proc = _run_git(["status", "--porcelain=v1", "-uall", "-z"], repo_root)
    if proc.returncode != 0:
        return GitSnapshot(is_git_repo=False)

    has_head = (
        True
        if (used_cached_root and prev_snapshot is not None and prev_snapshot.has_head)
        else _has_git_head(repo_root)
    )
    prev_entries = (
        prev_snapshot.entries
        if (prev_snapshot is not None and prev_snapshot.is_git_repo)
        else None
    )
    now_ns = time.time_ns()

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
        source_path: str | None = None
        if xy[0] in ("R", "C") or xy[1] in ("R", "C"):
            # Rename/copy entries include a second NUL-terminated source path.
            if idx < len(tokens):
                source_path = tokens[idx].decode("utf-8", errors="replace").replace("\\", "/")
                idx += 1
        if rel_path and not _is_brogrammer_path(rel_path):
            sha, mtime_ns, size = _stat_and_hash_file(
                repo_root / rel_path,
                prev_entries.get(rel_path) if prev_entries else None,
                now_ns=now_ns,
            )
            entries[rel_path] = FileState(xy=xy, sha256=sha, mtime_ns=mtime_ns, size=size)
        if (
            (xy[0] == "R" or xy[1] == "R")
            and source_path
            and not _is_brogrammer_path(source_path)
            and source_path not in entries
        ):
            src_sha, src_mtime, src_size = _stat_and_hash_file(
                repo_root / source_path,
                prev_entries.get(source_path) if prev_entries else None,
                now_ns=now_ns,
            )
            entries[source_path] = FileState(
                xy="D ",
                sha256=src_sha,
                mtime_ns=src_mtime,
                size=src_size,
            )

    return GitSnapshot(
        is_git_repo=True,
        entries=entries,
        repo_root=repo_root,
        has_head=has_head,
    )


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
        self._last_snapshot: GitSnapshot | None = None
        self._turns: OrderedDict[str, TurnRecord] = OrderedDict()

    def begin_turn(self, task_id: str) -> GitSnapshot:
        snap = snapshot_git_state(self.project_root, prev_snapshot=self._last_snapshot)
        self._last_snapshot = snap if snap.is_git_repo else None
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
        post = (
            snapshot_git_state(self.project_root, prev_snapshot=pre)
            if pre.is_git_repo
            else GitSnapshot(False)
        )
        self._last_snapshot = post if post.is_git_repo else None

        files: list[dict[str, str]] = []
        created: list[str] = []
        staged_created: list[str] = []
        tracked_restore: list[str] = []
        pre_dirty_skipped: list[str] = []
        post_hashes: dict[str, str | None] = {}

        if pre.is_git_repo and post.is_git_repo:
            for path, post_state in sorted(post.entries.items()):
                pre_state = pre.entries.get(path)
                if pre_state is None:
                    if post_state.xy[0] in ("R", "C") or post_state.xy[1] in ("R", "C"):
                        if (
                            post.has_head
                            and post.repo_root is not None
                            and _path_exists_in_head(post.repo_root, path)
                        ):
                            status = "modified"
                            tracked_restore.append(path)
                        else:
                            status = "added"
                            created.append(path)
                            staged_created.append(path)
                    else:
                        status = _classify_status(post_state.xy, is_new=True)
                        if status == "added":
                            created.append(path)
                            if post_state.xy[0] == "A":
                                staged_created.append(path)
                        else:
                            tracked_restore.append(path)
                    files.append({"path": path, "status": status})
                    post_hashes[path] = post_state.sha256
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
            post_hashes=post_hashes,
            repo_root=post.repo_root,
            has_head=post.has_head,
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

        def _res(reverted: bool, message: str) -> dict[str, Any]:
            payload: dict[str, Any] = {
                "type": "revert_result",
                "task_id": task_id,
                "reverted": reverted,
                "message": message,
            }
            if record.tab_id is not None:
                payload["tab_id"] = record.tab_id
            return payload

        if record.reverted:
            return _res(False, f"Changes for task {task_id} were already reverted.")
        if not record.tracked_to_restore and not record.created_files:
            msg = "No safely revertible files for this turn."
            if record.pre_dirty_skipped:
                msg = (
                    "Skipped pre-dirty files to protect prior uncommitted work: "
                    + ", ".join(record.pre_dirty_skipped)
                )
            return _res(False, msg)

        git_root = record.repo_root or _resolve_git_root(self.project_root) or self.project_root
        post_modified_skipped: list[str] = []

        def _matches_post_turn(rel: str) -> bool:
            if rel not in record.post_hashes:
                return True
            current_hash = _hash_file(git_root / rel)
            return current_hash == record.post_hashes[rel]

        safe_tracked: list[str] = []
        for rel in record.tracked_to_restore:
            if _matches_post_turn(rel):
                safe_tracked.append(rel)
            else:
                post_modified_skipped.append(rel)

        safe_created: list[str] = []
        for rel in record.created_files:
            if _matches_post_turn(rel):
                safe_created.append(rel)
            else:
                post_modified_skipped.append(rel)

        safe_created_set = set(safe_created)
        safe_staged_created = [p for p in record.staged_created_files if p in safe_created_set]

        if not safe_tracked and not safe_created:
            return _res(
                False,
                "Skipped file(s) modified after this turn to protect newer edits: "
                + ", ".join(post_modified_skipped),
            )

        if safe_tracked and not record.has_head:
            return _res(
                False,
                "Cannot git restore tracked files before the repository has an initial commit.",
            )

        reverted_count = 0
        if safe_tracked:
            proc = _run_git(
                ["restore", "--staged", "--worktree", "--source=HEAD", "--", *safe_tracked],
                git_root,
            )
            if proc.returncode != 0:
                err = proc.stderr.decode("utf-8", errors="replace").strip()
                return _res(False, f"git restore failed: {err or 'unknown error'}")
            reverted_count += len(safe_tracked)

        if safe_staged_created:
            unstage_args = (
                ["reset", "-q", "HEAD", "--", *safe_staged_created]
                if record.has_head
                else ["rm", "--cached", "-f", "-q", "--", *safe_staged_created]
            )
            _run_git(unstage_args, git_root)

        for rel in safe_created:
            rel_path = Path(rel)
            if rel_path.is_absolute() or ".." in rel_path.parts:
                continue
            raw_target = git_root / rel_path
            if not raw_target.parent.resolve().is_relative_to(git_root):
                continue
            # Unlink symlinks directly without resolving so targets are never deleted.
            if raw_target.is_symlink():
                raw_target.unlink()
                reverted_count += 1
                continue
            target = raw_target.resolve()
            if not target.is_relative_to(git_root):
                continue
            if target.exists() and target.is_file():
                target.unlink()
            reverted_count += 1

        record.reverted = True
        message = f"Reverted {reverted_count} file(s)."
        if record.pre_dirty_skipped:
            message += " Preserved pre-dirty file(s): " + ", ".join(record.pre_dirty_skipped)
        if post_modified_skipped:
            message += " Preserved file(s) modified after this turn: " + ", ".join(
                post_modified_skipped
            )
        return _res(True, message)
