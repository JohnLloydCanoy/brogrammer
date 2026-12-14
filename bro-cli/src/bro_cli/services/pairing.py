from __future__ import annotations

import io
import json
import logging
import os
import secrets
import socket
import sys
from dataclasses import dataclass
from typing import Any

import qrcode

from bro_cli.common import DEFAULT_PORT

logger = logging.getLogger(__name__)

API_KEY_BYTES = 32
FALLBACK_IP = "127.0.0.1"
_UNICODE_BLOCK_CHARS = "\u2588\u2580\u2584\xa0"


@dataclass(frozen=True)
class PairingInfo:
    ip: str
    port: int
    key: str

    def __post_init__(self) -> None:
        if not self.ip.strip():
            raise ValueError("Pairing IP must be non-empty.")
        if not (1 <= self.port <= 65535):
            raise ValueError(f"Pairing port must be in 1..65535, got {self.port}.")
        if len(self.key) < 32:
            raise ValueError("Pairing key must be at least 32 characters.")

    def to_dict(self) -> dict[str, Any]:
        return {"ip": self.ip, "port": self.port, "key": self.key}

    def to_json(self) -> str:
        return json.dumps(self.to_dict(), separators=(",", ":"))


def generate_api_key() -> str:
    return secrets.token_hex(API_KEY_BYTES)


def _is_usable_lan_ip(ip: str) -> bool:
    return bool(ip) and not ip.startswith("127.") and ip != "0.0.0.0"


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


def format_pairing_notice(
    info: PairingInfo,
    *,
    is_windows: bool | None = None,
    encoding: str | None = None,
) -> str:
    windows = (os.name == "nt") if is_windows is None else is_windows
    lines = [
        render_qr_text(info.to_json(), encoding=encoding),
        f"Pairing target: http://{info.ip}:{info.port}",
        "Scan with the Brogrammer mobile app on the same Wi-Fi network.",
    ]
    if windows:
        lines.append(
            f"Windows Firewall: allow Brogrammer/Python on Private networks for TCP port {info.port}."
        )
    if info.ip.startswith("127."):
        lines.append(
            "Warning: using loopback address; pass --host <LAN-IP> so your phone can connect."
        )
    return "\n".join(lines)
