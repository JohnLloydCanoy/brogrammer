from __future__ import annotations

import base64
import json
import re
import socket
from pathlib import Path
from types import SimpleNamespace

import pytest
from jsonschema import Draft202012Validator
from typer.testing import CliRunner

from bro_cli.cli import app
from bro_cli.services import pairing
from bro_cli.services.daemon import log_file_path
from bro_cli.services.pairing import (
    DEFAULT_FIREWALL_PROFILE,
    DISCOVERY_FIREWALL_RULE_NAME,
    FALLBACK_IP,
    FIREWALL_RULE_NAME,
    PairingInfo,
    PairingPinManager,
    apply_windows_firewall_rule,
    build_windows_firewall_command,
    check_windows_firewall_hint,
    detect_lan_ip,
    format_pairing_notice,
    generate_api_key,
    is_rfc1918_private_ip,
    pick_available_port,
    render_qr_text,
    select_best_lan_ips,
    subnet_broadcast_address,
)
from bro_cli.services.state import load_or_create_host_key, read_runtime_info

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
        assert "Pairing target: https://127.0.0.1:" in result.output
        assert "TLS Fingerprint (SHA-256):" in result.output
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


def test_pairing_info_ips_schema_and_omits_empty() -> None:
    key = generate_api_key()
    single = PairingInfo(ip="192.168.1.42", port=8765, key=key)
    assert "ips" not in single.to_dict()

    multi = PairingInfo(ip="192.168.1.42", port=8765, key=key, ips=("10.0.0.5",))
    rest_schema = json.loads(REST_SCHEMA_PATH.read_text(encoding="utf-8"))
    sub = {
        "$schema": rest_schema["$schema"],
        "$defs": rest_schema["$defs"],
        "$ref": "#/$defs/PairingQR",
    }
    Draft202012Validator(sub).validate(multi.to_dict())

    with pytest.raises(ValueError):
        PairingInfo(
            ip="192.168.1.42",
            port=8765,
            key=key,
            ips=("10.0.0.1", "10.0.0.2", "10.0.0.3", "10.0.0.4", "10.0.0.5"),
        )


def test_select_best_lan_ips_prefers_physical_rfc1918_over_virtual(monkeypatch) -> None:
    from types import SimpleNamespace

    monkeypatch.setattr(
        "bro_cli.services.pairing.detect_lan_ip",
        lambda *_a, **_kw: "172.20.10.1",
    )
    if_addrs = {
        "vEthernet (WSL)": [SimpleNamespace(family=socket.AF_INET, address="172.20.10.1")],
        "Wi-Fi": [SimpleNamespace(family=socket.AF_INET, address="192.168.1.53")],
        "Ethernet": [SimpleNamespace(family=socket.AF_INET, address="10.0.0.8")],
        "DownAdapter": [SimpleNamespace(family=socket.AF_INET, address="192.168.50.10")],
    }
    if_stats = {
        "vEthernet (WSL)": SimpleNamespace(isup=True),
        "Wi-Fi": SimpleNamespace(isup=True),
        "Ethernet": SimpleNamespace(isup=True),
        "DownAdapter": SimpleNamespace(isup=False),
    }

    primary, fallbacks = select_best_lan_ips(if_addrs=if_addrs, if_stats=if_stats)
    assert primary == "192.168.1.53"
    assert fallbacks == ("10.0.0.8", "172.20.10.1")


def test_load_or_create_host_key_persists_and_rotates(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))
    first = load_or_create_host_key()
    second = load_or_create_host_key()
    assert len(first) == 64
    assert first == second

    rotated = load_or_create_host_key(rotate=True)
    assert len(rotated) == 64
    assert rotated != first
    assert load_or_create_host_key() == rotated


