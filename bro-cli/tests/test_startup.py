from __future__ import annotations

import json
import logging
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator
from typer.testing import CliRunner

from bro_cli.services.checks import check_prerequisites
from bro_cli.cli import app
from bro_cli.services.state import (
    CONFIG_FILE_NAME,
    SESSIONS_FILE_NAME,
    init_global_state,
    init_project_state,
    load_sessions,
    prune_expired_sessions,
    read_runtime_info,
    remove_runtime_info,
    upsert_session,
    write_runtime_info,
)

runner = CliRunner()
REST_SCHEMA_PATH = Path(__file__).resolve().parents[2] / "shared" / "schemas" / "rest.schema.json"


def test_check_prerequisites_all_present(tmp_path: Path, monkeypatch) -> None:
    agy_home = tmp_path / "agy_home"
    agy_home.mkdir()
    (agy_home / "installation_id").write_text("test-id", encoding="utf-8")
    monkeypatch.setattr("shutil.which", lambda name: f"/usr/bin/{name}")

    report = check_prerequisites(agy_home=agy_home)
    assert report.ok
    assert report.agy_ready
    assert report.errors == []
    assert report.warnings == []


def test_check_prerequisites_missing_git_fails(monkeypatch) -> None:
    monkeypatch.setattr("shutil.which", lambda name: None if name == "git" else "/usr/bin/agy")
    report = check_prerequisites()
    assert not report.ok
    assert any("git" in err for err in report.errors)


def test_check_prerequisites_missing_agy_warns_only(monkeypatch) -> None:
    monkeypatch.setattr("shutil.which", lambda name: "/usr/bin/git" if name == "git" else None)
    report = check_prerequisites()
    assert report.ok
    assert not report.agy_ready
    assert any("agy" in warn for warn in report.warnings)


def test_init_state_is_idempotent(tmp_path: Path, monkeypatch) -> None:
    home = tmp_path / "bro_home"
    monkeypatch.setenv("BROGRAMMER_HOME", str(home))

    global_dir = init_global_state()
    assert (global_dir / CONFIG_FILE_NAME).exists()
    assert (global_dir / SESSIONS_FILE_NAME).exists()

    custom_cfg = {"version": 1, "default_port": 9000}
    (global_dir / CONFIG_FILE_NAME).write_text(json.dumps(custom_cfg), encoding="utf-8")
    init_global_state()
    assert json.loads((global_dir / CONFIG_FILE_NAME).read_text(encoding="utf-8")) == custom_cfg

    project = tmp_path / "my_proj"
    project.mkdir()
    proj_dir = init_project_state(project)
    assert proj_dir == project / ".brogrammer"
    assert proj_dir.is_dir()


