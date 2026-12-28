from __future__ import annotations

import asyncio
import json
import os
import sys
import time
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from bro_cli.api.schemas import CommandMessage, OrchestratorConfig
from bro_cli.app import create_app
from bro_cli.runners.agent_runner import (
    STREAM_LINE_LIMIT,
    AgentMode,
    AgentRunner,
    build_agy_argv,
    compute_missing_response_tail,
    parse_duration_seconds,
)
from bro_cli.services.context_map import generate_context_map
from bro_cli.services.pairing import generate_api_key
from bro_cli.services.state import load_sessions

REPO_ROOT = Path(__file__).resolve().parents[2]
FIXTURES_DIR = REPO_ROOT / "shared" / "schemas" / "fixtures"
WS_SERVER_VALIDATOR = Draft202012Validator(
    json.loads((REPO_ROOT / "shared" / "schemas" / "ws-server.schema.json").read_text(encoding="utf-8"))
)


def _write_fake_agy(script_path: Path) -> Path:
    script_path.write_text(
        """
import json, sys, time
from pathlib import Path

mode = sys.argv[1]
fixture_paths = [Path(p) for p in sys.argv[2:]]
log_file = Path(mode) if mode.endswith(".log") else None

if mode == "hang":
    for line in sys.stdin:
        print(json.dumps({"event": "init", "conversation_id": "conv-hang", "init": {}}), flush=True)
        time.sleep(30)
    sys.exit(0)

turn = 0
for raw in sys.stdin:
    if not raw.strip():
        continue
    msg = json.loads(raw)
    if log_file is not None:
        with log_file.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(msg) + "\\n")
    fixture = fixture_paths[min(turn, len(fixture_paths) - 1)]
    for line in fixture.read_text(encoding="utf-8").splitlines():
        if line.strip():
            print(line, flush=True)
    turn += 1
""".strip()
        + "\n",
        encoding="utf-8",
    )
    return script_path


def _collect_frames() -> tuple[list[dict[str, Any]], Any]:
    frames: list[dict[str, Any]] = []
    seq = 0

    async def emit(frame: dict[str, Any]) -> dict[str, Any]:
        nonlocal seq
        seq += 1
        stamped = {**frame, "seq": seq}
        WS_SERVER_VALIDATOR.validate(stamped)
        frames.append(stamped)
        return stamped

    return frames, emit


def test_build_agy_argv_modes_and_resume() -> None:
    safe_argv = build_agy_argv("safe", agy_bin="agy")
    assert "-p" not in safe_argv
    assert "--input-format" in safe_argv and "stream-json" in safe_argv
    assert "--output-format" in safe_argv
    assert "--mode" in safe_argv and "accept-edits" in safe_argv
    assert "--dangerously-skip-permissions" not in safe_argv
    assert "--resume" not in safe_argv

    auto_argv = build_agy_argv("auto", conversation_id="conv-123", agy_bin="agy")
    assert "-p" not in auto_argv
    assert "--dangerously-skip-permissions" in auto_argv
    assert "--sandbox" in auto_argv
    assert "--resume" in auto_argv and "conv-123" in auto_argv

    # Smart --effort skips redundant flag when model ID already encodes effort.
    embedded_argv = build_agy_argv(
        "safe",
        model="gemini-4-neon-high",
        effort="high",
        agy_bin="agy",
    )
    assert "--model" in embedded_argv and "gemini-4-neon-high" in embedded_argv
    assert "--effort" not in embedded_argv

    explicit_effort_argv = build_agy_argv(
        "safe",
        model="gemini-4-neon-medium",
        effort="high",
        agy_bin="agy",
    )
    assert "--effort" in explicit_effort_argv and "high" in explicit_effort_argv

    orch_argv = build_agy_argv(
        "safe",
        conversation_id="conv-456",
        model="gemini-pro-orchestrator",
        orchestrator=OrchestratorConfig(
            planner="Gemini 4 Neon (High)",
            executor="Gemini 4 Hydrogen (Medium)",
        ),
        agy_bin="agy",
    )
    settings_idx = orch_argv.index("--settings")
    assert json.loads(orch_argv[settings_idx + 1]) == {
        "orchestrator": {
            "planner": "Gemini 4 Neon (High)",
            "executor": "Gemini 4 Hydrogen (Medium)",
        }
    }
    assert "--resume" in orch_argv and "conv-456" in orch_argv