def test_check_windows_firewall_hint_handles_allow_missing_and_error() -> None:
    from types import SimpleNamespace

    allow_hint = check_windows_firewall_hint(
        8765,
        run_cmd=lambda *_a, **_kw: SimpleNamespace(
            returncode=0,
            stdout="Rule Name: Brogrammer\nEnabled: Yes\nDirection: In\nAction: Allow\nLocalPort: 8765\n",
        ),
    )
    assert "inbound allow rule detected" in allow_hint

    missing_hint = check_windows_firewall_hint(
        8765,
        run_cmd=lambda *_a, **_kw: SimpleNamespace(returncode=0, stdout=""),
    )
    assert "New-NetFirewallRule" in missing_hint

    def _boom(*_a: object, **_kw: object) -> None:
        raise OSError("netsh missing")

    err_hint = check_windows_firewall_hint(8765, run_cmd=_boom)
    assert "Windows Firewall" in err_hint

    # Named rule fast path skips expensive name=all lookup when satisfied.
    seen_rules: list[str] = []

    def _named_only(cmd: list[str], *_a: object, **_kw: object) -> SimpleNamespace:
        seen_rules.append(cmd[5])
        if cmd[5] == f"name={FIREWALL_RULE_NAME}":
            return SimpleNamespace(
                returncode=0,
                stdout="Rule Name: Brogrammer LAN\nEnabled: Yes\nDirection: In\nAction: Allow\nLocalPort: 8765\n",
            )
        return SimpleNamespace(returncode=1, stdout="")

    fast_hint = check_windows_firewall_hint(8765, run_cmd=_named_only)
    assert "inbound allow rule detected" in fast_hint
    assert seen_rules == [f"name={FIREWALL_RULE_NAME}"]

    # Missing named rule falls back to name=all so custom rules are still found.
    fallback_rules: list[str] = []

    def _fallback_to_all(cmd: list[str], *_a: object, **_kw: object) -> SimpleNamespace:
        fallback_rules.append(cmd[5])
        if cmd[5] == "name=all":
            return SimpleNamespace(
                returncode=0,
                stdout="Rule Name: Custom\nEnabled: Yes\nDirection: In\nAction: Allow\nLocalPort: 8765\n",
            )
        return SimpleNamespace(returncode=1, stdout="")

    custom_hint = check_windows_firewall_hint(8765, run_cmd=_fallback_to_all)
    assert "inbound allow rule detected" in custom_hint
    assert fallback_rules == [f"name={FIREWALL_RULE_NAME}", "name=all"]

    # include_firewall_hint=False omits firewall line for fast non-blocking notice rendering.
    no_fw_notice = format_pairing_notice(
        PairingInfo(ip="192.168.1.10", port=8765, key=generate_api_key()),
        is_windows=True,
        encoding="ascii",
        include_firewall_hint=False,
    )
    assert "Windows Firewall" not in no_fw_notice


def test_build_and_apply_windows_firewall_rule() -> None:
    from types import SimpleNamespace

    cmd = build_windows_firewall_command(
        8765,
        program=r"C:\Program Files\O'Brien\brogrammer.exe",
        profile="Private,Public",
    )
    assert f"DisplayName '{FIREWALL_RULE_NAME}'" in cmd
    assert "-LocalPort 8765" in cmd
    assert "-Profile Private,Public" in cmd
    assert r"-Program 'C:\Program Files\O''Brien\brogrammer.exe'" in cmd

    with pytest.raises(ValueError):
        build_windows_firewall_command(0)
    with pytest.raises(ValueError):
        build_windows_firewall_command(8765, profile="Domain")

    ok_posix, msg_posix = apply_windows_firewall_rule(8765, is_windows=False)
    assert ok_posix is True
    assert "only needed on Windows" in msg_posix

    ok_win, msg_win = apply_windows_firewall_rule(
        8765,
        program="python.exe",
        is_windows=True,
        run_cmd=lambda *_a, **_kw: SimpleNamespace(returncode=0, stdout="", stderr=""),
    )
    assert ok_win is True
    assert FIREWALL_RULE_NAME in msg_win

    ok_cancel, msg_cancel = apply_windows_firewall_rule(
        8765,
        is_windows=True,
        run_cmd=lambda *_a, **_kw: SimpleNamespace(returncode=1, stdout="", stderr="UAC cancelled"),
    )
    assert ok_cancel is False
    assert "UAC cancelled" in msg_cancel

    def _boom(*_a: object, **_kw: object) -> None:
        raise OSError("powershell missing")

    ok_err, msg_err = apply_windows_firewall_rule(8765, is_windows=True, run_cmd=_boom)
    assert ok_err is False
    assert "powershell missing" in msg_err


def test_allow_firewall_cli_dry_run_and_validation() -> None:
    default_res = runner.invoke(app, ["allow-firewall", "--dry-run"])
    assert default_res.exit_code == 0, default_res.output
    assert "-Profile Private" in default_res.output
    assert "-Profile Private,Public" not in default_res.output
    assert "-Protocol UDP -LocalPort 48765" in default_res.output

    ok_res = runner.invoke(
        app,
        ["allow-firewall", "--dry-run", "--port", "8765", "--profile", "Private"],
    )
    assert ok_res.exit_code == 0, ok_res.output
    assert "New-NetFirewallRule" in ok_res.output
    assert FIREWALL_RULE_NAME in ok_res.output
    assert "-Profile Private" in ok_res.output

    bad_res = runner.invoke(
        app,
        ["allow-firewall", "--dry-run", "--profile", "Invalid"],
    )
    assert bad_res.exit_code == 2


