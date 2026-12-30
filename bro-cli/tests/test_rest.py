from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from bro_cli.api.auth import AuthRateLimiter, extract_bearer_token, verify_bearer_token
from bro_cli.app import create_app
from bro_cli.services.agy_info import AgyInfoError, AgyInfoService
from bro_cli.services.pairing import generate_api_key
from bro_cli.services.state import (
    SESSIONS_FILE_NAME,
    context_map_path,
    init_global_state,
    load_sessions,
    upsert_session,
)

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
    client = TestClient(
        create_app(
            tmp_path,
            api_key=key,
            auth_rate_limiter=AuthRateLimiter(max_failures=100),
        )
    )

    endpoints = [
        ("GET", "/health"),
        ("POST", "/pair/verify"),
        ("GET", "/sessions"),
        ("GET", "/terminals"),
        ("GET", "/context-map"),
        ("GET", "/file?path=hello.py"),
        ("GET", "/models"),
        ("GET", "/usage"),
        ("GET", "/commands"),
        ("POST", "/skills"),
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
        sep = "&" if "?" in path else "?"
        assert client.request(method, f"{path}{sep}key={key}").status_code == 401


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
    assert isinstance(verify_body.get("host_id"), str) and verify_body["host_id"]
    assert isinstance(verify_body.get("project_id"), str) and verify_body["project_id"]
    assert verify_body["session_boot_id"] == "boot-test-1"
    assert len(verify_body["sessions"]) == 1
    assert verify_body["sessions"][0]["conversation_id"] == "conv-abc"

    terminals = client.get("/terminals", headers=headers)
    assert terminals.status_code == 200
    terminals_body = terminals.json()
    _validate_rest_def("TerminalsResponse", terminals_body)
    assert terminals_body == {"terminals": []}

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

    # Corrupted context-map.json regenerates cleanly without 500 error.
    context_map_path(tmp_path).write_text("{corrupt-json", encoding="utf-8")
    repaired = client.get("/context-map", headers=headers)
    assert repaired.status_code == 200
    repaired_body = repaired.json()
    _validate_rest_def("ContextMapResponse", repaired_body)
    assert "hello.py" in repaired_body["files"]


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
    assert failing_client.get("/usage?provider=agy", headers=headers).status_code == 503
    for non_agy in ("claude", "codex", "shell"):
        empty_usage = failing_client.get(f"/usage?provider={non_agy}", headers=headers)
        assert empty_usage.status_code == 200
        body = empty_usage.json()
        _validate_rest_def("UsageResponse", body)
        assert body["buckets"] == []


def test_sessions_and_pair_verify_prune_expired_conversations(
    tmp_path: Path, monkeypatch
) -> None:
    bro_home = tmp_path / "bro_home"
    monkeypatch.setenv("BROGRAMMER_HOME", str(bro_home))
    init_global_state()

    now = datetime.now(UTC)
    ts_30h = (now - timedelta(hours=30)).isoformat().replace("+00:00", "Z")
    ts_3h = (now - timedelta(hours=3)).isoformat().replace("+00:00", "Z")
    ts_10m = (now - timedelta(minutes=10)).isoformat().replace("+00:00", "Z")

    sessions_path = bro_home / SESSIONS_FILE_NAME
    sessions_path.write_text(
        json.dumps(
            {
                "projects": {
                    str(tmp_path.resolve()): [
                        {"conversation_id": "conv-30h", "created_at": ts_30h, "updated_at": ts_30h},
                        {"conversation_id": "conv-3h", "created_at": ts_30h, "updated_at": ts_3h},
                        {"conversation_id": "conv-10m", "created_at": ts_10m, "updated_at": ts_10m},
                    ]
                }
            },
            indent=2,
        ),
        encoding="utf-8",
    )

    key = generate_api_key()
    headers = {"Authorization": f"Bearer {key}"}
    client = TestClient(create_app(tmp_path, api_key=key, session_boot_id="boot-prune-1"))

    # max_age_hours=0 keeps all records without pruning disk.
    no_prune = client.get("/sessions?max_age_hours=0", headers=headers)
    assert no_prune.status_code == 200
    _validate_rest_def("SessionsResponse", no_prune.json())
    assert [s["conversation_id"] for s in no_prune.json()["sessions"]] == [
        "conv-30h",
        "conv-3h",
        "conv-10m",
    ]

    # Default /pair/verify prunes >24h entries while keeping valid schema.
    verify = client.post("/pair/verify", headers=headers)
    assert verify.status_code == 200
    verify_body = verify.json()
    _validate_rest_def("PairVerifyResponse", verify_body)
    assert [s["conversation_id"] for s in verify_body["sessions"]] == ["conv-3h", "conv-10m"]

    # Custom ?max_age_hours=2 prunes the 3h session too and persists to sessions.json.
    custom = client.get("/sessions?max_age_hours=2", headers=headers)
    assert custom.status_code == 200
    _validate_rest_def("SessionsResponse", custom.json())
    assert [s["conversation_id"] for s in custom.json()["sessions"]] == ["conv-10m"]
    assert [s["conversation_id"] for s in load_sessions(tmp_path)] == ["conv-10m"]

    assert client.get("/sessions?max_age_hours=-1", headers=headers).status_code == 422
    assert client.post("/pair/verify?max_age_hours=9000", headers=headers).status_code == 422


def test_pair_exchange_pin_flow_and_rate_limits(tmp_path: Path, monkeypatch) -> None:
    from bro_cli.services.pairing import PairingPinManager

    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    key = generate_api_key()
    now_box = [100.0]
    pin_manager = PairingPinManager(
        ttl_sec=300.0,
        max_attempts_per_ip=5,
        max_global_attempts=15,
        clock=lambda: now_box[0],
        initial_pin="482917",
    )
    client = TestClient(
        create_app(
            tmp_path,
            api_key=key,
            session_boot_id="boot-pin-1",
            pairing_pin_manager=pin_manager,
        )
    )

    # Validation rejects non-6-digit PINs.
    assert client.post("/pair/exchange", json={"pin": "12345"}).status_code == 422

    # 4 invalid tries return 403; 5th returns 429 and locks that client IP.
    for _ in range(4):
        assert client.post("/pair/exchange", json={"pin": "000000"}).status_code == 403
    assert client.post("/pair/exchange", json={"pin": "000000"}).status_code == 429
    assert client.post("/pair/exchange", json={"pin": "482917"}).status_code == 429

    # Fresh manager verifies happy path + single-use 410 on replay.
    ok_manager = PairingPinManager(initial_pin="654321", clock=lambda: now_box[0])
    ok_client = TestClient(
        create_app(
            tmp_path,
            api_key=key,
            session_boot_id="boot-pin-2",
            pairing_pin_manager=ok_manager,
        )
    )
    ok_resp = ok_client.post("/pair/exchange", json={"pin": "654321", "device_name": "Pixel 9"})
    assert ok_resp.status_code == 200
    body = ok_resp.json()
    _validate_rest_def("PairExchangeResponse", body)
    assert body["key"] == key
    assert body["project_name"] == tmp_path.name
    assert body["session_boot_id"] == "boot-pin-2"
    assert isinstance(body["host_id"], str) and body["host_id"]
    assert isinstance(body["project_id"], str) and body["project_id"]

    # Reusing a consumed PIN returns 410.
    assert ok_client.post("/pair/exchange", json={"pin": "654321"}).status_code == 410

    # Expired PIN returns 410.
    exp_manager = PairingPinManager(ttl_sec=10.0, initial_pin="111222", clock=lambda: now_box[0])
    exp_client = TestClient(
        create_app(tmp_path, api_key=key, pairing_pin_manager=exp_manager)
    )
    now_box[0] += 11.0
    assert exp_client.post("/pair/exchange", json={"pin": "111222"}).status_code == 410

    # Disabled PIN pairing returns 410.
    disabled_client = TestClient(create_app(tmp_path, api_key=key))
    assert disabled_client.post("/pair/exchange", json={"pin": "111222"}).status_code == 410


def test_rest_auth_rate_limiter_throttles_resets_and_recovers(
    tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    now_box = [100.0]
    limiter = AuthRateLimiter(max_failures=3, window_sec=30.0, clock=lambda: now_box[0])
    key = generate_api_key()
    client = TestClient(create_app(tmp_path, api_key=key, auth_rate_limiter=limiter))

    # Valid auth before lockout clears prior failures.
    assert client.get("/health", headers={"Authorization": "Bearer wrong"}).status_code == 401
    assert client.get("/health", headers={"Authorization": f"Bearer {key}"}).status_code == 200

    # Failures 1..2 return 401; 3rd triggers 429 lockout even for valid tokens.
    assert client.get("/health", headers={"Authorization": "Bearer wrong"}).status_code == 401
    assert client.get("/health", headers={"Authorization": "Bearer wrong"}).status_code == 401
    locked = client.get("/health", headers={"Authorization": "Bearer wrong"})
    assert locked.status_code == 429
    assert locked.headers["Retry-After"] == "30"
    assert client.get("/health", headers={"Authorization": f"Bearer {key}"}).status_code == 429

    # Advancing past the sliding window unlocks the client IP.
    now_box[0] += 30.1
    assert client.get("/health", headers={"Authorization": f"Bearer {key}"}).status_code == 200


def test_http_request_body_size_cap_rejects_oversized_and_chunked(
    tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    key = generate_api_key()
    headers = {"Authorization": f"Bearer {key}"}
    client = TestClient(create_app(tmp_path, api_key=key, max_http_body_bytes=64))

    # Small valid request passes through middleware.
    assert client.post("/pair/verify", headers=headers, json={}).status_code == 200

    # Oversized body with Content-Length header is rejected with 413.
    big = json.dumps({"pin": "123456", "device_name": "x" * 100})
    resp = client.post(
        "/pair/exchange",
        content=big.encode("utf-8"),
        headers={"Content-Type": "application/json"},
    )
    assert resp.status_code == 413
    assert "too large" in resp.json()["detail"].lower()

    # Chunked streamed body without Content-Length is also rejected with 413.
    def _chunk_stream():
        yield b'{"pin":"123456","device_name":"'
        yield b"a" * 40
        yield b"b" * 40
        yield b'"}'

    chunked_resp = client.post(
        "/pair/exchange",
        content=_chunk_stream(),
        headers={"Content-Type": "application/json"},
    )
    assert chunked_resp.status_code == 413
    assert "too large" in chunked_resp.json()["detail"].lower()


def test_file_endpoint_reads_text_files_and_validates_schema(
    tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    (tmp_path / "docs").mkdir()
    (tmp_path / "docs" / "README.md").write_text(
        "# Hello\n\n**World**\n", encoding="utf-8", newline="\n"
    )
    (tmp_path / "logo.svg").write_text(
        '<svg viewBox="0 0 24 24"></svg>', encoding="utf-8", newline="\n"
    )
    (tmp_path / "index.ts").write_text(
        "export const x = 1;\n", encoding="utf-8", newline="\n"
    )
    (tmp_path / ".env.example").write_text(
        "API_KEY=changeme\n", encoding="utf-8", newline="\n"
    )

    key = generate_api_key()
    headers = {"Authorization": f"Bearer {key}"}
    client = TestClient(create_app(tmp_path, api_key=key))

    expected_cases = [
        ("docs/README.md", "text/markdown", "# Hello\n\n**World**\n"),
        ("logo.svg", "image/svg+xml", '<svg viewBox="0 0 24 24"></svg>'),
        ("index.ts", "text/typescript", "export const x = 1;\n"),
        (".env.example", "text/plain", "API_KEY=changeme\n"),
    ]
    for rel_path, mime_type, content in expected_cases:
        resp = client.get("/file", params={"path": rel_path}, headers=headers)
        assert resp.status_code == 200
        assert resp.headers.get("Cache-Control") == "no-store"
        body = resp.json()
        _validate_rest_def("FileContentResponse", body)
        assert body["path"] == rel_path
        assert body["mime_type"] == mime_type
        assert body["content"] == content
        assert body["size_bytes"] == len(content.encode("utf-8"))


def test_file_endpoint_enforces_security_size_and_binary_guards(
    tmp_path: Path, monkeypatch
) -> None:
    import subprocess

    from bro_cli.services.file_reader import MAX_FILE_READ_BYTES, FileReadError, read_project_file

    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    repo = tmp_path / "repo"
    repo.mkdir()
    outside = tmp_path / "outside.txt"
    outside.write_text("outside secret\n", encoding="utf-8")

    (repo / "sub").mkdir()
    (repo / ".git").mkdir()
    (repo / ".git" / "config").write_text("[core]\n", encoding="utf-8")
    (repo / ".brogrammer").mkdir()
    (repo / ".brogrammer" / "context-map.json").write_text("{}\n", encoding="utf-8")
    (repo / ".env").write_text("SECRET=1\n", encoding="utf-8")
    (repo / ".env.local").write_text("SECRET=2\n", encoding="utf-8")
    (repo / "server.key").write_text("KEY\n", encoding="utf-8")
    (repo / "cert.pem").write_text("PEM\n", encoding="utf-8")
    (repo / "id_rsa").write_text("RSA\n", encoding="utf-8")
    (repo / ".gitignore").write_text("ignored.log\n", encoding="utf-8")
    (repo / "ignored.log").write_text("ignored\n", encoding="utf-8")
    (repo / "big.txt").write_bytes(b"a" * (MAX_FILE_READ_BYTES + 1))
    (repo / "bin.dat").write_bytes(b"abc\x00def")
    (repo / "bad_utf8.txt").write_bytes(b"\xff\xfe\xfd")

    subprocess.run(["git", "init", "-q"], cwd=repo, check=True)

    key = generate_api_key()
    headers = {"Authorization": f"Bearer {key}"}
    client = TestClient(create_app(repo, api_key=key))

    for bad_path in ("../outside.txt", "/etc/passwd", "C:/Windows/win.ini", "a\x00b", "   "):
        resp = client.get("/file", params={"path": bad_path}, headers=headers)
        assert resp.status_code == 400, f"Expected 400 for {bad_path!r}, got {resp.status_code}"

    assert client.get("/file", params={"path": ""}, headers=headers).status_code == 422

    for blocked in (
        ".git/config",
        ".brogrammer/context-map.json",
        ".env",
        ".env.local",
        "server.key",
        "cert.pem",
        "id_rsa",
        "ignored.log",
    ):
        resp = client.get("/file", params={"path": blocked}, headers=headers)
        assert resp.status_code == 403, f"Expected 403 for {blocked!r}, got {resp.status_code}"
        assert resp.headers.get("Cache-Control") == "no-store"

    assert client.get("/file", params={"path": "missing.txt"}, headers=headers).status_code == 404
    assert client.get("/file", params={"path": "sub"}, headers=headers).status_code == 404
    assert client.get("/file", params={"path": "big.txt"}, headers=headers).status_code == 413
    assert client.get("/file", params={"path": "bin.dat"}, headers=headers).status_code == 415
    assert client.get("/file", params={"path": "bad_utf8.txt"}, headers=headers).status_code == 415

    # Verify symlink containment (using monkeypatched resolve if OS denies symlink creation).
    fake_link = repo / "escape_link.txt"
    fake_link.write_text("placeholder\n", encoding="utf-8")
    real_resolve = Path.resolve

    def _patched_resolve(self: Path, strict: bool = False) -> Path:
        if self == fake_link:
            return real_resolve(outside, strict=strict)
        return real_resolve(self, strict=strict)

    monkeypatch.setattr(Path, "resolve", _patched_resolve)
    try:
        read_project_file(repo, "escape_link.txt")
        raise AssertionError("Expected FileReadError for outside symlink target")
    except FileReadError as exc:
        assert exc.status_code == 403

    def _patched_env_resolve(self: Path, strict: bool = False) -> Path:
        if self == fake_link:
            return real_resolve(repo / ".env", strict=strict)
        return real_resolve(self, strict=strict)

    monkeypatch.setattr(Path, "resolve", _patched_env_resolve)
    try:
        read_project_file(repo, "escape_link.txt")
        raise AssertionError("Expected FileReadError for symlink targeting .env")
    except FileReadError as exc:
        assert exc.status_code == 403


def test_file_endpoint_supports_allowlisted_base64_images_only(
    tmp_path: Path, monkeypatch: Any
) -> None:
    import base64
    import subprocess

    from bro_cli.services.file_reader import MAX_IMAGE_READ_BYTES

    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    repo = tmp_path / "repo"
    repo.mkdir()
    (repo / ".gitignore").write_text("secret.png\n", encoding="utf-8")
    png_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDRfake"
    (repo / "logo.png").write_bytes(png_bytes)
    (repo / "secret.png").write_bytes(png_bytes)
    (repo / "bin.dat").write_bytes(b"\x00\x01\x02\x03")
    (repo / "huge.png").write_bytes(b"x" * (MAX_IMAGE_READ_BYTES + 1))

    subprocess.run(["git", "init", "-q"], cwd=repo, check=True)
    key = generate_api_key()
    headers = {"Authorization": f"Bearer {key}"}
    client = TestClient(create_app(repo, api_key=key))

    # Default allow_images=False rejects binary PNG with 415.
    assert client.get("/file", params={"path": "logo.png"}, headers=headers).status_code == 415

    # Opt-in allow_images=True serves allowlisted raster image as base64.
    resp = client.get(
        "/file",
        params={"path": "logo.png", "allow_images": "true"},
        headers=headers,
    )
    assert resp.status_code == 200
    assert resp.headers.get("Cache-Control") == "no-store"
    body = resp.json()
    _validate_rest_def("FileContentResponse", body)
    assert body["path"] == "logo.png"
    assert body["mime_type"] == "image/png"
    assert body["encoding"] == "base64"
    assert body["size_bytes"] == len(png_bytes)
    assert base64.b64decode(body["content"]) == png_bytes

    # Non-image binary files remain blocked even with allow_images=true.
    assert (
        client.get(
            "/file", params={"path": "bin.dat", "allow_images": "true"}, headers=headers
        ).status_code
        == 415
    )
    # .gitignore, traversal, and size caps still apply.
    assert (
        client.get(
            "/file", params={"path": "secret.png", "allow_images": "true"}, headers=headers
        ).status_code
        == 403
    )
    assert (
        client.get(
            "/file", params={"path": "../logo.png", "allow_images": "true"}, headers=headers
        ).status_code
        == 400
    )
    assert (
        client.get(
            "/file", params={"path": "huge.png", "allow_images": "true"}, headers=headers
        ).status_code
        == 413
    )
