from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator
from pydantic import ValidationError

from bro_cli.api.schemas import CLIENT_MESSAGE_ADAPTER, TerminalSetModelMessage
from bro_cli.app import create_app
from bro_cli.runners.model_switcher import (
    resolve_claude_model_target,
    resolve_codex_model_slug,
    switch_terminal_model,
)
from bro_cli.services.agy_info import AgyInfoService
from bro_cli.services.cli_models import discover_claude_models, discover_codex_models
from bro_cli.services.pairing import generate_api_key

SCHEMAS_DIR = Path(__file__).resolve().parents[2] / "shared" / "schemas"


def _validate_rest_def(def_name: str, payload: dict[str, Any]) -> None:
    rest_schema = json.loads((SCHEMAS_DIR / "rest.schema.json").read_text(encoding="utf-8"))
    sub = {
        "$schema": rest_schema["$schema"],
        "$defs": rest_schema["$defs"],
        "$ref": f"#/$defs/{def_name}",
    }
    Draft202012Validator(sub).validate(payload)


def test_discover_claude_and_codex_models_include_user_config(tmp_path: Path) -> None:
    claude_dir = tmp_path / ".claude"
    claude_dir.mkdir()
    (claude_dir / "settings.json").write_text(
        json.dumps({"model": "claude-sonnet-4-6"}), encoding="utf-8"
    )
    claude_models = discover_claude_models(claude_dir)
    assert claude_models[0]["id"] == "claude-claude-sonnet-4-6@low"
    assert any(m["id"] == "claude-opus@high" for m in claude_models)
    assert any(m["id"] == "claude-sonnet@medium" for m in claude_models)
    assert any(m["id"] == "claude-haiku@max" for m in claude_models)

    codex_dir = tmp_path / ".codex"
    codex_dir.mkdir()
    (codex_dir / "config.toml").write_text('model = "o4-mini"\n', encoding="utf-8")
    codex_models = discover_codex_models(codex_dir)
    assert codex_models[0]["id"] == "o4-mini@low"
    assert any(m["id"] == "gpt-5.4@high" for m in codex_models)
    assert any(m["id"] == "gpt-5.1-codex-max@xhigh" for m in codex_models)