def test_is_rfc1918_private_ip_and_subnet_broadcast() -> None:
    from types import SimpleNamespace

    assert is_rfc1918_private_ip("10.0.0.1") is True
    assert is_rfc1918_private_ip("172.16.0.5") is True
    assert is_rfc1918_private_ip("172.31.255.254") is True
    assert is_rfc1918_private_ip("192.168.1.42") is True
    assert is_rfc1918_private_ip("172.15.0.1") is False
    assert is_rfc1918_private_ip("172.32.0.1") is False
    assert is_rfc1918_private_ip("100.64.0.1") is False
    assert is_rfc1918_private_ip("8.8.8.8") is False
    assert is_rfc1918_private_ip("127.0.0.1") is False
    assert is_rfc1918_private_ip("not-an-ip") is False

    addrs = {
        "Wi-Fi": [
            SimpleNamespace(
                family=socket.AF_INET,
                address="192.168.1.42",
                netmask="255.255.255.0",
            )
        ]
    }
    assert subnet_broadcast_address("192.168.1.42", if_addrs=addrs) == "192.168.1.255"
    assert subnet_broadcast_address("10.9.8.7", if_addrs=addrs) == "255.255.255.255"


def test_pairing_pin_manager_single_use_ttl_and_lockouts() -> None:
    now = [100.0]
    mgr = PairingPinManager(
        ttl_sec=60.0,
        max_attempts_per_ip=2,
        max_global_attempts=3,
        clock=lambda: now[0],
    )
    pin = mgr.active_pin
    assert pin is not None and len(pin) == 6 and pin.isdigit()
    assert mgr.is_active is True
    assert mgr.expires_at == 160.0

    wrong = "000000" if pin != "000000" else "999999"
    assert mgr.verify_and_consume(wrong, "192.168.1.10") == "invalid"
    assert mgr.verify_and_consume(wrong, "192.168.1.10") == "ip_locked"
    # Even the correct PIN is rejected for a locked IP.
    assert mgr.verify_and_consume(pin, "192.168.1.10") == "ip_locked"
    # Another IP can still consume the single-use PIN.
    assert mgr.verify_and_consume(pin, "192.168.1.20") == "ok"
    assert mgr.active_pin is None
    assert mgr.is_active is False
    assert mgr.verify_and_consume(pin, "192.168.1.20") == "locked"

    # Global lockout cap
    global_mgr = PairingPinManager(max_attempts_per_ip=5, max_global_attempts=2)
    gpin = global_mgr.active_pin
    assert gpin is not None
    gwrong = "111111" if gpin != "111111" else "222222"
    assert global_mgr.verify_and_consume(gwrong, "192.168.1.1") == "invalid"
    assert global_mgr.verify_and_consume(gwrong, "192.168.1.2") == "locked"
    assert global_mgr.active_pin is None

    # TTL expiry
    ttl_mgr = PairingPinManager(ttl_sec=10.0, clock=lambda: now[0])
    tpin = ttl_mgr.active_pin
    assert tpin is not None
    now[0] += 10.0
    assert ttl_mgr.active_pin is None
    assert ttl_mgr.verify_and_consume(tpin, "192.168.1.30") == "expired"


def test_windows_firewall_helpers_include_optional_discovery_udp_rule() -> None:
    from types import SimpleNamespace

    assert DEFAULT_FIREWALL_PROFILE == "Private"
    cmd = build_windows_firewall_command(8765, discovery_udp_port=48765)
    assert f"DisplayName '{FIREWALL_RULE_NAME}'" in cmd
    assert f"DisplayName '{DISCOVERY_FIREWALL_RULE_NAME}'" in cmd
    assert "-Protocol UDP -LocalPort 48765" in cmd
    assert "-Profile Private" in cmd
    assert "-Profile Private,Public" not in cmd

    def _boom(*_a: object, **_kw: object) -> None:
        raise OSError("netsh missing")

    err_hint = check_windows_firewall_hint(8765, discovery_udp_port=48765, run_cmd=_boom)
    assert "Private networks" in err_hint
    assert "Private & Public" not in err_hint

    missing_hint = check_windows_firewall_hint(
        8765,
        discovery_udp_port=48765,
        run_cmd=lambda *_a, **_kw: SimpleNamespace(returncode=0, stdout=""),
    )
    assert "-Protocol TCP -LocalPort 8765 -Profile Private -Action Allow" in missing_hint
    assert "-Protocol UDP -LocalPort 48765 -Profile Private -Action Allow" in missing_hint

    with pytest.raises(ValueError):
        build_windows_firewall_command(8765, discovery_udp_port=0)

    tcp_only_hint = check_windows_firewall_hint(
        8765,
        discovery_udp_port=48765,
        run_cmd=lambda *_a, **_kw: SimpleNamespace(
            returncode=0,
            stdout="Rule Name: Brogrammer LAN\nEnabled: Yes\nDirection: In\nAction: Allow\nProtocol: TCP\nLocalPort: 8765\n",
        ),
    )
    assert "no UDP discovery rule found" in tcp_only_hint

    both_hint = check_windows_firewall_hint(
        8765,
        discovery_udp_port=48765,
        run_cmd=lambda *_a, **_kw: SimpleNamespace(
            returncode=0,
            stdout=(
                "Rule Name: Brogrammer LAN\nEnabled: Yes\nDirection: In\nAction: Allow\nProtocol: TCP\nLocalPort: 8765\n\n"
                "Rule Name: Brogrammer LAN Discovery\nEnabled: Yes\nDirection: In\nAction: Allow\nProtocol: UDP\nLocalPort: 48765\n"
            ),
        ),
    )
    assert "TCP port 8765 and UDP port 48765" in both_hint


