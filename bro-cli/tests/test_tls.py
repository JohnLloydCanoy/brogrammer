from __future__ import annotations

import json
import socket
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator
from typer.testing import CliRunner

from bro_cli.app import create_app
from bro_cli.cli import _daemon_start_cmd, build_uvicorn_config
from bro_cli.cli import app as cli_app
from bro_cli.services.discovery import build_discovery_beacon, sign_beacon_hmac
from bro_cli.services.pairing import (
    PairingInfo,
    PairingPinManager,
    format_pairing_notice,
    generate_api_key,
)
from bro_cli.services.tls import (
    format_short_fingerprint,
    is_valid_tls_fingerprint,
    load_or_create_host_tls,
)

REST_SCHEMA_PATH = Path(__file__).resolve().parents[2] / "shared" / "schemas" / "rest.schema.json"
runner = CliRunner()


def _validate_rest_def(def_name: str, payload: dict[str, object]) -> None:
    schema = json.loads(REST_SCHEMA_PATH.read_text(encoding="utf-8"))
    sub = {
        "$schema": schema["$schema"],
        "$defs": schema["$defs"],
        "$ref": f"#/$defs/{def_name}",
    }
    Draft202012Validator(sub).validate(payload)


def test_load_or_create_host_tls_persists_and_rotates(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))

    first = load_or_create_host_tls()
    assert first.cert_path.is_file()
    assert first.key_path.is_file()
    assert is_valid_tls_fingerprint(first.fingerprint_sha256)
    short = format_short_fingerprint(first.fingerprint_sha256)
    assert len(short) == 14 and short.count(":") == 2

    second = load_or_create_host_tls()
    assert second.fingerprint_sha256 == first.fingerprint_sha256

    rotated = load_or_create_host_tls(rotate=True)
    assert is_valid_tls_fingerprint(rotated.fingerprint_sha256)
    assert rotated.fingerprint_sha256 != first.fingerprint_sha256

    # Corrupt cert triggers regeneration instead of crashing.
    rotated.cert_path.write_text("not a cert", encoding="utf-8")
    recovered = load_or_create_host_tls()
    assert is_valid_tls_fingerprint(recovered.fingerprint_sha256)
    assert recovered.fingerprint_sha256 != rotated.fingerprint_sha256


def test_uvicorn_config_and_daemon_cmd_support_tls_and_opt_out() -> None:
    cfg = build_uvicorn_config(
        FastAPI(),
        "0.0.0.0",
        8765,
        ssl_certfile="/tmp/cert.pem",
        ssl_keyfile="/tmp/key.pem",
    )
    assert cfg.ssl_certfile == "/tmp/cert.pem"
    assert cfg.ssl_keyfile == "/tmp/key.pem"

    assert "--no-tls" not in _daemon_start_cmd(8765, None)
    assert "--no-tls" in _daemon_start_cmd(8765, None, no_tls=True)


def test_pairing_beacon_and_exchange_include_tls_fp(tmp_path: Path) -> None:
    key = generate_api_key()
    fp = "a1b2c3d4" * 8

    info = PairingInfo(ip="192.168.1.42", port=8765, key=key, tls_fp=fp)
    _validate_rest_def("PairingQR", info.to_dict())
    notice = format_pairing_notice(info, is_windows=False, encoding="ascii")
    assert "Pairing target: https://192.168.1.42:8765" in notice
    assert f"TLS Fingerprint (SHA-256): {format_short_fingerprint(fp)}" in notice

    with pytest.raises(ValueError):
        PairingInfo(ip="192.168.1.42", port=8765, key=key, tls_fp="bad-fp")

    beacon = build_discovery_beacon(
        api_key=key,
        host_id="host-1",
        host_name="Laptop",
        project_id="proj-1",
        project_name="brogrammer",
        ip="192.168.1.42",
        port=8765,
        session_boot_id="boot-1",
        ts=1700000000,
        tls_fp=fp,
    )
    _validate_rest_def("DiscoveryBeacon", beacon)
    assert beacon["tls_fp"] == fp
    assert beacon["auth_tag"] == sign_beacon_hmac(
        key,
        v=1,
        host_id="host-1",
        project_id="proj-1",
        ip="192.168.1.42",
        port=8765,
        session_boot_id="boot-1",
        ts=1700000000,
        tls_fp=fp,
    )

    pin_mgr = PairingPinManager(initial_pin="123456")
    fast_app = create_app(
        tmp_path,
        api_key=key,
        session_boot_id="boot-tls",
        pairing_pin_manager=pin_mgr,
        tls_fingerprint=fp,
    )
    with TestClient(fast_app) as client:
        res = client.post("/pair/exchange", json={"pin": "123456"})
        assert res.status_code == 200
        body = res.json()
        _validate_rest_def("PairExchangeResponse", body)
        assert body["tls_fp"] == fp


def test_background_start_no_tls_fallback(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    monkeypatch.chdir(tmp_path)

    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind(("127.0.0.1", 0))
        free_port = probe.getsockname()[1]

    result = runner.invoke(
        cli_app,
        ["start", "--background", "--no-tls", "--host", "127.0.0.1", "--port", str(free_port)],
    )
    try:
        assert result.exit_code == 0, result.output
        assert "Pairing target: http://127.0.0.1:" in result.output
        assert "Warning: --no-tls enabled" in result.output
    finally:
        stop_res = runner.invoke(cli_app, ["stop"])
        assert stop_res.exit_code == 0, stop_res.output
