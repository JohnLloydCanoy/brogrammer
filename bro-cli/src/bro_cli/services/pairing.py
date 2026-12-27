from __future__ import annotations

import base64
import io
import ipaddress
import json
import logging
import os
import secrets
import socket
import subprocess
import sys
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

import psutil
import qrcode

from bro_cli.common import DEFAULT_PORT
from bro_cli.services.tls import format_short_fingerprint, is_valid_tls_fingerprint

logger = logging.getLogger(__name__)

API_KEY_BYTES = 32
FALLBACK_IP = "127.0.0.1"
_UNICODE_BLOCK_CHARS = "\u2588\u2580\u2584\xa0"


_VIRTUAL_IFACE_TOKENS = (
    "vethernet",
    "wsl",
    "docker",
    "vmware",
    "virtualbox",
    "vbox",
    "tailscale",
    "zerotier",
    "hyper-v",
    "loopback",
    "bluetooth",
    "utun",
    "tun",
    "tap",
    "bridge",
    "br-",
    "veth",
    "virbr",
)


@dataclass(frozen=True)
class PairingInfo:
    ip: str
    port: int
    key: str
    ips: tuple[str, ...] = ()
    tls_fp: str | None = None

    def __post_init__(self) -> None:
        if not self.ip.strip():
            raise ValueError("Pairing IP must be non-empty.")
        if not (1 <= self.port <= 65535):
            raise ValueError(f"Pairing port must be in 1..65535, got {self.port}.")
        if len(self.key) < 32:
            raise ValueError("Pairing key must be at least 32 characters.")
        if len(self.ips) > 4:
            raise ValueError("Pairing fallback IPs must contain at most 4 entries.")
        for candidate in self.ips:
            if not candidate.strip():
                raise ValueError("Pairing fallback IPs must be non-empty.")
        if self.tls_fp is not None and not is_valid_tls_fingerprint(self.tls_fp):
            raise ValueError("Pairing TLS fingerprint must be a 64-char lowercase hex string.")

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {"ip": self.ip, "port": self.port, "key": self.key}
        if self.ips:
            payload["ips"] = list(self.ips)
        if self.tls_fp is not None:
            payload["tls_fp"] = self.tls_fp
        return payload

    def to_json(self) -> str:
        return json.dumps(self.to_dict(), separators=(",", ":"))


def generate_api_key() -> str:
    return secrets.token_hex(API_KEY_BYTES)


def _is_usable_lan_ip(ip: str) -> bool:
    return bool(ip) and not ip.startswith("127.") and ip != "0.0.0.0"


_RFC1918_NETWORKS = (
    ipaddress.IPv4Network("10.0.0.0/8"),
    ipaddress.IPv4Network("172.16.0.0/12"),
    ipaddress.IPv4Network("192.168.0.0/16"),
)


def is_rfc1918_private_ip(ip: str) -> bool:
    """Return True if ip is a valid IPv4 address in RFC1918 private space."""
    try:
        addr = ipaddress.IPv4Address(ip.strip())
    except ipaddress.AddressValueError:
        return False
    return any(addr in network for network in _RFC1918_NETWORKS)


def _is_rfc1918_ip(ip: str) -> bool:
    return is_rfc1918_private_ip(ip)


def subnet_broadcast_address(
    ip: str,
    if_addrs: dict[str, list[Any]] | None = None,
) -> str:
    """Compute the IPv4 subnet broadcast address for ip, falling back to 255.255.255.255."""
    target = ip.strip()
    try:
        addrs = if_addrs if if_addrs is not None else psutil.net_if_addrs()
    except OSError as exc:
        logger.debug("Interface enumeration failed for broadcast address: %s", exc)
        return "255.255.255.255"

    for iface_addrs in addrs.values():
        for addr in iface_addrs:
            if getattr(addr, "family", None) != socket.AF_INET:
                continue
            if str(getattr(addr, "address", "")).strip() != target:
                continue
            netmask = str(getattr(addr, "netmask", "") or "").strip()
            if not netmask:
                continue
            try:
                iface = ipaddress.IPv4Interface(f"{target}/{netmask}")
                return str(iface.network.broadcast_address)
            except ipaddress.AddressValueError as exc:
                logger.debug("Invalid netmask %r for %s: %s", netmask, target, exc)
                continue
    return "255.255.255.255"


PinVerifyStatus = Literal["ok", "invalid", "expired", "ip_locked", "locked"]


