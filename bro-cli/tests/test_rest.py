from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from bro_cli.agy_info import AgyInfoError, AgyInfoService
from bro_cli.auth import extract_bearer_token, verify_bearer_token
from bro_cli.pairing import generate_api_key
from bro_cli.server import create_app
from bro_cli.state import context_map_path, upsert_session

REST_SCHEMA_PATH = Path(__file__).resolve().parents[2] / "shared" / "schemas" / "rest.schema.json"


def _validate_rest_def(def_name: str, payload: dict[str, Any]) -> None:
    rest_schema = json.loads(REST_SCHEMA_PATH.read_text(encoding="utf-8"))
    sub = {
        "$schema": rest_schema["$schema"],
        "$defs": rest_schema["$defs"],
        "$ref": f"#/$defs/{def_name}",
    }
    Draft202012Validator(sub).validate(payload)


def test_bearer_auth_helpers() -> None:
    key = generate_api_key()
    assert extract_bearer_token(f"Bearer {key}") == key
    assert extract_bearer_token(f"bearer {key}") == key
    assert extract_bearer_token(f"Basic {key}") is None
    assert extract_bearer_token("Bearer") is None
    assert extract_bearer_token(None) is None

    assert verify_bearer_token(f"Bearer {key}", key)
    assert not verify_bearer_token("Bearer wrong", key)
    assert not verify_bearer_token(None, key)


def test_all_rest_endpoints_reject_missing_wrong_or_query_auth(
    tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    key = generate_api_key()
    client = TestClient(create_app(tmp_path, api_key=key))

    endpoints = [
        ("GET", "/health"),
        ("POST", "/pair/verify"),
        ("GET", "/sessions"),
        ("GET", "/context-map"),
        ("GET", "/models"),
        ("GET", "/usage"),
    ]
    for method, path in endpoints:
        assert client.request(method, path).status_code == 401
        assert (
            client.request(method, path, headers={"Authorization": "Bearer wrong"}).status_code
            == 401
        )
        assert (
            client.request(method, path, headers={"Authorization": f"Basic {key}"}).status_code
            == 401
        )
        assert client.request(method, f"{path}?key={key}").status_code == 401


def test_rest_endpoints_return_schema_valid_payloads(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    (tmp_path / "hello.py").write_text("x = 1\n", encoding="utf-8")
    upsert_session(tmp_path, "conv-abc", last_prompt="run pytest")

    key = generate_api_key()
    headers = {"Authorization": f"Bearer {key}"}
    client = TestClient(create_app(tmp_path, api_key=key, session_boot_id="boot-test-1"))

    health = client.get("/health", headers=headers)
    assert health.status_code == 200
    health_body = health.json()
    _validate_rest_def("HealthResponse", health_body)
    assert health_body == {"status": "ok", "session_boot_id": "boot-test-1"}

    verify = client.post("/pair/verify", headers=headers)
    assert verify.status_code == 200
    verify_body = verify.json()
    _validate_rest_def("PairVerifyResponse", verify_body)
    assert verify_body["project_name"] == tmp_path.name
    assert verify_body["session_boot_id"] == "boot-test-1"
    assert len(verify_body["sessions"]) == 1
    assert verify_body["sessions"][0]["conversation_id"] == "conv-abc"

    sessions = client.get("/sessions", headers=headers)
    assert sessions.status_code == 200
    sessions_body = sessions.json()
    _validate_rest_def("SessionsResponse", sessions_body)
    assert sessions_body["sessions"][0]["last_prompt"] == "run pytest"

    # Also verifies regeneration when context-map.json does not yet exist.
    assert not context_map_path(tmp_path).exists()
    ctx = client.get("/context-map", headers=headers)
    assert ctx.status_code == 200
    ctx_body = ctx.json()
    _validate_rest_def("ContextMapResponse", ctx_body)
    assert "hello.py" in ctx_body["files"]
    assert context_map_path(tmp_path).exists()


def test_models_and_usage_rest_endpoints_schema_and_error_handling(
    tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    calls: list[list[str]] = []

    async def fake_run(argv: list[str], _timeout: float) -> tuple[int, str, str]:
        calls.append(argv)
        if argv[1] == "models":
            return (
                0,
                "Fetching available models...\n"
                "gemini-4-neon-medium\tGemini 4 Neon (Medium)\n"
                "gemini-pro-orchestrator\tOrchestrator (Carbon)\n",
                "",
            )
        return (
            0,
            "Gemini Models\tFive Hour Limit Remaining\t48%\t2026-12-11T04:36:37Z\n"
            "Gemini Models\tWeekly Limit Remaining\t49%\t2026-12-13T08:14:22Z\n"
            "Claude and GPT models\tFive Hour Limit Remaining\t100%\t\n"
            "Claude and GPT models\tWeekly Limit Remaining\t55%\t2026-12-17T03:27:23Z\n",
            "",
        )

    key = generate_api_key()
    headers = {"Authorization": f"Bearer {key}"}
    client = TestClient(
        create_app(tmp_path, api_key=key, agy_info=AgyInfoService(run_cmd=fake_run))
    )

    models_resp = client.get("/models", headers=headers)
    assert models_resp.status_code == 200
    _validate_rest_def("ModelsResponse", models_resp.json())
    assert len(models_resp.json()["models"]) == 2

    # Cached response avoids re-invoking agy; refresh=true forces a fresh query.
    assert client.get("/models", headers=headers).status_code == 200
    assert len(calls) == 1
    assert client.get("/models?refresh=true", headers=headers).status_code == 200
    assert len(calls) == 2

    usage_resp = client.get("/usage", headers=headers)
    assert usage_resp.status_code == 200
    usage_body = usage_resp.json()
    _validate_rest_def("UsageResponse", usage_body)
    assert usage_body["buckets"][1]["five_hour"] == {"remaining_percent": 100, "reset_at": None}

    async def failing_run(argv: list[str], _timeout: float) -> tuple[int, str, str]:
        raise AgyInfoError(f"{argv[1]} unavailable")

    failing_client = TestClient(
        create_app(tmp_path, api_key=key, agy_info=AgyInfoService(run_cmd=failing_run))
    )
    assert failing_client.get("/models", headers=headers).status_code == 503
    assert failing_client.get("/usage", headers=headers).status_code == 503
