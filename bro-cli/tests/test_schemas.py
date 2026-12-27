from __future__ import annotations

import json
import re
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator, ValidationError

SCHEMAS_DIR = Path(__file__).resolve().parents[2] / "shared" / "schemas"
FIXTURES_DIR = SCHEMAS_DIR / "fixtures"


def test_all_shared_schemas_conform_to_draft_2020_12() -> None:
    for name in ("rest.schema.json", "ws-client.schema.json", "ws-server.schema.json"):
        schema = json.loads((SCHEMAS_DIR / name).read_text(encoding="utf-8"))
        Draft202012Validator.check_schema(schema)


def test_protocol_samples_match_shared_schemas() -> None:
    rest_schema = json.loads((SCHEMAS_DIR / "rest.schema.json").read_text(encoding="utf-8"))
    client_schema = json.loads((SCHEMAS_DIR / "ws-client.schema.json").read_text(encoding="utf-8"))
    server_schema = json.loads((SCHEMAS_DIR / "ws-server.schema.json").read_text(encoding="utf-8"))
    samples = json.loads((FIXTURES_DIR / "protocol-samples.json").read_text(encoding="utf-8"))

    for def_name, payload in samples["rest"]["valid"].items():
        sub = {
            "$schema": rest_schema["$schema"],
            "$defs": rest_schema["$defs"],
            "$ref": f"#/$defs/{def_name}",
        }
        Draft202012Validator(sub).validate(payload)

    for def_name, payload in samples["rest"]["invalid"].items():
        sub = {
            "$schema": rest_schema["$schema"],
            "$defs": rest_schema["$defs"],
            "$ref": f"#/$defs/{def_name}",
        }
        with pytest.raises(ValidationError):
            Draft202012Validator(sub).validate(payload)

    client_validator = Draft202012Validator(client_schema)
    for msg in samples["ws_client"]["valid"]:
        client_validator.validate(msg)
    for msg in samples["ws_client"]["invalid"]:
        with pytest.raises(ValidationError):
            client_validator.validate(msg)

    server_validator = Draft202012Validator(server_schema)
    for msg in samples["ws_server"]["valid"]:
        server_validator.validate(msg)
    for msg in samples["ws_server"]["invalid"]:
        with pytest.raises(ValidationError):
            server_validator.validate(msg)


def test_command_text_max_length_is_16000_chars() -> None:
    client_schema = json.loads((SCHEMAS_DIR / "ws-client.schema.json").read_text(encoding="utf-8"))
    validator = Draft202012Validator(client_schema)
    base = {"type": "command", "task_id": "limit", "mode": "agent", "agent_mode": "safe"}
    validator.validate({**base, "text": "x" * 16000})
    with pytest.raises(ValidationError):
        validator.validate({**base, "text": "x" * 16001})


def test_command_model_effort_and_orchestrator_constraints() -> None:
    client_schema = json.loads((SCHEMAS_DIR / "ws-client.schema.json").read_text(encoding="utf-8"))
    validator = Draft202012Validator(client_schema)
    base = {
        "type": "command",
        "task_id": "opt",
        "mode": "agent",
        "agent_mode": "safe",
        "text": "check status",
    }

    for effort in ("none", "low", "medium", "high", "xhigh", "max"):
        validator.validate({**base, "effort": effort})

    validator.validate({**base, "model": "m" * 128})
    validator.validate({**base, "orchestrator": {"planner": "Gemini 4 Neon (Medium)"}})
    validator.validate({**base, "orchestrator": {"executor": "Gemini 4 Hydrogen (Medium)"}})
    validator.validate(
        {
            **base,
            "model": "gemini-pro-orchestrator",
            "orchestrator": {
                "planner": "Gemini 4 Neon (High)",
                "executor": "Gemini 4 Hydrogen (High)",
            },
        }
    )

    for invalid_payload in (
        {**base, "model": ""},
        {**base, "model": "m" * 129},
        {**base, "effort": "turbo"},
        {**base, "orchestrator": {}},
        {**base, "orchestrator": {"planner": ""}},
        {**base, "orchestrator": {"planner": "p" * 129}},
        {**base, "orchestrator": {"planner": "Gemini 4 Neon (Medium)", "extra": "x"}},
    ):
        with pytest.raises(ValidationError):
            validator.validate(invalid_payload)


