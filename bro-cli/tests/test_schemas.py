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


def test_command_text_max_length_is_4000_chars() -> None:
    client_schema = json.loads((SCHEMAS_DIR / "ws-client.schema.json").read_text(encoding="utf-8"))
    validator = Draft202012Validator(client_schema)
    base = {"type": "command", "task_id": "limit", "mode": "agent", "agent_mode": "safe"}
    validator.validate({**base, "text": "x" * 4000})
    with pytest.raises(ValidationError):
        validator.validate({**base, "text": "x" * 4001})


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