def test_get_models_supports_provider_query_param(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    key = generate_api_key()
    headers = {"Authorization": f"Bearer {key}"}

    async def fake_run(argv: list[str], _timeout: float) -> tuple[int, str, str]:
        assert argv[-1] == "models"
        return (0, "gemini-4-neon-high\tGemini 4 Neon (High)\n", "")

    app = create_app(tmp_path, api_key=key, agy_info=AgyInfoService(run_cmd=fake_run))
    client = TestClient(app)

    agy_res = client.get("/models", headers=headers)
    assert agy_res.status_code == 200
    _validate_rest_def("ModelsResponse", agy_res.json())
    assert agy_res.json()["models"] == [
        {"id": "gemini-4-neon-high", "display_name": "Gemini 4 Neon (High)"}
    ]

    claude_res = client.get("/models?provider=claude", headers=headers)
    assert claude_res.status_code == 200
    _validate_rest_def("ModelsResponse", claude_res.json())
    assert any(m["id"] == "claude-opus@high" for m in claude_res.json()["models"])

    codex_res = client.get("/models?provider=codex", headers=headers)
    assert codex_res.status_code == 200
    _validate_rest_def("ModelsResponse", codex_res.json())
    assert any(m["id"] == "gpt-5.4@high" for m in codex_res.json()["models"])


def test_terminal_set_model_schema_validation() -> None:
    parsed = CLIENT_MESSAGE_ADAPTER.validate_python(
        {
            "type": "terminal_set_model",
            "tab_id": "tab-1",
            "model": "claude-opus@high",
            "display_name": "Claude Opus (High)",
            "effort": "high",
        }
    )
    assert isinstance(parsed, TerminalSetModelMessage)
    with pytest.raises(ValidationError):
        CLIENT_MESSAGE_ADAPTER.validate_python(
            {"type": "terminal_set_model", "tab_id": "tab-1", "extra": True}
        )


def test_model_id_resolvers() -> None:
    assert resolve_claude_model_target(None) == "default"
    assert resolve_claude_model_target("claude-opus@high") == "opus"
    assert resolve_claude_model_target("claude-sonnet@medium") == "sonnet"
    assert resolve_claude_model_target("claude-claude-sonnet-4-6@low") == "claude-sonnet-4-6"
    assert resolve_codex_model_slug(None) is None
    assert resolve_codex_model_slug("gpt-5.4@high") == "gpt-5.4"


def test_switch_terminal_model_shell_raises() -> None:
    with pytest.raises(RuntimeError, match="AI CLI"):
        asyncio.run(
            switch_terminal_model(
                provider="shell",
                write_fn=lambda _d: None,
                read_lines_fn=lambda: [],
            )
        )


def test_switch_terminal_model_claude_sends_model_and_effort() -> None:
    writes: list[str] = []
    asyncio.run(
        switch_terminal_model(
            provider="claude",
            write_fn=writes.append,
            read_lines_fn=lambda: [],
            model="claude-opus@high",
            display_name="Claude Opus (High)",
            effort="high",
            step_delay_sec=0,
        )
    )
    assert writes == ["/model opus\r", "/effort high\r"]

    auto_writes: list[str] = []
    asyncio.run(
        switch_terminal_model(
            provider="claude",
            write_fn=auto_writes.append,
            read_lines_fn=lambda: [],
            step_delay_sec=0,
        )
    )
    assert auto_writes == ["/model default\r"]


def test_switch_terminal_model_agy_standard_orchestrator_and_timeout() -> None:
    # Standard selection highlights family, steps Effort slider, then presses Enter once.
    efforts = ["low", "medium", "high", "xhigh"]
    std_state = {"open": False, "cursor": 0, "effort_idx": 0}
    writes: list[str] = []

    def render_std() -> list[str]:
        if not std_state["open"]:
            return ["ready"]
        c = std_state["cursor"]
        dots = "─────".join("●" if i == std_state["effort_idx"] else "○" for i in range(4))
        return [
            "Switch Model",
            f"{'❯' if c == 0 else ' '} Gemini Helium (current)",
            f"{'❯' if c == 1 else ' '} Gemini Neon",
            f"{'❯' if c == 2 else ' '} Orchestrator",
            f"Effort ◂ {dots} ▸",
            "low   medium   high   xhigh",
            "↑/↓ Navigate · enter Select · esc Cancel",
        ]

    def write_std(data: str) -> None:
        writes.append(data)
        if data == "/model\r":
            std_state["open"] = True
        elif data == "\x1b[B":
            std_state["cursor"] = (std_state["cursor"] + 1) % 3
        elif data == "\x1b[A":
            std_state["cursor"] = (std_state["cursor"] - 1) % 3
        elif data == "\x1b[C":
            std_state["effort_idx"] = min(3, std_state["effort_idx"] + 1)
        elif data == "\x1b[D":
            std_state["effort_idx"] = max(0, std_state["effort_idx"] - 1)
        elif data == "\r":
            std_state["open"] = False

    asyncio.run(
        switch_terminal_model(
            provider="agy",
            write_fn=write_std,
            read_lines_fn=render_std,
            model="gemini-4-neon-high",
            display_name="Gemini 4 Neon (High)",
            effort="high",
            timeout_sec=0.4,
            step_delay_sec=0,
        )
    )
    assert std_state["cursor"] == 1
    assert efforts[std_state["effort_idx"]] == "high"
    assert writes == ["/model\r", "\x1b[B", "\x1b[C", "\x1b[C", "\r"]

    # Orchestrator adjusts Planner/Executor controls before Enter.
    planner_models = ["Gemini Carbon", "Gemini Neon"]
    planner_efforts = ["medium", "high"]
    exec_models = ["Gemini Helium", "Gemini Hydrogen"]
    exec_efforts = ["low", "medium"]
    state = {"pm": 0, "pe": 0, "em": 0, "ee": 0, "focus": 0, "orch_open": False}
    orch_writes: list[str] = []

    def render_orch() -> list[str]:
        if not state["orch_open"]:
            return ["ready"]
        f = state["focus"]
        pm = f"[{planner_models[state['pm']]}]" if f == 0 else planner_models[state["pm"]]
        pe = f"[{planner_efforts[state['pe']]}]" if f == 1 else planner_efforts[state["pe"]]
        em = f"[{exec_models[state['em']]}]" if f == 2 else exec_models[state["em"]]
        ee = f"[{exec_efforts[state['ee']]}]" if f == 3 else exec_efforts[state["ee"]]
        return [
            "Switch Model",
            "❯ Orchestrator",
            "  Auto",
            f"  Planner  {pm}  {pe}",
            f"  Executor  {em}  {ee}",
            "↑/↓ Navigate · ←/→ Change · tab Next · enter Select · esc Cancel",
        ]

    def write_orch(data: str) -> None:
        orch_writes.append(data)
        if data == "/model\r":
            state["orch_open"] = True
        elif data == "\t":
            state["focus"] = (state["focus"] + 1) % 4
        elif data == "\x1b[C":
            key = ("pm", "pe", "em", "ee")[state["focus"]]
            state[key] = (state[key] + 1) % 2
        elif data == "\r":
            state["orch_open"] = False

    asyncio.run(
        switch_terminal_model(
            provider="agy",
            write_fn=write_orch,
            read_lines_fn=render_orch,
            model="gemini-pro-orchestrator",
            display_name="Orchestrator",
            orchestrator={
                "planner": "Gemini 4 Neon (High)",
                "executor": "Gemini 4 Hydrogen (Medium)",
            },
            timeout_sec=0.5,
            step_delay_sec=0,
        )
    )
    assert state["pm"] == 1
    assert state["pe"] == 1
    assert state["em"] == 1
    assert state["ee"] == 1
    assert orch_writes[-1] == "\r"

    # Timeout dismisses with Escape and raises explicitly.
    timeout_writes: list[str] = []
    with pytest.raises(RuntimeError, match="Could not open agy model picker"):
        asyncio.run(
            switch_terminal_model(
                provider="agy",
                write_fn=timeout_writes.append,
                read_lines_fn=lambda: ["busy streaming..."],
                model="gemini-4-neon-high",
                timeout_sec=0.12,
                step_delay_sec=0,
            )
        )
    assert timeout_writes == ["/model\r", "\x1b"]


def test_switch_terminal_model_codex_two_step_model_and_effort() -> None:
    stage = {"step": "idle"}
    writes: list[str] = []

    def render_codex() -> list[str]:
        if stage["step"] == "model":
            return [
                "Select model",
                "❯ gpt-5.3-codex",
                "  gpt-5.4",
                "↑/↓ Navigate · enter Select · esc Cancel",
            ]
        if stage["step"] == "effort":
            return [
                "Select reasoning effort",
                "❯ low",
                "  medium",
                "  high",
                "↑/↓ Navigate · enter Select · esc Cancel",
            ]
        return ["ready"]

    def write_codex(data: str) -> None:
        writes.append(data)
        if data == "/model\r":
            stage["step"] = "model"
        elif data == "\r":
            stage["step"] = "effort" if stage["step"] == "model" else "done"

    asyncio.run(
        switch_terminal_model(
            provider="codex",
            write_fn=write_codex,
            read_lines_fn=render_codex,
            model="gpt-5.4@high",
            display_name="GPT-5.4 (High)",
            effort="high",
            timeout_sec=0.5,
            step_delay_sec=0,
        )
    )
    assert writes == ["/model\r", "\x1b[B", "\r", "\x1b[B", "\x1b[B", "\r"]
    assert stage["step"] == "done"

    # Timeout dismisses with Escape and raises explicitly.
    timeout_writes: list[str] = []
    with pytest.raises(RuntimeError, match="Could not open Codex model picker"):
        asyncio.run(
            switch_terminal_model(
                provider="codex",
                write_fn=timeout_writes.append,
                read_lines_fn=lambda: ["busy..."],
                model="gpt-5.4@high",
                timeout_sec=0.12,
                step_delay_sec=0,
            )
        )
    assert timeout_writes == ["/model\r", "\x1b"]


def test_discover_codex_cache_profiles_and_claude_available_models(
    tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setenv("ANTHROPIC_MODEL", "claude-custom-env")
    monkeypatch.setenv("CODEX_MODEL", "gpt-5.4")

    project_dir = tmp_path / "proj"
    (project_dir / ".claude").mkdir(parents=True)
    (project_dir / ".claude" / "settings.json").write_text(
        json.dumps({"availableModels": ["claude-opus-4-6", "sonnet"]}),
        encoding="utf-8",
    )
    claude_user = tmp_path / ".claude"
    claude_user.mkdir()
    (claude_user / "settings.local.json").write_text(
        json.dumps({"model": "claude-local-test"}),
        encoding="utf-8",
    )
    claude_models = discover_claude_models(claude_user, project_root=project_dir)
    claude_ids = [m["id"] for m in claude_models]
    assert "claude-claude-custom-env@low" in claude_ids
    assert "claude-claude-opus-4-6@high" in claude_ids
    assert "claude-claude-local-test@medium" in claude_ids

    (project_dir / ".codex").mkdir(parents=True)
    (project_dir / ".codex" / "config.toml").write_text(
        '[profiles.fast]\nmodel = "gpt-5.2-fast"\n',
        encoding="utf-8",
    )
    codex_user = tmp_path / ".codex"
    codex_user.mkdir()
    (codex_user / "models_cache.json").write_text(
        json.dumps(
            {
                "models": [
                    {
                        "slug": "gpt-5.4",
                        "display_name": "GPT-5.4 Live",
                        "visibility": "list",
                        "supported_reasoning_levels": [{"effort": "low"}, {"effort": "high"}],
                    },
                    {
                        "slug": "hidden-model",
                        "display_name": "Hidden",
                        "visibility": "hide",
                    },
                ]
            }
        ),
        encoding="utf-8",
    )
    codex_models = discover_codex_models(codex_user, project_root=project_dir)
    codex_ids = [m["id"] for m in codex_models]
    # Env model is moved to front using its cached display name and supported levels.
    assert codex_models[0] == {"id": "gpt-5.4@low", "display_name": "GPT-5.4 Live (Low)"}
    assert "gpt-5.4@high" in codex_ids
    assert "gpt-5.4@medium" not in codex_ids
    assert "gpt-5.2-fast@low" in codex_ids
    assert all(not mid.startswith("hidden-model@") for mid in codex_ids)


def test_switch_terminal_model_verifies_effort_orchestrator_closure_and_cancel() -> None:
    # 1. agy effort slider stuck on "low" must dismiss with Esc and raise (never press Enter).
    stuck_writes: list[str] = []

    def render_stuck_agy() -> list[str]:
        return [
            "Switch Model",
            "❯ Gemini Neon (current)",
            "  Gemini Helium",
            "Effort ◂ ●─────○─────○ ▸",
            "low   medium   high",
            "↑/↓ Navigate · enter Select · esc Cancel",
        ]

    with pytest.raises(RuntimeError, match="Could not set agy effort"):
        asyncio.run(
            switch_terminal_model(
                provider="agy",
                write_fn=stuck_writes.append,
                read_lines_fn=render_stuck_agy,
                model="gemini-4-neon-high",
                display_name="Gemini 4 Neon (High)",
                effort="high",
                timeout_sec=0.3,
                step_delay_sec=0,
            )
        )
    assert stuck_writes[-1] == "\x1b"
    assert "\r" not in stuck_writes[1:]

    # 2. agy unreachable orchestrator control dismisses with Esc and raises.
    orch_writes: list[str] = []

    def render_stuck_orch() -> list[str]:
        return [
            "Switch Model",
            "❯ Orchestrator",
            "  Auto",
            "  Planner  [Gemini Carbon]  medium",
            "  Executor  Gemini Helium  low",
            "↑/↓ Navigate · ←/→ Change · tab Next · enter Select · esc Cancel",
        ]

    with pytest.raises(RuntimeError, match="Could not set agy orchestrator"):
        asyncio.run(
            switch_terminal_model(
                provider="agy",
                write_fn=orch_writes.append,
                read_lines_fn=render_stuck_orch,
                model="gemini-pro-orchestrator",
                display_name="Orchestrator",
                orchestrator={"planner": "Gemini Missing (High)"},
                timeout_sec=0.3,
                step_delay_sec=0,
            )
        )
    assert orch_writes[-1] == "\x1b"

    # 3. Codex effort menu that refuses to close dismisses with Esc and raises.
    codex_stage = {"step": "idle"}
    codex_writes: list[str] = []

    def render_stuck_codex() -> list[str]:
        if codex_stage["step"] == "model":
            return [
                "Select model",
                "❯ gpt-5.4",
                "  gpt-5.3-codex",
                "↑/↓ Navigate · enter Select · esc Cancel",
            ]
        if codex_stage["step"] == "effort":
            return [
                "Select reasoning effort",
                "❯ high",
                "  low",
                "↑/↓ Navigate · enter Select · esc Cancel",
            ]
        return ["ready"]

    def write_stuck_codex(data: str) -> None:
        codex_writes.append(data)
        if data == "/model\r":
            codex_stage["step"] = "model"
        elif data == "\r" and codex_stage["step"] == "model":
            codex_stage["step"] = "effort"

    with pytest.raises(RuntimeError, match="did not close the model picker"):
        asyncio.run(
            switch_terminal_model(
                provider="codex",
                write_fn=write_stuck_codex,
                read_lines_fn=render_stuck_codex,
                model="gpt-5.4@high",
                display_name="GPT-5.4 (High)",
                effort="high",
                timeout_sec=0.12,
                step_delay_sec=0,
            )
        )
    assert codex_writes[-1] == "\x1b"

    # 4. Cancelling while Codex picker is open sends Escape before propagating CancelledError.
    cancel_writes: list[str] = []
    cancel_state = {"open": False}

    def render_open_codex() -> list[str]:
        if cancel_state["open"]:
            return [
                "Select model",
                "❯ gpt-5.4",
                "  gpt-5.3-codex",
                "↑/↓ Navigate · enter Select · esc Cancel",
            ]
        return ["ready"]

    def write_open_codex(data: str) -> None:
        cancel_writes.append(data)
        if data == "/model\r":
            cancel_state["open"] = True

    async def cancel_scenario() -> None:
        task = asyncio.create_task(
            switch_terminal_model(
                provider="codex",
                write_fn=write_open_codex,
                read_lines_fn=render_open_codex,
                model="gpt-5.4@high",
                effort="high",
                timeout_sec=1.0,
                step_delay_sec=0.05,
            )
        )
        await asyncio.sleep(0.02)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task

    asyncio.run(cancel_scenario())
    assert cancel_writes[-1] == "\x1b"