def _decode_encoded_ps_command(argv: list[str]) -> str:
    match = re.search(r"'-EncodedCommand','([^']+)'", argv[-1])
    assert match is not None, f"Missing -EncodedCommand in {argv!r}"
    return base64.b64decode(match.group(1)).decode("utf-16-le")


def test_apply_windows_firewall_rule_and_notice_forward_discovery_udp(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured_cmds: list[list[str]] = []

    def _fake_run(argv: list[str], **_kw: object) -> SimpleNamespace:
        captured_cmds.append(argv)
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    ok, msg = apply_windows_firewall_rule(
        8765,
        program="python.exe",
        profile="Private",
        discovery_udp_port=48765,
        is_windows=True,
        run_cmd=_fake_run,
    )
    assert ok is True
    assert FIREWALL_RULE_NAME in msg
    assert DISCOVERY_FIREWALL_RULE_NAME in msg
    assert "UDP port 48765" in msg
    decoded = _decode_encoded_ps_command(captured_cmds[0])
    assert f"DisplayName '{FIREWALL_RULE_NAME}'" in decoded
    assert "-Protocol TCP -LocalPort 8765" in decoded
    assert f"DisplayName '{DISCOVERY_FIREWALL_RULE_NAME}'" in decoded
    assert "-Protocol UDP -LocalPort 48765" in decoded

    info = PairingInfo(ip="192.168.1.10", port=8765, key=generate_api_key())
    static_notice = format_pairing_notice(
        info,
        is_windows=True,
        encoding="ascii",
        check_firewall=False,
        discovery_udp_port=48765,
    )
    assert "UDP port 48765" in static_notice

    monkeypatch.setattr(
        pairing.subprocess,
        "run",
        lambda *_a, **_kw: SimpleNamespace(
            returncode=0,
            stdout=(
                "Rule Name: Brogrammer LAN\nEnabled: Yes\nDirection: In\n"
                "Action: Allow\nProtocol: TCP\nLocalPort: 8765\n"
            ),
        ),
    )
    checked_notice = format_pairing_notice(
        info,
        is_windows=True,
        encoding="ascii",
        check_firewall=True,
        discovery_udp_port=48765,
    )
    assert "no UDP discovery rule found" in checked_notice


def test_allow_firewall_cli_executes_real_apply_path(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured_cmds: list[list[str]] = []
    monkeypatch.setattr(pairing.os, "name", "nt")

    def _ok_run(argv: list[str], **_kw: object) -> SimpleNamespace:
        captured_cmds.append(argv)
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    monkeypatch.setattr(pairing.subprocess, "run", _ok_run)
    ok_res = runner.invoke(
        app,
        ["allow-firewall", "--port", "8765", "--profile", "Private"],
    )
    assert ok_res.exit_code == 0, ok_res.output
    assert FIREWALL_RULE_NAME in ok_res.output
    assert DISCOVERY_FIREWALL_RULE_NAME in ok_res.output
    assert "48765" in ok_res.output
    decoded = _decode_encoded_ps_command(captured_cmds[0])
    assert "-Protocol UDP -LocalPort 48765" in decoded

    monkeypatch.setattr(
        pairing.subprocess,
        "run",
        lambda *_a, **_kw: SimpleNamespace(returncode=1, stdout="", stderr="UAC cancelled"),
    )
    fail_res = runner.invoke(app, ["allow-firewall", "--port", "8765"])
    assert fail_res.exit_code == 1
    assert "UAC cancelled" in fail_res.output

    bad_res = runner.invoke(app, ["allow-firewall", "--profile", "Invalid"])
    assert bad_res.exit_code == 2
