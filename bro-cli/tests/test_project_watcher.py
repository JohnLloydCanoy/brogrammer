from __future__ import annotations

import asyncio
import io
import json
import subprocess
from datetime import datetime
from pathlib import Path

from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from bro_cli.app import create_app
from bro_cli.services.activity_log import ActivityLog
from bro_cli.services.pairing import generate_api_key
from bro_cli.services.project_watcher import (
    ProjectFileWatcher,
    filter_gitignored_paths,
    normalize_watch_path,
    should_ignore_watch_path,
)
from bro_cli.services.state import context_map_path

REPO_ROOT = Path(__file__).resolve().parents[2]
WS_SERVER_VALIDATOR = Draft202012Validator(
    json.loads(
        (REPO_ROOT / "shared" / "schemas" / "ws-server.schema.json").read_text(encoding="utf-8")
    )
)


def _fixed_clock() -> datetime:
    return datetime(2026, 12, 30, 18, 30, 0)


def test_normalize_and_ignore_watch_paths(tmp_path: Path) -> None:
    root = tmp_path / "repo"
    root.mkdir()
    outside = tmp_path / "outside.txt"

    assert normalize_watch_path(root, root) is None
    assert normalize_watch_path(root, outside) is None
    assert normalize_watch_path(root, root / "src" / "deleted.py") == "src/deleted.py"

    for ignored in (
        root,
        outside,
        root / ".git" / "HEAD",
        root / ".brogrammer" / "context-map.json",
        root / "node_modules" / "pkg" / "index.js",
        root / "__pycache__" / "mod.cpython-311.pyc",
        root / ".venv" / "Lib" / "site.py",
        root / "dist" / "bundle.js",
        root / "build" / "out.js",
        root / ".next" / "cache.json",
        root / ".expo" / "state.json",
        root / "src" / "app.py.swp",
        root / "src" / "app.pyc",
        root / "src" / "app.py~",
        root / "src" / ".DS_Store",
        root / "src" / "foo.py___jb_tmp___",
    ):
        assert should_ignore_watch_path(root, ignored) is True, ignored

    assert should_ignore_watch_path(root, root / "src" / "app.py") is False
    assert should_ignore_watch_path(root, root / "README.md") is False


def test_filter_gitignored_paths_respects_gitignore(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    repo.mkdir()
    subprocess.run(["git", "init", "-q"], cwd=repo, check=True)
    (repo / ".gitignore").write_text("logs/\n*.log\n", encoding="utf-8")

    filtered = filter_gitignored_paths(
        repo,
        ["src/main.py", "logs/debug.txt", "app.log", "src/main.py", "README.md"],
    )
    assert filtered == ["README.md", "src/main.py"]

    # Non-ignored batch (git check-ignore exits 1) must keep every path.
    assert filter_gitignored_paths(repo, ["src/a.py", "src/b.py"]) == ["src/a.py", "src/b.py"]


def test_watcher_option2_paused_when_disconnected_and_batches_when_connected(
    tmp_path: Path,
) -> None:
    repo = tmp_path / "repo"
    repo.mkdir()
    buf = io.StringIO()
    log = ActivityLog(stream=buf, color=False, clock=_fixed_clock)
    flushed: list[tuple[list[str], int]] = []

    async def _on_flush(paths: list[str], count: int) -> bool:
        flushed.append((paths, count))
        return True

    async def _scenario() -> None:
        watcher = ProjectFileWatcher(
            repo,
            on_flush=_on_flush,
            activity_log=log,
            debounce_sec=0.15,
            max_changed_paths=3,
        )

        # Idle and disconnected: zero timers, zero flushes, zero logs.
        assert await watcher.handle_raw_paths([repo / "a.py"]) is False
        await asyncio.sleep(0.2)
        assert flushed == []
        assert buf.getvalue() == ""

        # Connected: rapid edits reset the quiet window and coalesce into a single flush.
        watcher.set_client_connected(True)
        assert await watcher.handle_raw_paths([repo / "d.py", repo / "node_modules" / "x.js"]) is True
        await asyncio.sleep(0.08)
        assert flushed == []
        assert await watcher.handle_raw_paths([repo / "b.py", repo / "a.py", repo / "c.py"]) is True
        await asyncio.sleep(0.08)
        assert flushed == []
        await asyncio.sleep(0.15)

        assert flushed == [(["a.py", "b.py", "c.py"], 4)]
        out = buf.getvalue()
        assert out.count("[files-sync] Detected changes in repo") == 1
        assert "[files-sync] Pushed project update (4 files changed) after 0.15s quiet window" in out

        # Disconnecting before the timer fires cancels pending flush cleanly.
        before = len(flushed)
        before_log = buf.getvalue()
        assert await watcher.handle_raw_paths([repo / "cancelled.py"]) is True
        watcher.set_client_connected(False)
        await asyncio.sleep(0.2)
        assert len(flushed) == before
        assert "Pushed project update (1 file changed)" not in buf.getvalue()[len(before_log) :]

        await watcher.stop()

    asyncio.run(_scenario())


def test_watcher_real_awatch_ws_push_and_context_map_refresh(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    repo.mkdir()
    (repo / "initial.txt").write_text("init\n", encoding="utf-8")

    buf = io.StringIO()
    log = ActivityLog(stream=buf, color=False, clock=_fixed_clock)
    watcher = ProjectFileWatcher(repo, activity_log=log, debounce_sec=0.25)
    key = generate_api_key()
    headers = {"Authorization": f"Bearer {key}"}

    with TestClient(
        create_app(repo, api_key=key, activity_log=log, project_watcher=watcher)
    ) as client:
        # First edit while disconnected: Option 2 suppresses watcher activity.
        (repo / "offline_edit.txt").write_text("offline\n", encoding="utf-8")
        assert buf.getvalue() == ""

        # Explicit refresh regenerates context-map.json even though watcher was paused.
        refreshed = client.get("/context-map?refresh=1", headers=headers)
        assert refreshed.status_code == 200
        assert "offline_edit.txt" in refreshed.json()["files"]

        with client.websocket_connect("/ws", headers=headers) as ws:
            # Give awatch a moment to attach after client connects; guard receive_json with a timer.
            import threading
            import time

            time.sleep(0.35)
            (repo / "live_edit.txt").write_text("hello\n", encoding="utf-8")

            timer = threading.Timer(10.0, ws.close)
            timer.daemon = True
            timer.start()
            frame = None
            try:
                for _ in range(5):
                    candidate = ws.receive_json()
                    WS_SERVER_VALIDATOR.validate(candidate)
                    if candidate["type"] == "project_files_updated":
                        frame = candidate
                        break
            finally:
                timer.cancel()

            assert frame is not None
            assert frame["project"] == repo.name
            assert "live_edit.txt" in frame["changed_paths"]
            assert frame["changed_count"] >= 1
            assert "live_edit.txt" in json.loads(
                context_map_path(repo).read_text(encoding="utf-8")
            )["files"]

    out = buf.getvalue()
    assert "[files-sync] Detected changes in repo" in out
    assert "[files-sync] Pushed project update" in out