class PairingPinManager:
    """Thread-safe single-use 6-digit pairing PIN manager with TTL and rate limits."""

    def __init__(
        self,
        *,
        ttl_sec: float = 300.0,
        max_attempts_per_ip: int = 5,
        max_global_attempts: int = 15,
        clock: Callable[[], float] = time.monotonic,
        initial_pin: str | None = None,
    ) -> None:
        if ttl_sec <= 0:
            raise ValueError("ttl_sec must be > 0.")
        if max_attempts_per_ip < 1:
            raise ValueError("max_attempts_per_ip must be >= 1.")
        if max_global_attempts < 1:
            raise ValueError("max_global_attempts must be >= 1.")
        if initial_pin is not None and (len(initial_pin) != 6 or not initial_pin.isdigit()):
            raise ValueError("initial_pin must be exactly 6 ASCII digits.")
        self._ttl_sec = ttl_sec
        self._max_attempts_per_ip = max_attempts_per_ip
        self._max_global_attempts = max_global_attempts
        self._clock = clock
        self._pin = initial_pin if initial_pin is not None else f"{secrets.randbelow(1_000_000):06d}"
        self._expires_at = self._clock() + self._ttl_sec
        self._consumed = False
        self._global_failures = 0
        self._ip_failures: dict[str, int] = {}
        self._lock = threading.Lock()

    def _is_active_locked(self) -> bool:
        return (
            not self._consumed
            and self._global_failures < self._max_global_attempts
            and self._clock() < self._expires_at
        )

    @property
    def active_pin(self) -> str | None:
        with self._lock:
            return self._pin if self._is_active_locked() else None

    @property
    def is_active(self) -> bool:
        with self._lock:
            return self._is_active_locked()

    @property
    def expires_at(self) -> float:
        return self._expires_at

    def verify_and_consume(self, pin: str, client_ip: str) -> PinVerifyStatus:
        with self._lock:
            if self._consumed or self._global_failures >= self._max_global_attempts:
                return "locked"
            if self._clock() >= self._expires_at:
                return "expired"
            ip_key = client_ip.strip() or "unknown"
            if self._ip_failures.get(ip_key, 0) >= self._max_attempts_per_ip:
                return "ip_locked"

            matched = secrets.compare_digest(pin.strip(), self._pin)
            if matched:
                self._consumed = True
                return "ok"

            self._global_failures += 1
            ip_count = self._ip_failures.get(ip_key, 0) + 1
            self._ip_failures[ip_key] = ip_count
            if ip_count >= self._max_attempts_per_ip:
                return "ip_locked"
            if self._global_failures >= self._max_global_attempts:
                return "locked"
            return "invalid"


def _is_virtual_interface(name: str) -> bool:
    lowered = name.lower()
    return any(token in lowered for token in _VIRTUAL_IFACE_TOKENS)


def detect_lan_ip(
    host_override: str | None = None,
    probe_target: tuple[str, int] = ("8.8.8.8", 80),
) -> str:
    if host_override is not None and host_override.strip():
        return host_override.strip()

    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(probe_target)
            ip = sock.getsockname()[0]
            if _is_usable_lan_ip(ip):
                return ip
    except OSError as exc:
        logger.debug("UDP LAN probe failed: %s", exc)

    try:
        ip = socket.gethostbyname(socket.gethostname())
        if _is_usable_lan_ip(ip):
            return ip
    except OSError as exc:
        logger.debug("Hostname LAN fallback failed: %s", exc)

    return FALLBACK_IP


