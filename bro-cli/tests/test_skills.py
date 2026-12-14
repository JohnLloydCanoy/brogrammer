from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from bro_cli.services.pairing import generate_api_key
from bro_cli.app import create_app
from bro_cli.services.skills import create_skill, discover_slash_commands, parse_skill_frontmatter

REST_SCHEMA_PATH = Path(__file__).resolve().parents[2] / "shared" / "schemas" / "rest.schema.json"


def _validate_rest_def(def_name: str, payload: dict[str, Any]) -> None:
    rest_schema = json.loads(REST_SCHEMA_PATH.read_text(encoding="utf-8"))
    sub = {
        "$schema": rest_schema["$schema"],
        "$defs": rest_schema["$defs"],
        "$ref": f"#/$defs/{def_name}",
    }
    Draft202012Validator(sub).validate(payload)


def test_parse_skill_frontmatter_variants() -> None:
    name, desc = parse_skill_frontmatter(
        '---\nname: "my-skill"\ndescription: "Check project tests."\n---\n\n# Body\n'
    )
    assert name == "my-skill"
    assert desc == "Check project tests."

    folded_name, folded_desc = parse_skill_frontmatter(
        "---\n"
        "name: gardener-plan\n"
        "description: >-\n"
        "  Strict planning workflow.\n"
        "  Uses approval gate.\n"
        "---\n"
    )
    assert folded_name == "gardener-plan"
    assert folded_desc == "Strict planning workflow. Uses approval gate."

    assert parse_skill_frontmatter("# No frontmatter\n") == (None, "")


def test_discover_slash_commands_precedence_and_plugin_filtering(tmp_path: Path) -> None:
    project_root = tmp_path / "repo"
    config_dir = tmp_path / "gemini_config"

    # Workspace skills (.agents/skills + legacy .agent/SKILLS)
    ws_skill = project_root / ".agents" / "skills" / "deploy-check"
    ws_skill.mkdir(parents=True)
    (ws_skill / "SKILL.md").write_text(
        "---\nname: deploy-check\ndescription: Workspace deploy check.\n---\n",
        encoding="utf-8",
    )

    legacy_ws = project_root / ".agent" / "SKILLS" / "legacy-check"
    legacy_ws.mkdir(parents=True)
    (legacy_ws / "SKILL.md").write_text(
        "---\ndescription: Legacy folder skill.\n---\n",
        encoding="utf-8",
    )

    # Global user skill (also tests deduplication: workspace deploy-check wins)
    user_dup = config_dir / "skills" / "deploy-check"
    user_dup.mkdir(parents=True)
    (user_dup / "SKILL.md").write_text(
        "---\nname: deploy-check\ndescription: User duplicate should lose.\n---\n",
        encoding="utf-8",
    )
    user_skill = config_dir / "skills" / "my-runbook"
    user_skill.mkdir(parents=True)
    (user_skill / "SKILL.md").write_text(
        "---\nname: my-runbook\ndescription: Personal runbook.\n---\n",
        encoding="utf-8",
    )

    # Global plugins: enabled plugin, disabled-by-manifest plugin, and re-enabled via config.json
    enabled_plugin = config_dir / "plugins" / "the-gardener" / "skills" / "gardener"
    enabled_plugin.mkdir(parents=True)
    (config_dir / "plugins" / "the-gardener" / "plugin.json").write_text(
        '{"name": "the-gardener"}',
        encoding="utf-8",
    )
    (enabled_plugin / "SKILL.md").write_text(
        "---\nname: gardener\ndescription: Clean minimal code.\n---\n",
        encoding="utf-8",
    )

    disabled_plugin = config_dir / "plugins" / "disabled-plug" / "skills" / "hidden-skill"
    disabled_plugin.mkdir(parents=True)
    (config_dir / "plugins" / "disabled-plug" / "plugin.json").write_text(
        '{"name": "disabled-plug", "disabled": true}',
        encoding="utf-8",
    )
    (disabled_plugin / "SKILL.md").write_text(
        "---\nname: hidden-skill\ndescription: Should not appear.\n---\n",
        encoding="utf-8",
    )

    overridden_off = config_dir / "plugins" / "turned-off" / "skills" / "muted-skill"
    overridden_off.mkdir(parents=True)
    (config_dir / "plugins" / "turned-off" / "plugin.json").write_text(
        '{"name": "turned-off"}',
        encoding="utf-8",
    )
    (overridden_off / "SKILL.md").write_text(
        "---\nname: muted-skill\ndescription: Disabled in config.json.\n---\n",
        encoding="utf-8",
    )
    (config_dir / "config.json").write_text(
        json.dumps({"plugins": {"turned-off": {"enabled": False}}}),
        encoding="utf-8",
    )

    items = discover_slash_commands(project_root, user_config_dir=config_dir)
    by_name = {item["name"]: item for item in items}

    assert by_name["deploy-check"]["source"] == "workspace"
    assert by_name["deploy-check"]["description"] == "Workspace deploy check."
    assert by_name["legacy-check"]["source"] == "workspace"
    assert by_name["my-runbook"]["source"] == "user"
    assert by_name["gardener"]["source"] == "plugin"
    assert by_name["gardener"]["plugin"] == "the-gardener"
    assert "hidden-skill" not in by_name
    assert "muted-skill" not in by_name
    assert by_name["plan"]["source"] == "builtin"
    assert by_name["boost"]["trigger"] == "/boost"