def test_sessions_and_runtime_match_schema(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    project = tmp_path / "repo"
    project.mkdir()

    rec1 = upsert_session(project, "conv-1", last_prompt="fix tests")
    rec2 = upsert_session(project, "conv-1", last_prompt="add unit test")
    assert rec1["created_at"] == rec2["created_at"]
    assert rec2["last_prompt"] == "add unit test"

    sessions = load_sessions(project)
    assert len(sessions) == 1

    rest_schema = json.loads(REST_SCHEMA_PATH.read_text(encoding="utf-8"))
    sub = {
        "$schema": rest_schema["$schema"],
        "$defs": rest_schema["$defs"],
        "$ref": "#/$defs/SessionsResponse",
    }
    Draft202012Validator(sub).validate({"sessions": sessions})

    write_runtime_info(project, host="192.168.1.5", port=8765, pid=12345)
    info = read_runtime_info(project)
    assert info is not None and info["port"] == 8765 and info["pid"] == 12345
    remove_runtime_info(project)
    assert read_runtime_info(project) is None


def test_cli_start_exits_when_git_missing(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr("shutil.which", lambda name: None)

    result = runner.invoke(app, ["start"])
    assert result.exit_code == 1
    assert "git was not found on PATH" in result.output


def test_prune_expired_sessions_removes_stale_records_for_active_project_only(
    tmp_path: Path, monkeypatch, caplog
) -> None:
    home = tmp_path / "bro_home"
    monkeypatch.setenv("BROGRAMMER_HOME", str(home))
    repo = tmp_path / "repo"
    other_repo = tmp_path / "other_repo"
    repo.mkdir()
    other_repo.mkdir()

    assert prune_expired_sessions(repo) == []

    now = datetime(2026, 12, 11, 12, 0, 0, tzinfo=timezone.utc)
    stale_ts = (now - timedelta(hours=25)).isoformat().replace("+00:00", "Z")
    fresh_ts = (now - timedelta(hours=3)).isoformat().replace("+00:00", "Z")
    boundary_ts = (now - timedelta(hours=24)).isoformat().replace("+00:00", "Z")

    init_global_state()
    sessions_file = home / SESSIONS_FILE_NAME
    sessions_file.write_text(
        json.dumps(
            {
                "projects": {
                    str(repo.resolve()): [
                        {
                            "conversation_id": "conv-stale",
                            "created_at": stale_ts,
                            "updated_at": stale_ts,
                            "last_prompt": "old task",
                        },
                        {
                            "conversation_id": "conv-boundary",
                            "created_at": stale_ts,
                            "updated_at": boundary_ts,
                            "last_prompt": "boundary task",
                        },
                        {
                            "conversation_id": "conv-fresh",
                            "created_at": stale_ts,
                            "updated_at": fresh_ts,
                            "last_prompt": "recent task",
                        },
                        {
                            "conversation_id": "conv-bad-ts",
                            "created_at": "not-a-timestamp",
                            "updated_at": "also-bad",
                        },
                    ],
                    str(other_repo.resolve()): [
                        {
                            "conversation_id": "conv-other-old",
                            "created_at": stale_ts,
                            "updated_at": stale_ts,
                        }
                    ],
                }
            },
            indent=2,
        ),
        encoding="utf-8",
    )

    # max_age_hours=0 disables pruning and keeps all records.
    assert len(prune_expired_sessions(repo, max_age_hours=0, now=now)) == 4

    with caplog.at_level(logging.WARNING):
        kept = prune_expired_sessions(repo, max_age_hours=24.0, now=now)

    assert [item["conversation_id"] for item in kept] == [
        "conv-boundary",
        "conv-fresh",
        "conv-bad-ts",
    ]
    assert "conv-bad-ts" in caplog.text
    assert [item["conversation_id"] for item in load_sessions(repo)] == [
        "conv-boundary",
        "conv-fresh",
        "conv-bad-ts",
    ]
    # Other projects remain untouched.
    assert [item["conversation_id"] for item in load_sessions(other_repo)] == ["conv-other-old"]

    # Custom shorter retention prunes boundary too; unchanged call does not fail.
    shorter = prune_expired_sessions(repo, max_age_hours=5.0, now=now)
    assert [item["conversation_id"] for item in shorter] == ["conv-fresh", "conv-bad-ts"]
    assert prune_expired_sessions(repo, max_age_hours=5.0, now=now) == shorter

    for invalid in (-1.0, float("nan"), float("inf")):
        with pytest.raises(ValueError, match="max_age_hours"):
            prune_expired_sessions(repo, max_age_hours=invalid, now=now)


def test_concurrent_sessions_json_updates_preserve_all_projects(
    tmp_path: Path, monkeypatch
) -> None:
    from concurrent.futures import ThreadPoolExecutor

    home = tmp_path / "bro_home"
    monkeypatch.setenv("BROGRAMMER_HOME", str(home))
    projects = [tmp_path / f"proj_{i}" for i in range(4)]
    for proj in projects:
        proj.mkdir()

    def _worker(task: tuple[int, int]) -> None:
        proj_idx, conv_idx = task
        upsert_session(projects[proj_idx], f"conv-{proj_idx}-{conv_idx}", last_prompt="hi")
        if conv_idx % 3 == 0:
            prune_expired_sessions(projects[proj_idx], max_age_hours=24.0)

    tasks = [(p, c) for p in range(4) for c in range(10)]
    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(_worker, tasks))

    for proj_idx, proj in enumerate(projects):
        ids = {rec["conversation_id"] for rec in load_sessions(proj)}
        assert ids == {f"conv-{proj_idx}-{c}" for c in range(10)}