def select_best_lan_ips(
    host_override: str | None = None,
    *,
    max_fallbacks: int = 4,
    if_addrs: dict[str, list[Any]] | None = None,
    if_stats: dict[str, Any] | None = None,
) -> tuple[str, tuple[str, ...]]:
    """Rank active physical RFC1918 LAN IPs ahead of virtual adapters and return (primary, fallbacks)."""
    if host_override is not None and host_override.strip():
        return host_override.strip(), ()

    udp_ip = detect_lan_ip()
    try:
        addrs = if_addrs if if_addrs is not None else psutil.net_if_addrs()
        stats = if_stats if if_stats is not None else psutil.net_if_stats()
    except OSError as exc:
        logger.debug("Interface enumeration failed: %s", exc)
        return udp_ip, ()

    physical_rfc1918: list[str] = []
    other_usable: list[str] = []

    for iface, iface_addrs in addrs.items():
        stat = stats.get(iface)
        if stat is not None and not stat.isup:
            continue
        is_virtual = _is_virtual_interface(iface)
        for addr in iface_addrs:
            if getattr(addr, "family", None) != socket.AF_INET:
                continue
            ip = str(getattr(addr, "address", "")).strip()
            if not _is_usable_lan_ip(ip) or ip.startswith("169.254."):
                continue
            if not is_virtual and _is_rfc1918_ip(ip):
                physical_rfc1918.append(ip)
            else:
                other_usable.append(ip)

    if udp_ip in physical_rfc1918:
        physical_rfc1918 = [udp_ip] + [ip for ip in physical_rfc1918 if ip != udp_ip]

    ranked: list[str] = []
    seen: set[str] = set()
    udp_usable = _is_usable_lan_ip(udp_ip) and not udp_ip.startswith("169.254.")

    for candidate in (
        physical_rfc1918
        + ([udp_ip] if udp_usable else [])
        + other_usable
    ):
        if candidate not in seen:
            seen.add(candidate)
            ranked.append(candidate)

    if not ranked:
        return udp_ip, ()
    return ranked[0], tuple(ranked[1 : 1 + max_fallbacks])


def is_port_available(port: int, bind_host: str = "0.0.0.0") -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        try:
            sock.bind((bind_host, port))
        except OSError as exc:
            logger.debug("Port %d unavailable on %s: %s", port, bind_host, exc)
            return False
        return True


def pick_available_port(
    start_port: int = DEFAULT_PORT,
    max_attempts: int = 100,
    bind_host: str = "0.0.0.0",
) -> int:
    if not (1 <= start_port <= 65535):
        raise ValueError(f"Port must be between 1 and 65535, got {start_port}.")
    if max_attempts < 1:
        raise ValueError("max_attempts must be >= 1.")

    end_port = min(65535, start_port + max_attempts - 1)
    for candidate in range(start_port, end_port + 1):
        if is_port_available(candidate, bind_host=bind_host):
            return candidate
    raise RuntimeError(f"No available port found in range {start_port}-{end_port}.")


def _supports_unicode_blocks(encoding: str) -> bool:
    try:
        _UNICODE_BLOCK_CHARS.encode(encoding)
        return True
    except (LookupError, UnicodeEncodeError) as exc:
        logger.debug("Console encoding %s lacks Unicode blocks: %s", encoding, exc)
        return False


def render_qr_text(
    data: str,
    encoding: str | None = None,
    invert: bool = True,
) -> str:
    qr = qrcode.QRCode(
        error_correction=qrcode.constants.ERROR_CORRECT_L,
        border=2,
    )
    qr.add_data(data)
    qr.make(fit=True)

    target_encoding = encoding or (sys.stdout.encoding or "utf-8")
    if _supports_unicode_blocks(target_encoding):
        buf = io.StringIO()
        qr.print_ascii(out=buf, invert=invert)
        return buf.getvalue().rstrip("\n")

    dark, light = ("  ", "##") if invert else ("##", "  ")
    rows = ["".join(dark if cell else light for cell in row) for row in qr.get_matrix()]
    return "\n".join(rows)


FIREWALL_RULE_NAME = "Brogrammer LAN"
DISCOVERY_FIREWALL_RULE_NAME = "Brogrammer LAN Discovery"
ALLOWED_FIREWALL_PROFILES = ("Private", "Public", "Private,Public")
DEFAULT_FIREWALL_PROFILE = "Private"


def build_windows_firewall_command(
    port: int,
    *,
    program: str | None = None,
    profile: str = DEFAULT_FIREWALL_PROFILE,
    discovery_udp_port: int | None = None,
) -> str:
    """Build an idempotent PowerShell command to allow Brogrammer through Windows Firewall."""
    if not (1 <= port <= 65535):
        raise ValueError(f"Port must be between 1 and 65535, got {port}.")
    if discovery_udp_port is not None and not (1 <= discovery_udp_port <= 65535):
        raise ValueError(
            f"Discovery UDP port must be between 1 and 65535, got {discovery_udp_port}."
        )
    if profile not in ALLOWED_FIREWALL_PROFILES:
        allowed = ", ".join(ALLOWED_FIREWALL_PROFILES)
        raise ValueError(f"Invalid firewall profile {profile!r}. Choose one of: {allowed}.")

    program_arg = ""
    if program is not None and program.strip():
        escaped = program.strip().replace("'", "''")
        program_arg = f" -Program '{escaped}'"

    cmd = (
        f"Remove-NetFirewallRule -DisplayName '{FIREWALL_RULE_NAME}' -ErrorAction SilentlyContinue; "
        f"New-NetFirewallRule -DisplayName '{FIREWALL_RULE_NAME}' -Direction Inbound "
        f"-Protocol TCP -LocalPort {port}{program_arg} -Profile {profile} -Action Allow"
    )
    if discovery_udp_port is not None:
        cmd += (
            f"; Remove-NetFirewallRule -DisplayName '{DISCOVERY_FIREWALL_RULE_NAME}' -ErrorAction SilentlyContinue; "
            f"New-NetFirewallRule -DisplayName '{DISCOVERY_FIREWALL_RULE_NAME}' -Direction Inbound "
            f"-Protocol UDP -LocalPort {discovery_udp_port}{program_arg} -Profile {profile} -Action Allow"
        )
    return cmd