def test_discover_root_plugin_skill_and_builtin_skills_dir(tmp_path: Path) -> None:
    project_root = tmp_path / "repo"
    project_root.mkdir()
    config_dir = tmp_path / "gemini_config"
    builtin_dir = tmp_path / "builtin_skills"

    # Plugin with SKILL.md directly under skills/ (e.g. android-cli-plugin)
    root_plugin_skills = config_dir / "plugins" / "android-cli-plugin" / "skills"
    root_plugin_skills.mkdir(parents=True)
    (root_plugin_skills / "SKILL.md").write_text(
        "---\nname: android-cli\ndescription: Android CLI tool.\n---\n",
        encoding="utf-8",
    )

    # Built-in agy skill directory
    builtin_skill = builtin_dir / "run-workflow"
    builtin_skill.mkdir(parents=True)
    (builtin_skill / "SKILL.md").write_text(
        "---\nname: run-workflow\ndescription: Run a Python workflow script.\n---\n",
        encoding="utf-8",
    )

    items = discover_slash_commands(
        project_root,
        user_config_dir=config_dir,
        builtin_skills_dir=builtin_dir,
    )
    by_name = {item["name"]: item for item in items}

    assert by_name["android-cli"]["source"] == "plugin"
    assert by_name["android-cli"]["plugin"] == "android-cli-plugin"
    assert by_name["run-workflow"]["source"] == "builtin"
    assert by_name["run-workflow"]["kind"] == "skill"
    assert by_name["run-workflow"]["editable"] is False


def test_commands_and_skills_rest_endpoints(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    project_root = tmp_path / "project"
    project_root.mkdir()
    config_dir = tmp_path / "gemini_config"
    config_dir.mkdir()

    key = generate_api_key()
    headers = {"Authorization": f"Bearer {key}"}
    client = TestClient(
        create_app(project_root, api_key=key, user_config_dir=config_dir)
    )

    # Initial GET /commands includes built-in headless agy commands.
    resp = client.get("/commands", headers=headers)
    assert resp.status_code == 200
    body = resp.json()
    _validate_rest_def("CommandsResponse", body)
    assert any(item["trigger"] == "/plan" for item in body["commands"])

    # Create workspace skill via POST /skills.
    create_payload = {
        "name": "quick-check",
        "description": "Run fast project checks and summarize failures.",
        "instructions": "Run pytest -q and report only failures.",
        "scope": "workspace",
    }
    _validate_rest_def("CreateSkillRequest", create_payload)
    created = client.post("/skills", headers=headers, json=create_payload)
    assert created.status_code == 201
    created_body = created.json()
    _validate_rest_def("CreateSkillResponse", created_body)
    assert created_body["command"]["trigger"] == "/quick-check"
    assert created_body["path"] == ".agents/skills/quick-check/SKILL.md"
    assert (project_root / ".agents" / "skills" / "quick-check" / "SKILL.md").is_file()

    # Duplicate without overwrite returns 409; overwrite=true succeeds.
    dup = client.post("/skills", headers=headers, json=create_payload)
    assert dup.status_code == 409
    overwritten = client.post(
        "/skills",
        headers=headers,
        json={**create_payload, "description": "Updated description.", "overwrite": True},
    )
    assert overwritten.status_code == 201
    assert overwritten.json()["command"]["description"] == "Updated description."

    # Invalid slug & reserved built-in command names return 422.
    bad_slug = client.post(
        "/skills",
        headers=headers,
        json={
            "name": "../escape",
            "description": "Bad",
            "instructions": "Nope",
            "scope": "workspace",
        },
    )
    assert bad_slug.status_code == 422
    reserved = client.post(
        "/skills",
        headers=headers,
        json={
            "name": "plan",
            "description": "Override plan",
            "instructions": "Nope",
            "scope": "workspace",
        },
    )
    assert reserved.status_code == 422

    # User-scope skill creation works and appears in GET /commands.
    user_created = client.post(
        "/skills",
        headers=headers,
        json={
            "name": "global-lint",
            "description": "Lint all files.",
            "instructions": "Run linter.",
            "scope": "user",
        },
    )
    assert user_created.status_code == 201
    _validate_rest_def("CreateSkillResponse", user_created.json())

    refreshed = client.get("/commands", headers=headers)
    assert refreshed.status_code == 200
    _validate_rest_def("CommandsResponse", refreshed.json())
    triggers = {item["trigger"] for item in refreshed.json()["commands"]}
    assert "/quick-check" in triggers
    assert "/global-lint" in triggers


def test_create_skill_yaml_safe_description(tmp_path: Path) -> None:
    created = create_skill(
        tmp_path,
        name="colon-safe",
        description='Use when user says: "check: all" things',
        instructions="Step 1: check.",
        scope="workspace",
    )
    skill_md = (tmp_path / created["path"]).read_text(encoding="utf-8")
    name, parsed_desc = parse_skill_frontmatter(skill_md)
    assert name == "colon-safe"
    assert parsed_desc == 'Use when user says: "check: all" things'