def test_models_and_usage_response_edge_cases() -> None:
    rest_schema = json.loads((SCHEMAS_DIR / "rest.schema.json").read_text(encoding="utf-8"))
    models_validator = Draft202012Validator(
        {
            "$schema": rest_schema["$schema"],
            "$defs": rest_schema["$defs"],
            "$ref": "#/$defs/ModelsResponse",
        }
    )
    usage_validator = Draft202012Validator(
        {
            "$schema": rest_schema["$schema"],
            "$defs": rest_schema["$defs"],
            "$ref": "#/$defs/UsageResponse",
        }
    )

    models_validator.validate({"fetched_at": "2026-12-11T03:00:00Z", "models": []})
    usage_validator.validate(
        {
            "fetched_at": "2026-12-11T03:00:00Z",
            "buckets": [
                {
                    "group": "Gemini Models",
                    "five_hour": {"remaining_percent": 0, "reset_at": "2026-12-11T08:00:00Z"},
                    "weekly": {"remaining_percent": 100, "reset_at": None},
                },
                {
                    "group": "Claude and GPT models",
                    "five_hour": {"remaining_percent": 100},
                    "weekly": None,
                },
            ],
        }
    )

    with pytest.raises(ValidationError):
        models_validator.validate(
            {
                "fetched_at": "2026-12-11T03:00:00Z",
                "models": [{"id": "gemini-4-neon-medium"}],
            }
        )
    with pytest.raises(ValidationError):
        models_validator.validate(
            {
                "fetched_at": "2026-12-11T03:00:00Z",
                "models": [],
                "extra": True,
            }
        )

    for bad_percent in (-1, 101):
        with pytest.raises(ValidationError):
            usage_validator.validate(
                {
                    "fetched_at": "2026-12-11T03:00:00Z",
                    "buckets": [
                        {
                            "group": "Gemini Models",
                            "five_hour": {"remaining_percent": bad_percent},
                            "weekly": None,
                        }
                    ],
                }
            )
    with pytest.raises(ValidationError):
        usage_validator.validate(
            {
                "fetched_at": "2026-12-11T03:00:00Z",
                "buckets": [{"group": "Gemini Models", "five_hour": None, "weekly": None, "extra": 1}],
            }
        )


def test_agy_ndjson_fixtures_are_valid_and_sanitized() -> None:
    ndjson_files = sorted(FIXTURES_DIR.glob("agy-sample-*.ndjson"))
    assert len(ndjson_files) == 3
    sensitive_re = re.compile(r"Nitro|Bearer|AIza|C:\\\\Users")

    for path in ndjson_files:
        raw = path.read_text(encoding="utf-8")
        assert sensitive_re.search(raw) is None, f"Sensitive match in {path.name}"
        lines = [line for line in raw.splitlines() if line.strip()]
        assert lines
        for line in lines:
            parsed = json.loads(line)
            assert "event" in parsed


def test_command_conversation_id_constraints() -> None:
    client_schema = json.loads((SCHEMAS_DIR / "ws-client.schema.json").read_text(encoding="utf-8"))
    validator = Draft202012Validator(client_schema)
    base = {
        "type": "command",
        "task_id": "cid-check",
        "mode": "agent",
        "agent_mode": "safe",
        "text": "hello",
    }

    for valid_id in ("0dd98e4d-9140-4106-9a63-a2106a123456", "conv_1.2:3", "a" * 128):
        validator.validate({**base, "conversation_id": valid_id})

    for bad_id in ("", "..", "../etc", "--flag", "conv;ls", "conv id", ".hidden", "a" * 129):
        with pytest.raises(ValidationError):
            validator.validate({**base, "conversation_id": bad_id})
