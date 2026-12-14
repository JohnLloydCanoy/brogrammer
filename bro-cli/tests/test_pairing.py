from __future__ import annotations

import json
import socket
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator
from typer.testing import CliRunner

from bro_cli.cli import app
from bro_cli.services.daemon import log_file_path
from bro_cli.services.pairing import (
    FALLBACK_IP,
    PairingInfo,
    detect_lan_ip,
    format_pairing_notice,
    generate_api_key,
    pick_available_port,
    render_qr_text,
)
from bro_cli.services.state import read_runtime_info

runner = CliRunner()
REST_SCHEMA_PATH = Path(__file__).resolve().parents[2] / "shared" / "schemas" / "rest.schema.json"


def test_generate_api_key_is_256_bit_hex_and_unique() -> None:
    key1 = generate_api_key()
    key2 = generate_api_key()
    assert len(key1) == 64
    assert len(key2) == 64
    int(key1, 16)
    int(key2, 16)
    assert key1 != key2


def test_pairing_payload_matches_rest_schema() -> None:
    info = PairingInfo(ip="192.168.1.42", port=8765, key=generate_api_key())
    rest_schema = json.loads(REST_SCHEMA_PATH.read_text(encoding="utf-8"))
    sub = {
        "$schema": rest_schema["$schema"],
        "$defs": rest_schema["$defs"],
        "$ref": "#/$defs/PairingQR",
    }
    validator = Draft202012Validator(sub)
    validator.validate(info.to_dict())
    validator.validate(json.loads(info.to_json()))

    with pytest.raises(ValueError):
        PairingInfo(ip="192.168.1.42", port=70000, key=generate_api_key())
    with pytest.raises(ValueError):
        PairingInfo(ip="192.168.1.42", port=8765, key="too-short")


def test_detect_lan_ip_host_override() -> None:
    assert detect_lan_ip("  10.0.0.5  ") == "10.0.0.5"


def test_detect_lan_ip_udp_probe(monkeypatch) -> None:
    class FakeSocket:
        def __enter__(self) -> FakeSocket:
            return self

        def __exit__(self, *_args: object) -> None:
            return None

        def connect(self, _addr: tuple[str, int]) -> None:
            return None

        def getsockname(self) -> tuple[str, int]:
            return ("192.168.1.42", 54321)

    monkeypatch.setattr(socket, "socket", lambda *_a, **_kw: FakeSocket())
    assert detect_lan_ip() == "192.168.1.42"


def test_detect_lan_ip_offline_fallbacks(monkeypatch) -> None:
    class FailingSocket:
        def __enter__(self) -> FailingSocket:
            return self

        def __exit__(self, *_args: object) -> None:
            return None

        def connect(self, _addr: tuple[str, int]) -> None:
            raise OSError("network unreachable")

    monkeypatch.setattr(socket, "socket", lambda *_a, **_kw: FailingSocket())
    monkeypatch.setattr(socket, "gethostbyname", lambda _h: "192.168.0.99")
    assert detect_lan_ip() == "192.168.0.99"

    monkeypatch.setattr(socket, "gethostbyname", lambda _h: "127.0.0.1")
    assert detect_lan_ip() == FALLBACK_IP


def test_pick_available_port_increments_when_busy() -> None:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as occupied:
        occupied.bind(("127.0.0.1", 0))
        occupied.listen(1)
        busy_port = occupied.getsockname()[1]

        picked = pick_available_port(start_port=busy_port, max_attempts=20)
        assert picked > busy_port

        with pytest.raises(RuntimeError):
            pick_available_port(start_port=busy_port, max_attempts=1)

    with pytest.raises(ValueError):
        pick_available_port(start_port=0)


def test_render_qr_text_utf8_and_ascii_fallback() -> None:
    payload = PairingInfo(ip="192.168.1.42", port=8765, key=generate_api_key()).to_json()

    utf8_qr = render_qr_text(payload, encoding="utf-8")
    assert "\n" in utf8_qr
    assert any(ch in utf8_qr for ch in ("\u2588", "\u2580", "\u2584"))

    cp1252_qr = render_qr_text(payload, encoding="cp1252")
    cp1252_qr.encode("ascii")
    assert "##" in cp1252_qr

    ascii_qr = render_qr_text(payload, encoding="ascii")
    ascii_qr.encode("ascii")
    assert "##" in ascii_qr


def test_format_pairing_notice_hints_and_no_plaintext_key() -> None:
    key = generate_api_key()
    info = PairingInfo(ip="127.0.0.1", port=8765, key=key)

    win_notice = format_pairing_notice(info, is_windows=True, encoding="ascii")
    assert "http://127.0.0.1:8765" in win_notice
    assert "same Wi-Fi" in win_notice
    assert "Windows Firewall" in win_notice
    assert "--host <LAN-IP>" in win_notice
    assert key not in win_notice

    unix_notice = format_pairing_notice(
        PairingInfo(ip="192.168.1.10", port=8765, key=key),
        is_windows=False,
        encoding="ascii",
    )
    assert "Windows Firewall" not in unix_notice
    assert "--host <LAN-IP>" not in unix_notice


def test_background_start_renders_qr_without_key_leakage(
    tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    monkeypatch.chdir(tmp_path)

    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind(("127.0.0.1", 0))
        free_port = probe.getsockname()[1]

    result = runner.invoke(
        app,
        ["start", "--background", "--host", "127.0.0.1", "--port", str(free_port)],
    )
    try:
        assert result.exit_code == 0, result.output
        assert "Pairing target: http://127.0.0.1:" in result.output
        assert "same Wi-Fi" in result.output

        runtime = read_runtime_info(tmp_path)
        assert runtime is not None
        assert runtime["host"] == "127.0.0.1"
        assert runtime["port"] >= free_port
        assert "key" not in runtime

        daemon_log = log_file_path(tmp_path).read_text(encoding="utf-8")
        assert "Pairing target:" not in daemon_log
        assert "key" not in daemon_log.lower()
    finally:
        stop_res = runner.invoke(app, ["stop"])
        assert stop_res.exit_code == 0, stop_res.output