def apply_windows_firewall_rule(
    port: int,
    *,
    program: str | None = None,
    profile: str = DEFAULT_FIREWALL_PROFILE,
    discovery_udp_port: int | None = None,
    is_windows: bool | None = None,
    run_cmd: Callable[..., Any] | None = None,
) -> tuple[bool, str]:
    """Request Windows UAC elevation to register the inbound Brogrammer LAN firewall rule."""
    windows = (os.name == "nt") if is_windows is None else is_windows
    if not windows:
        return True, "Windows Firewall setup is only needed on Windows."

    ps_cmd = build_windows_firewall_command(
        port,
        program=program,
        profile=profile,
        discovery_udp_port=discovery_udp_port,
    )
    encoded = base64.b64encode(ps_cmd.encode("utf-16-le")).decode("ascii")
    launcher = (
        "$p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -Wait -PassThru "
        f"-ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-EncodedCommand','{encoded}'); "
        "exit $p.ExitCode"
    )
    runner = run_cmd or subprocess.run
    try:
        proc = runner(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", launcher],
            capture_output=True,
            text=True,
            timeout=60.0,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        return False, f"Could not apply Windows Firewall rule: {exc}"

    if getattr(proc, "returncode", 1) == 0:
        if discovery_udp_port is not None:
            return (
                True,
                f"Allowed '{FIREWALL_RULE_NAME}' on TCP port {port} and "
                f"'{DISCOVERY_FIREWALL_RULE_NAME}' on UDP port {discovery_udp_port} ({profile}).",
            )
        return True, f"Allowed '{FIREWALL_RULE_NAME}' on TCP port {port} ({profile})."

    detail = (getattr(proc, "stderr", "") or getattr(proc, "stdout", "") or "").strip()
    return False, detail or "Windows Firewall elevation was cancelled or failed."


def _detect_firewall_rules(
    stdout: str,
    *,
    port_str: str,
    udp_port_str: str | None,
    exe_name: str,
) -> tuple[bool, bool]:
    has_tcp = False
    has_udp = udp_port_str is None
    for block in stdout.split("\n\n"):
        lowered = block.lower()
        if "enabled:" in lowered and "yes" in lowered and "action:" in lowered and "allow" in lowered:
            if port_str in lowered or (exe_name and exe_name in lowered):
                has_tcp = True
            if udp_port_str is not None and "udp" in lowered and udp_port_str in lowered:
                has_udp = True
            elif udp_port_str is not None and DISCOVERY_FIREWALL_RULE_NAME.lower() in lowered:
                has_udp = True
    return has_tcp, has_udp


def check_windows_firewall_hint(
    port: int,
    *,
    discovery_udp_port: int | None = None,
    run_cmd: Callable[..., Any] | None = None,
) -> str:
    """Inspect Windows Firewall inbound rules read-only and return an actionable status hint."""
    udp_suffix = f" and UDP port {discovery_udp_port}" if discovery_udp_port is not None else ""
    fallback = (
        f"Windows Firewall: allow Brogrammer/Python on Private networks for TCP port {port}{udp_suffix}."
    )
    runner = run_cmd or subprocess.run
    exe_name = Path(sys.executable).name.lower()
    port_str = str(port)
    udp_port_str = str(discovery_udp_port) if discovery_udp_port is not None else None

    def _run_netsh_rule(rule_name: str) -> str | None:
        proc = runner(
            ["netsh", "advfirewall", "firewall", "show", "rule", f"name={rule_name}", "dir=in"],
            capture_output=True,
            text=True,
            timeout=2.0,
            check=False,
        )
        if getattr(proc, "returncode", 1) != 0:
            return None
        return str(getattr(proc, "stdout", "") or "")

    try:
        has_tcp = False
        has_udp = udp_port_str is None

        named_tcp_out = _run_netsh_rule(FIREWALL_RULE_NAME)
        if named_tcp_out is not None:
            tcp_found, udp_found = _detect_firewall_rules(
                named_tcp_out,
                port_str=port_str,
                udp_port_str=udp_port_str,
                exe_name=exe_name,
            )
            has_tcp = has_tcp or tcp_found
            has_udp = has_udp or udp_found

        if udp_port_str is not None and not has_udp:
            named_udp_out = _run_netsh_rule(DISCOVERY_FIREWALL_RULE_NAME)
            if named_udp_out is not None:
                tcp_found, udp_found = _detect_firewall_rules(
                    named_udp_out,
                    port_str=port_str,
                    udp_port_str=udp_port_str,
                    exe_name=exe_name,
                )
                has_tcp = has_tcp or tcp_found
                has_udp = has_udp or udp_found

        if not (has_tcp and has_udp):
            all_out = _run_netsh_rule("all")
            if all_out is None:
                if not has_tcp and not (udp_port_str is not None and has_udp):
                    return fallback
            else:
                tcp_found, udp_found = _detect_firewall_rules(
                    all_out,
                    port_str=port_str,
                    udp_port_str=udp_port_str,
                    exe_name=exe_name,
                )
                has_tcp = has_tcp or tcp_found
                has_udp = has_udp or udp_found
    except (OSError, subprocess.SubprocessError) as exc:
        logger.debug("Windows Firewall check skipped: %s", exc)
        return fallback

    if has_tcp and has_udp:
        return f"Windows Firewall: inbound allow rule detected for TCP port {port}{udp_suffix}."

    if has_tcp and not has_udp:
        return (
            f"Windows Firewall: inbound allow rule detected for TCP port {port}, "
            f"but no UDP discovery rule found for port {discovery_udp_port}. "
            "Run `brogrammer allow-firewall` to enable LAN discovery."
        )

    hint = (
        f"Windows Firewall: no matching inbound rule found for TCP port {port}. "
        "If your phone cannot connect, run `brogrammer allow-firewall` (or in Admin PowerShell:\n"
        f"  New-NetFirewallRule -DisplayName '{FIREWALL_RULE_NAME}' -Direction Inbound -Protocol TCP -LocalPort {port} -Profile Private -Action Allow"
    )
    if discovery_udp_port is not None:
        hint += (
            f"; New-NetFirewallRule -DisplayName '{DISCOVERY_FIREWALL_RULE_NAME}' "
            f"-Direction Inbound -Protocol UDP -LocalPort {discovery_udp_port} -Profile Private -Action Allow"
        )
    return hint + ")"


def format_pairing_notice(
    info: PairingInfo,
    *,
    is_windows: bool | None = None,
    encoding: str | None = None,
    check_firewall: bool = False,
    include_firewall_hint: bool = True,
    discovery_udp_port: int | None = None,
) -> str:
    windows = (os.name == "nt") if is_windows is None else is_windows
    scheme = "https" if info.tls_fp else "http"
    lines = [
        render_qr_text(info.to_json(), encoding=encoding),
        f"Pairing target: {scheme}://{info.ip}:{info.port}",
    ]
    if info.tls_fp:
        lines.append(f"TLS Fingerprint (SHA-256): {format_short_fingerprint(info.tls_fp)}")
    if info.ips:
        lines.append(f"Fallback LAN IPs: {', '.join(info.ips)}")
    lines.append("Scan with the Brogrammer mobile app on the same Wi-Fi network.")
    if windows and include_firewall_hint:
        if check_firewall:
            lines.append(
                check_windows_firewall_hint(
                    info.port,
                    discovery_udp_port=discovery_udp_port,
                )
            )
        else:
            udp_suffix = f" and UDP port {discovery_udp_port}" if discovery_udp_port is not None else ""
            lines.append(
                f"Windows Firewall: allow Brogrammer/Python on Private networks for TCP port {info.port}{udp_suffix}."
            )
    if info.ip.startswith("127."):
        lines.append(
            "Warning: using loopback address; pass --host <LAN-IP> so your phone can connect."
        )
    return "\n".join(lines)