def test_build_agy_argv_rejects_unsafe_conversation_id() -> None:
    for valid_id in ("0dd98e4d-9140-4106-9a63-a2106a123456", "conv_1.2:3"):
        argv = build_agy_argv("safe", conversation_id=valid_id, agy_bin="agy")
        assert argv[-2:] == ["--resume", valid_id]

    for bad_id in (
        "",
        "..",
        "../evil",
        "--dangerously-skip-permissions",
        "conv; rm -rf /",
        "conv id",
        "a" * 129,
    ):
        with pytest.raises(ValueError, match="Invalid conversation_id"):
            build_agy_argv("safe", conversation_id=bad_id, agy_bin="agy")


def test_agent_runner_basic_and_multi_turn_reuse_with_context(
    tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    (tmp_path / "app.py").write_text("x = 1\n", encoding="utf-8")
    generate_context_map(tmp_path)

    fake_script = _write_fake_agy(tmp_path / "fake_agy.py")
    stdin_log = tmp_path / "stdin.log"
    spawns: list[tuple[AgentMode, str | None]] = []

    def builder(mode: AgentMode, cid: str | None) -> list[str]:
        spawns.append((mode, cid))
        return [
            sys.executable,
            str(fake_script),
            str(stdin_log),
            str(FIXTURES_DIR / "agy-sample-basic.ndjson"),
            str(FIXTURES_DIR / "agy-sample-tool-resume.ndjson"),
        ]

    runner = AgentRunner(tmp_path, argv_builder=builder)
    frames1, emit1 = _collect_frames()
    frames2, emit2 = _collect_frames()

    async def scenario() -> None:
        try:
            res1 = await runner.run(
                CommandMessage(
                    type="command",
                    task_id="a-1",
                    mode="agent",
                    agent_mode="safe",
                    text="Reply OK",
                ),
                emit1,
            )
            assert res1.status == "SUCCESS"
            assert res1.conversation_id == "0dd98e4d-9140-4106-9a63-a2106abc5b1f"

            # Same conversation_id + mode must reuse the live process (no second spawn).
            res2 = await runner.run(
                CommandMessage(
                    type="command",
                    task_id="a-2",
                    mode="agent",
                    agent_mode="safe",
                    text="Read brogrammer-idea.md",
                    conversation_id=res1.conversation_id,
                ),
                emit2,
            )
            assert res2.status == "SUCCESS"
        finally:
            runner.kill_active()

    asyncio.run(scenario())

    assert len(spawns) == 1
    assert spawns[0] == ("safe", None)

    out1 = "".join(f["data"] for f in frames1 if f["type"] == "output_chunk")
    assert "OK" in out1 and frames1[-1]["type"] == "done"

    out2 = "".join(f["data"] for f in frames2 if f["type"] == "output_chunk")
    assert "[tool] read_file" in out2
    assert "Brogrammer" in out2
    assert frames2[-1]["type"] == "done"

    # First turn received context-map injection; second turn sent raw prompt only.
    sent_lines = [json.loads(line) for line in stdin_log.read_text(encoding="utf-8").splitlines()]
    assert "[Project files]" in sent_lines[0]["message"]["content"]
    assert "app.py" in sent_lines[0]["message"]["content"]
    assert sent_lines[1]["message"]["content"] == "Read brogrammer-idea.md"

    # Session persisted in sessions.json.
    sessions = load_sessions(tmp_path)
    assert len(sessions) == 1
    assert sessions[0]["conversation_id"] == "0dd98e4d-9140-4106-9a63-a2106abc5b1f"
    assert sessions[0]["last_prompt"] == "Read brogrammer-idea.md"


def test_agent_runner_error_fixture_and_mode_switch_respawn(
    tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    fake_script = _write_fake_agy(tmp_path / "fake_agy.py")
    spawns: list[tuple[AgentMode, str | None]] = []

    def builder(mode: AgentMode, cid: str | None) -> list[str]:
        spawns.append((mode, cid))
        fixture = (
            FIXTURES_DIR / "agy-sample-error.ndjson"
            if mode == "auto"
            else FIXTURES_DIR / "agy-sample-tool-resume.ndjson"
        )
        return [sys.executable, str(fake_script), "nolog", str(fixture)]

    runner = AgentRunner(tmp_path, argv_builder=builder)
    frames_ok, emit_ok = _collect_frames()
    frames_err, emit_err = _collect_frames()

    async def scenario() -> None:
        try:
            await runner.run(
                CommandMessage(
                    type="command",
                    task_id="r-1",
                    mode="agent",
                    agent_mode="safe",
                    text="resume me",
                    conversation_id="0dd98e4d-9140-4106-9a63-a2106abc5b1f",
                ),
                emit_ok,
            )
            # Switching agent_mode to auto triggers respawn with --resume.
            res_err = await runner.run(
                CommandMessage(
                    type="command",
                    task_id="r-2",
                    mode="agent",
                    agent_mode="auto",
                    text="bad input",
                    conversation_id="0dd98e4d-9140-4106-9a63-a2106abc5b1f",
                ),
                emit_err,
            )
            assert res_err.status == "ERROR"
        finally:
            runner.kill_active()

    asyncio.run(scenario())

    assert spawns == [
        ("safe", "0dd98e4d-9140-4106-9a63-a2106abc5b1f"),
        ("auto", "0dd98e4d-9140-4106-9a63-a2106abc5b1f"),
    ]
    assert frames_ok[-1]["type"] == "done"
    assert frames_err[-1]["type"] == "error"
    assert "failed to decode stream input" in frames_err[-1]["message"]


def test_ws_agent_mode_end_to_end_and_cancel(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    fake_script = _write_fake_agy(tmp_path / "fake_agy.py")

    def builder(mode: AgentMode, _cid: str | None) -> list[str]:
        if mode == "auto":
            return [sys.executable, str(fake_script), "hang"]
        return [
            sys.executable,
            str(fake_script),
            "nolog",
            str(FIXTURES_DIR / "agy-sample-basic.ndjson"),
        ]

    key = generate_api_key()
    runner = AgentRunner(tmp_path, argv_builder=builder)
    client = TestClient(create_app(tmp_path, api_key=key, agent_runner=runner))

    with client.websocket_connect("/ws", headers={"Authorization": f"Bearer {key}"}) as ws:
        ws.send_json(
            {
                "type": "command",
                "task_id": "ws-ag-1",
                "mode": "agent",
                "agent_mode": "safe",
                "text": "Reply OK",
            }
        )
        received: list[dict[str, Any]] = []
        while True:
            frame = ws.receive_json()
            WS_SERVER_VALIDATOR.validate(frame)
            received.append(frame)
            if frame["type"] in ("done", "error"):
                break
        assert received[0]["type"] == "ack"
        assert received[-1]["type"] == "done"

        # Trigger hanging agent in auto mode and cancel it cleanly.
        ws.send_json(
            {
                "type": "command",
                "task_id": "ws-ag-cancel",
                "mode": "agent",
                "agent_mode": "auto",
                "text": "hang forever",
            }
        )
        assert ws.receive_json()["type"] == "ack"
        ws.send_json({"type": "cancel", "task_id": "ws-ag-cancel"})
        canceled = ws.receive_json()
        WS_SERVER_VALIDATOR.validate(canceled)
        assert canceled["type"] == "error"
        assert "canceled" in canceled["message"]


def test_agent_runner_surfaces_safe_mode_denied_actions(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    denied_fixture = tmp_path / "agy-denied.ndjson"
    denied_fixture.write_text(
        "\n".join(
            [
                json.dumps({"event": "init", "conversation_id": "conv-denied", "init": {}}),
                json.dumps(
                    {
                        "event": "step_update",
                        "step_update": {
                            "step_type": "tool",
                            "state": "ACTIVE",
                            "tool_name": "run_command",
                        },
                    }
                ),
                json.dumps(
                    {
                        "event": "step_update",
                        "step_update": {
                            "step_type": "tool",
                            "state": "ERROR",
                            "tool_name": "run_command",
                            "tool_info": {
                                "error": {
                                    "type": "TOOL_ERROR",
                                    "message": "permission check failed for Get-ChildItem\ndetails",
                                }
                            },
                        },
                    }
                ),
                json.dumps(
                    {
                        "event": "result",
                        "result": {
                            "conversation_id": "conv-denied",
                            "status": "SUCCESS",
                            "response": "",
                            "denied_actions": [{"action": "command", "display_name": "Bash"}],
                        },
                    }
                ),
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    fake_script = _write_fake_agy(tmp_path / "fake_agy.py")

    def builder(_mode: AgentMode, _cid: str | None) -> list[str]:
        return [sys.executable, str(fake_script), "nolog", str(denied_fixture)]

    runner = AgentRunner(tmp_path, argv_builder=builder)
    frames, emit = _collect_frames()

    async def scenario() -> None:
        try:
            res = await runner.run(
                CommandMessage(
                    type="command",
                    task_id="a-denied",
                    mode="agent",
                    agent_mode="safe",
                    text="list files",
                ),
                emit,
            )
            assert res.denied_actions == ("Bash",)
        finally:
            runner.kill_active()

    asyncio.run(scenario())

    stderr_text = "".join(
        f["data"] for f in frames if f["type"] == "output_chunk" and f["stream"] == "stderr"
    )
    assert "[tool error] run_command: permission check failed" in stderr_text
    assert "Blocked in Safe mode (Bash requires permission)" in stderr_text
    assert frames[-1]["type"] == "done"


def _write_plan_fixture(
    path: Path, conversation_id: str = "conv-plan", response: str = "Inline plan reply\n"
) -> Path:
    path.write_text(
        "\n".join(
            [
                json.dumps({"event": "init", "conversation_id": conversation_id, "init": {}}),
                json.dumps(
                    {
                        "event": "result",
                        "result": {
                            "conversation_id": conversation_id,
                            "status": "SUCCESS",
                            "response": response,
                        },
                    }
                ),
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    return path


@pytest.mark.parametrize("artifact_name", ["implementation_plan.md", "login_plan.md"])
def test_agent_runner_attaches_plan_artifact_to_done(
    tmp_path: Path, monkeypatch, artifact_name: str
) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    fixture = _write_plan_fixture(tmp_path / "plan.ndjson")
    fake_script = _write_fake_agy(tmp_path / "fake_agy.py")

    brain_dir = tmp_path / "brain"
    conv_dir = brain_dir / "conv-plan"
    conv_dir.mkdir(parents=True)
    plan_file = conv_dir / artifact_name
    plan_file.write_text("# Plan\n\n1. Step one\n", encoding="utf-8")
    walkthrough_file = conv_dir / "walkthrough.md"
    walkthrough_file.write_text("# Walkthrough\n", encoding="utf-8")
    now = time.time()
    os.utime(plan_file, (now + 10, now + 10))
    os.utime(walkthrough_file, (now + 20, now + 20))

    runner = AgentRunner(
        tmp_path,
        argv_builder=lambda _m, _c: [sys.executable, str(fake_script), "nolog", str(fixture)],
        agy_brain_dir=brain_dir,
    )
    frames, emit = _collect_frames()

    async def scenario() -> None:
        try:
            await runner.run(
                CommandMessage(
                    type="command",
                    task_id="p-1",
                    mode="agent",
                    agent_mode="safe",
                    text="/plan add login",
                ),
                emit,
            )
        finally:
            runner.kill_active()

    asyncio.run(scenario())
    assert frames[-1]["type"] == "done"
    assert frames[-1]["plan_document"] == "# Plan\n\n1. Step one\n"


def test_agent_runner_plan_falls_back_to_inline_reply(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    fixture = _write_plan_fixture(tmp_path / "plan.ndjson")
    fake_script = _write_fake_agy(tmp_path / "fake_agy.py")

    brain_dir = tmp_path / "brain"
    conv_dir = brain_dir / "conv-plan"
    conv_dir.mkdir(parents=True)
    stale_plan = conv_dir / "implementation_plan.md"
    stale_plan.write_text("# Stale Plan\n", encoding="utf-8")
    stale_ts = time.time() - 3600
    os.utime(stale_plan, (stale_ts, stale_ts))

    def make_runner(target_brain: Path) -> AgentRunner:
        return AgentRunner(
            tmp_path,
            argv_builder=lambda _m, _c: [sys.executable, str(fake_script), "nolog", str(fixture)],
            agy_brain_dir=target_brain,
        )

    async def run_once(target_brain: Path, task_id: str) -> list[dict[str, Any]]:
        runner = make_runner(target_brain)
        frames, emit = _collect_frames()
        try:
            await runner.run(
                CommandMessage(
                    type="command",
                    task_id=task_id,
                    mode="agent",
                    agent_mode="safe",
                    text="/plan add login",
                ),
                emit,
            )
        finally:
            runner.kill_active()
        return frames

    stale_frames = asyncio.run(run_once(brain_dir, "p-stale"))
    assert stale_frames[-1]["plan_document"] == "Inline plan reply\n"

    missing_frames = asyncio.run(run_once(tmp_path / "missing-brain", "p-missing"))
    assert missing_frames[-1]["plan_document"] == "Inline plan reply\n"


def test_agent_runner_non_plan_turn_omits_plan_document(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    fixture = _write_plan_fixture(tmp_path / "plan.ndjson")
    fake_script = _write_fake_agy(tmp_path / "fake_agy.py")

    brain_dir = tmp_path / "brain"
    conv_dir = brain_dir / "conv-plan"
    conv_dir.mkdir(parents=True)
    plan_file = conv_dir / "implementation_plan.md"
    plan_file.write_text("# Plan\n", encoding="utf-8")
    future_ts = time.time() + 10
    os.utime(plan_file, (future_ts, future_ts))

    runner = AgentRunner(
        tmp_path,
        argv_builder=lambda _m, _c: [sys.executable, str(fake_script), "nolog", str(fixture)],
        agy_brain_dir=brain_dir,
    )
    frames, emit = _collect_frames()

    async def scenario() -> None:
        try:
            await runner.run(
                CommandMessage(
                    type="command",
                    task_id="p-non-plan",
                    mode="agent",
                    agent_mode="safe",
                    text="add login",
                ),
                emit,
            )
        finally:
            runner.kill_active()

    asyncio.run(scenario())
    assert frames[-1]["type"] == "done"
    assert "plan_document" not in frames[-1]


def test_plan_first_turn_keeps_slash_command_first(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    (tmp_path / "app.py").write_text("x = 1\n", encoding="utf-8")
    generate_context_map(tmp_path)

    fixture = _write_plan_fixture(tmp_path / "plan.ndjson")
    fake_script = _write_fake_agy(tmp_path / "fake_agy.py")
    stdin_log = tmp_path / "stdin.log"

    runner = AgentRunner(
        tmp_path,
        argv_builder=lambda _m, _c: [
            sys.executable,
            str(fake_script),
            str(stdin_log),
            str(fixture),
        ],
        agy_brain_dir=tmp_path / "brain",
    )
    _, emit = _collect_frames()

    async def scenario() -> None:
        try:
            await runner.run(
                CommandMessage(
                    type="command",
                    task_id="p-ctx",
                    mode="agent",
                    agent_mode="safe",
                    text="/plan add login",
                ),
                emit,
            )
        finally:
            runner.kill_active()

    asyncio.run(scenario())
    sent = json.loads(stdin_log.read_text(encoding="utf-8").splitlines()[0])
    content = sent["message"]["content"]
    assert content.startswith("/plan add login")
    assert "[Project files]" in content


def test_agent_runner_respawns_with_resume_when_model_or_orchestrator_changes(
    tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    (tmp_path / "app.py").write_text("x = 1\n", encoding="utf-8")
    generate_context_map(tmp_path)

    fake_script = _write_fake_agy(tmp_path / "fake_agy.py")
    stdin_log = tmp_path / "stdin_switch.log"
    spawns: list[tuple[AgentMode, str | None, str | None, str | None, OrchestratorConfig | None]] = []

    def builder(
        mode: AgentMode,
        cid: str | None,
        model: str | None,
        effort: str | None,
        orchestrator: OrchestratorConfig | None,
    ) -> list[str]:
        spawns.append((mode, cid, model, effort, orchestrator))
        return [
            sys.executable,
            str(fake_script),
            str(stdin_log),
            str(FIXTURES_DIR / "agy-sample-basic.ndjson"),
            str(FIXTURES_DIR / "agy-sample-tool-resume.ndjson"),
        ]

    runner = AgentRunner(tmp_path, argv_builder=builder)
    _, emit = _collect_frames()

    async def scenario() -> None:
        try:
            r1 = await runner.run(
                CommandMessage(
                    type="command",
                    task_id="m-1",
                    mode="agent",
                    agent_mode="safe",
                    text="first",
                    model="gemini-4-neon-medium",
                    effort="medium",
                ),
                emit,
            )
            cid = r1.conversation_id
            # Same model/effort reuses live process.
            await runner.run(
                CommandMessage(
                    type="command",
                    task_id="m-2",
                    mode="agent",
                    agent_mode="safe",
                    text="second",
                    conversation_id=cid,
                    model="gemini-4-neon-medium",
                    effort="medium",
                ),
                emit,
            )
            # Switching to Orchestrator respawns with --resume without re-injecting project files.
            await runner.run(
                CommandMessage(
                    type="command",
                    task_id="m-3",
                    mode="agent",
                    agent_mode="safe",
                    text="third",
                    conversation_id=cid,
                    model="gemini-pro-orchestrator",
                    orchestrator=OrchestratorConfig(
                        planner="Gemini 4 Neon (High)",
                        executor="Gemini 4 Hydrogen (Medium)",
                    ),
                ),
                emit,
            )
        finally:
            runner.kill_active()

    asyncio.run(scenario())

    assert len(spawns) == 2
    assert spawns[0][1:4] == (None, "gemini-4-neon-medium", "medium")
    assert spawns[1][1] == "0dd98e4d-9140-4106-9a63-a2106abc5b1f"
    assert spawns[1][2] == "gemini-pro-orchestrator"
    assert spawns[1][4] is not None and spawns[1][4].planner == "Gemini 4 Neon (High)"

    sent_lines = [json.loads(line) for line in stdin_log.read_text(encoding="utf-8").splitlines()]
    assert len(sent_lines) == 3
    assert "[Project files]" in sent_lines[0]["message"]["content"]
    assert sent_lines[1]["message"]["content"] == "second"
    assert sent_lines[2]["message"]["content"] == "third"


def test_turn1_preserves_any_leading_slash_command_and_captures_gardener_plan(
    tmp_path: Path, monkeypatch
) -> None:
    from bro_cli.runners.agent_runner import format_user_turn_ndjson, is_plan_command, is_slash_command

    assert is_slash_command("/gardener-plan refactor auth")
    assert is_slash_command("/my-skill check tests")
    assert not is_slash_command("please run /my-skill")
    assert is_plan_command("/gardener-plan add slash commands")
    assert is_plan_command("/planning add slash commands")
    assert is_plan_command("/the-gardener:gardener-plan add slash commands")

    payload = json.loads(
        format_user_turn_ndjson("/gardener-plan add slash commands", ["src/app.py"]).decode("utf-8")
    )
    content = payload["message"]["content"]
    assert content.startswith("/gardener-plan add slash commands\n\n[Project files]\n- src/app.py")

    custom_payload = json.loads(
        format_user_turn_ndjson("/quick-check src/app.py", ["src/app.py"]).decode("utf-8")
    )
    assert custom_payload["message"]["content"].startswith(
        "/quick-check src/app.py\n\n[Project files]\n- src/app.py"
    )

    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    brain_dir = tmp_path / "brain"
    conv_dir = brain_dir / "0dd98e4d-9140-4106-9a63-a2106abc5b1f"
    conv_dir.mkdir(parents=True)
    plan_file = conv_dir / "implementation_plan.md"
    plan_file.write_text("# Gardener Plan\n\n1. Step one\n", encoding="utf-8")

    fake_script = _write_fake_agy(tmp_path / "fake_agy.py")
    stdin_log = tmp_path / "stdin.log"
    spawns: list[tuple[AgentMode, str | None]] = []

    def builder(mode: AgentMode, cid: str | None) -> list[str]:
        spawns.append((mode, cid))
        return [
            sys.executable,
            str(fake_script),
            str(stdin_log),
            str(FIXTURES_DIR / "agy-sample-basic.ndjson"),
        ]

    runner = AgentRunner(tmp_path, argv_builder=builder, agy_brain_dir=brain_dir)
    frames, emit = _collect_frames()

    async def scenario() -> None:
        try:
            await runner.run(
                CommandMessage(
                    type="command",
                    task_id="gp-1",
                    mode="agent",
                    agent_mode="safe",
                    text="/gardener-plan add slash commands",
                ),
                emit,
            )
            # Dropping the idle process must force a respawn with --resume on the next turn.
            runner.invalidate_idle_process()
            await runner.run(
                CommandMessage(
                    type="command",
                    task_id="gp-2",
                    mode="agent",
                    agent_mode="safe",
                    text="/quick-check",
                    conversation_id="0dd98e4d-9140-4106-9a63-a2106abc5b1f",
                ),
                emit,
            )
        finally:
            runner.kill_active()

    asyncio.run(scenario())

    done_frames = [f for f in frames if f["type"] == "done"]
    assert done_frames[0]["plan_document"] == "# Gardener Plan\n\n1. Step one\n"
    assert len(spawns) == 2
    assert spawns[1] == ("safe", "0dd98e4d-9140-4106-9a63-a2106abc5b1f")


def test_agent_runner_captures_plan_revision_artifact(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    fixture = _write_plan_fixture(tmp_path / "plan.ndjson")
    fake_script = _write_fake_agy(tmp_path / "fake_agy.py")

    brain_dir = tmp_path / "brain"
    conv_dir = brain_dir / "conv-plan"
    conv_dir.mkdir(parents=True)
    plan_file = conv_dir / "delete_unrelated_files_plan.md"
    plan_file.write_text("# Revised Plan\n\n- tree/\n", encoding="utf-8")
    future_ts = time.time() + 10
    os.utime(plan_file, (future_ts, future_ts))

    runner = AgentRunner(
        tmp_path,
        argv_builder=lambda _m, _c: [sys.executable, str(fake_script), "nolog", str(fixture)],
        agy_brain_dir=brain_dir,
    )
    frames, emit = _collect_frames()

    async def scenario() -> None:
        try:
            await runner.run(
                CommandMessage(
                    type="command",
                    task_id="p-revise",
                    mode="agent",
                    agent_mode="safe",
                    text="revise the plan with a file tree",
                ),
                emit,
            )
        finally:
            runner.kill_active()

    asyncio.run(scenario())
    assert frames[-1]["type"] == "done"
    assert frames[-1]["plan_document"] == "# Revised Plan\n\n- tree/\n"


def test_compute_missing_response_tail_cases() -> None:
    full_code = "```javascript\nfor (let i = 0; i < 5; i++) {\n  console.log(i);\n}\n```"
    assert compute_missing_response_tail("", full_code) == full_code
    assert compute_missing_response_tail(full_code, full_code) is None
    assert (
        compute_missing_response_tail("```javascrip", full_code)
        == "t\nfor (let i = 0; i < 5; i++) {\n  console.log(i);\n}\n```"
    )
    assert compute_missing_response_tail("", "final answer", streamed_all="pre-tool text") == "final answer"
    assert compute_missing_response_tail("", "pre-tool text", streamed_all="pre-tool text\nmore") is None
    assert compute_missing_response_tail("completely different", full_code) is None


def test_agent_runner_recovers_truncated_stream_tail(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    full_code = "```javascript\nfor (let i = 0; i < 5; i++) {\n  console.log(i);\n}\n```"
    fixture = tmp_path / "truncated.ndjson"
    lines = [
        {"event": "init", "conversation_id": "conv-trunc", "init": {}},
        {
            "event": "step_update",
            "step_update": {
                "conversation_id": "conv-trunc",
                "step_index": 1,
                "state": "ACTIVE",
                "step_type": "agent_response",
                "text_delta": "```javascrip",
            },
        },
        {
            "event": "result",
            "result": {
                "conversation_id": "conv-trunc",
                "status": "SUCCESS",
                "response": full_code,
            },
        },
    ]
    fixture.write_text("\n".join(json.dumps(line) for line in lines) + "\n", encoding="utf-8")
    fake_script = _write_fake_agy(tmp_path / "fake_agy.py")

    runner = AgentRunner(
        tmp_path,
        argv_builder=lambda _m, _c: [sys.executable, str(fake_script), "nolog", str(fixture)],
    )
    frames, emit = _collect_frames()

    async def scenario() -> None:
        try:
            res = await runner.run(
                CommandMessage(
                    type="command",
                    task_id="trunc-1",
                    mode="agent",
                    agent_mode="safe",
                    text="make me a simple for loop",
                ),
                emit,
            )
            assert res.status == "SUCCESS"
        finally:
            runner.kill_active()

    asyncio.run(scenario())

    out = "".join(f["data"] for f in frames if f["type"] == "output_chunk" and f["stream"] == "agent")
    assert out == full_code
    assert frames[-1]["type"] == "done"


def test_parse_duration_seconds() -> None:
    assert parse_duration_seconds("5m") == 300.0
    assert parse_duration_seconds("90s") == 90.0
    assert parse_duration_seconds("1h") == 3600.0
    assert parse_duration_seconds("500ms") == 0.5
    assert parse_duration_seconds("12") == 12.0
    for bad in ("", "0s", "-5m", "forever"):
        with pytest.raises(ValueError):
            parse_duration_seconds(bad)


def test_agent_runner_wall_clock_timeout_kills_hung_process(
    tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    fake_script = _write_fake_agy(tmp_path / "fake_agy.py")
    runner = AgentRunner(
        tmp_path,
        turn_timeout_sec=0.3,
        argv_builder=lambda _m, _c: [sys.executable, str(fake_script), "hang"],
    )
    frames, emit = _collect_frames()

    async def scenario() -> Any:
        started = time.monotonic()
        res = await runner.run(
            CommandMessage(
                type="command",
                task_id="to-1",
                mode="agent",
                agent_mode="safe",
                text="hang forever",
            ),
            emit,
        )
        assert time.monotonic() - started < 3.0
        return res

    res = asyncio.run(scenario())
    assert res.status == "TIMEOUT"
    assert res.error and "timed out" in res.error
    assert runner._proc is None
    assert frames[-1]["type"] == "error"
    assert "timed out" in frames[-1]["message"]


def test_agent_runner_recovers_from_oversized_ndjson_line(
    tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    huge_script = tmp_path / "huge_agy.py"
    huge_script.write_text(
        f"import sys\nsys.stdin.readline()\nsys.stdout.write('x' * ({STREAM_LINE_LIMIT} + 256) + '\\n')\nsys.stdout.flush()\n",
        encoding="utf-8",
    )
    runner = AgentRunner(
        tmp_path,
        turn_timeout_sec=5.0,
        argv_builder=lambda _m, _c: [sys.executable, str(huge_script)],
    )
    frames, emit = _collect_frames()

    res = asyncio.run(
        runner.run(
            CommandMessage(
                type="command",
                task_id="ov-1",
                mode="agent",
                agent_mode="safe",
                text="emit huge line",
            ),
            emit,
        )
    )
    assert res.status == "ERROR"
    assert res.error and "maximum size limit" in res.error
    assert runner._proc is None
    assert frames[-1]["type"] == "error"
    assert "maximum size limit" in frames[-1]["message"]
