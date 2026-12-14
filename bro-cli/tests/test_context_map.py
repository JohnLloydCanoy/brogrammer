from __future__ import annotations

import json
import subprocess
from pathlib import Path

from jsonschema import Draft202012Validator
from typer.testing import CliRunner

from bro_cli.cli import app
from bro_cli.services.context_map import (
    HOOK_START_MARKER,
    generate_context_map,
    install_pre_commit_hook,
)
from bro_cli.services.state import context_map_path

runner = CliRunner()
REST_SCHEMA_PATH = Path(__file__).resolve().parents[2] / "shared" / "schemas" / "rest.schema.json"


def _init_git_repo(repo: Path) -> None:
    subprocess.run(["git", "init"], cwd=repo, check=True, capture_output=True)


def test_generate_context_map_respects_gitignore_and_schema(tmp_path: Path) -> None:
    _init_git_repo(tmp_path)
    (tmp_path / ".gitignore").write_text("*.log\nignored_dir/\n", encoding="utf-8")
    (tmp_path / "README.md").write_text("# Demo\n", encoding="utf-8")
    (tmp_path / "src").mkdir()
    (tmp_path / "src" / "main.py").write_text("print('hi')\n", encoding="utf-8")
    (tmp_path / "debug.log").write_text("secret\n", encoding="utf-8")
    (tmp_path / "ignored_dir").mkdir()
    (tmp_path / "ignored_dir" / "skip.txt").write_text("skip\n", encoding="utf-8")

    payload = generate_context_map(tmp_path)
    assert context_map_path(tmp_path).exists()
    assert payload["project_root"] == tmp_path.name
    assert "README.md" in payload["files"]
    assert "src/main.py" in payload["files"]
    assert "debug.log" not in payload["files"]
    assert "ignored_dir/skip.txt" not in payload["files"]

    rest_schema = json.loads(REST_SCHEMA_PATH.read_text(encoding="utf-8"))
    sub = {
        "$schema": rest_schema["$schema"],
        "$defs": rest_schema["$defs"],
        "$ref": "#/$defs/ContextMapResponse",
    }
    Draft202012Validator(sub).validate(payload)


def test_generate_context_map_fallback_without_git(tmp_path: Path) -> None:
    (tmp_path / "app.py").write_text("x = 1\n", encoding="utf-8")
    (tmp_path / "node_modules").mkdir()
    (tmp_path / "node_modules" / "pkg.js").write_text("skip\n", encoding="utf-8")

    payload = generate_context_map(tmp_path)
    assert payload["files"] == ["app.py"]


def test_install_pre_commit_hook_fresh_and_idempotent(tmp_path: Path) -> None:
    _init_git_repo(tmp_path)

    hook = install_pre_commit_hook(tmp_path)
    assert hook is not None and hook.exists()
    content1 = hook.read_text(encoding="utf-8")
    assert content1.startswith("#!/bin/sh\n")
    assert content1.count(HOOK_START_MARKER) == 1

    install_pre_commit_hook(tmp_path)
    content2 = hook.read_text(encoding="utf-8")
    assert content2 == content1


def test_install_pre_commit_hook_chains_existing_hook(tmp_path: Path) -> None:
    _init_git_repo(tmp_path)
    hook_path = tmp_path / ".git" / "hooks" / "pre-commit"
    original = "#!/bin/sh\necho 'custom linter'\n"
    hook_path.write_text(original, encoding="utf-8")

    installed = install_pre_commit_hook(tmp_path)
    assert installed == hook_path
    content = hook_path.read_text(encoding="utf-8")
    assert "echo 'custom linter'" in content
    assert content.count(HOOK_START_MARKER) == 1


def test_install_pre_commit_hook_returns_none_outside_git(tmp_path: Path) -> None:
    assert install_pre_commit_hook(tmp_path) is None


def test_cli_context_map_command(tmp_path: Path, monkeypatch) -> None:
    (tmp_path / "index.ts").write_text("export {};\n", encoding="utf-8")
    monkeypatch.chdir(tmp_path)

    result = runner.invoke(app, ["context-map"])
    assert result.exit_code == 0, result.output
    assert "1 files" in result.output
    assert context_map_path(tmp_path).exists()
