from __future__ import annotations

import hashlib
import hmac
import json
import logging
import socket
import threading
import time
from collections.abc import Callable
from typing import Any

from bro_cli.services.activity_log import ActivityLog
from bro_cli.services.pairing import is_rfc1918_private_ip, subnet_broadcast_address
from bro_cli.services.tls import is_valid_tls_fingerprint

logger = logging.getLogger(__name__)

DISCOVERY_UDP_PORT = 48765
BEACON_INTERVAL_SEC = 2.0
CONNECTED_BEACON_INTERVAL_SEC = 15.0
DISCOVERY_REQUEST_MAGIC = "BROGRAMMER_DISCOVER_V1"
BEACON_VERSION = 1


def sign_beacon_hmac(
    api_key: str,
    *,
    v: int,
    host_id: str,
    project_id: str,
    ip: str,
    port: int,
    session_boot_id: str,
    ts: int,
    tls_fp: str | None = None,
) -> str:
    """Compute the hex SHA-256 HMAC authentication tag for a discovery beacon."""
    canonical = f"{v}|{host_id}|{project_id}|{ip}|{port}|{session_boot_id}|{ts}"
    if tls_fp:
        canonical = f"{canonical}|{tls_fp}"
    return hmac.new(
        api_key.encode("utf-8"),
        canonical.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def build_discovery_beacon(
    *,
    api_key: str,
    host_id: str,
    host_name: str,
    project_id: str,
    project_name: str,
    ip: str,
    port: int,
    session_boot_id: str,
    ips: tuple[str, ...] = (),
    ts: int | None = None,
    tls_fp: str | None = None,
) -> dict[str, Any]:
    """Build a signed DiscoveryBeacon payload with no secret key or PIN fields."""
    if not api_key:
        raise ValueError("api_key must be non-empty.")
    if not host_id or not project_id or not session_boot_id:
        raise ValueError("host_id, project_id, and session_boot_id must be non-empty.")
    if not ip.strip():
        raise ValueError("ip must be non-empty.")
    if not (1 <= port <= 65535):
        raise ValueError(f"port must be in 1..65535, got {port}.")
    if tls_fp is not None and not is_valid_tls_fingerprint(tls_fp):
        raise ValueError("tls_fp must be a 64-char lowercase hex string.")

    primary_ip = ip.strip()
    timestamp = int(time.time()) if ts is None else int(ts)
    if timestamp < 0:
        raise ValueError("ts must be >= 0.")

    safe_host_id = host_id[:128]
    safe_host_name = (host_name.strip() or safe_host_id)[:128]
    safe_project_id = project_id[:128]
    safe_project_name = (project_name.strip() or safe_project_id)[:128]

    auth_tag = sign_beacon_hmac(
        api_key,
        v=BEACON_VERSION,
        host_id=safe_host_id,
        project_id=safe_project_id,
        ip=primary_ip,
        port=port,
        session_boot_id=session_boot_id,
        ts=timestamp,
        tls_fp=tls_fp,
    )

    beacon: dict[str, Any] = {
        "v": BEACON_VERSION,
        "app": "brogrammer",
        "host_id": safe_host_id,
        "host_name": safe_host_name,
        "project_id": safe_project_id,
        "project_name": safe_project_name,
        "ip": primary_ip,
        "port": port,
        "session_boot_id": session_boot_id,
        "ts": timestamp,
        "auth_tag": auth_tag,
    }
    if tls_fp is not None:
        beacon["tls_fp"] = tls_fp

    deduped_ips: list[str] = []
    for candidate in ips:
        trimmed = candidate.strip()
        if trimmed and trimmed != primary_ip and trimmed not in deduped_ips:
            deduped_ips.append(trimmed)
        if len(deduped_ips) >= 4:
            break
    if deduped_ips:
        beacon["ips"] = deduped_ips

    return beacon


class DiscoveryBroadcaster:
    """Broadcast signed LAN discovery beacons over UDP and reply to discovery probes."""

    def __init__(
        self,
        *,
        api_key: str,
        host_id: str,
        host_name: str,
        project_id: str,
        project_name: str,
        advertise_host: str,
        port: int,
        session_boot_id: str,
        fallback_ips: tuple[str, ...] = (),
        tls_fp: str | None = None,
        udp_port: int = DISCOVERY_UDP_PORT,
        interval_sec: float = BEACON_INTERVAL_SEC,
        connected_interval_sec: float = CONNECTED_BEACON_INTERVAL_SEC,
        activity_log: ActivityLog | None = None,
        socket_factory: Callable[[], socket.socket] | None = None,
    ) -> None:
        self._api_key = api_key
        self._host_id = host_id
        self._host_name = host_name
        self._project_id = project_id
        self._project_name = project_name
        self._advertise_host = advertise_host.strip()
        self._port = port
        self._session_boot_id = session_boot_id
        self._fallback_ips = tuple(fallback_ips)
        self._tls_fp = tls_fp
        self._udp_port = udp_port
        self._interval_sec = max(0.05, float(interval_sec))
        self._connected_interval_sec = max(self._interval_sec, float(connected_interval_sec))
        self._client_connected = False
        self._activity_log = activity_log
        self._socket_factory = socket_factory
        self._broadcast_addr = subnet_broadcast_address(self._advertise_host)

        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._sock: socket.socket | None = None
        self._thread: threading.Thread | None = None

    def set_client_connected(self, connected: bool) -> None:
        """Slow periodic beacons while a phone is attached; resume fast beacons on disconnect."""
        with self._lock:
            self._client_connected = connected

    def _warn(self, message: str) -> None:
        logger.warning("%s", message)
        if self._activity_log is not None:
            self._activity_log.log("HOST", f"LAN discovery warning: {message}")

    def _encode_beacon(self) -> bytes:
        payload = build_discovery_beacon(
            api_key=self._api_key,
            host_id=self._host_id,
            host_name=self._host_name,
            project_id=self._project_id,
            project_name=self._project_name,
            ip=self._advertise_host,
            port=self._port,
            session_boot_id=self._session_boot_id,
            ips=self._fallback_ips,
            tls_fp=self._tls_fp,
        )
        return json.dumps(payload, separators=(",", ":")).encode("utf-8")

    def _create_socket(self) -> socket.socket:
        if self._socket_factory is not None:
            return self._socket_factory()
        return socket.socket(socket.AF_INET, socket.SOCK_DGRAM)

    def _bind_socket(self, sock: socket.socket) -> None:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        try:
            sock.bind((self._advertise_host, self._udp_port))
        except OSError as exc:
            logger.debug(
                "UDP bind on %s:%d failed (%s); falling back to wildcard bind",
                self._advertise_host,
                self._udp_port,
                exc,
            )
            sock.bind(("", self._udp_port))
        sock.settimeout(min(2.0, self._interval_sec))

    def _send_beacon(self, sock: socket.socket, target: tuple[str, int]) -> None:
        try:
            sock.sendto(self._encode_beacon(), target)
        except OSError as exc:
            logger.debug("UDP beacon send to %s:%d failed: %s", target[0], target[1], exc)

    def _run(self, sock: socket.socket) -> None:
        next_broadcast = 0.0
        target = (self._broadcast_addr, self._udp_port)
        while not self._stop_event.is_set():
            with self._lock:
                active_interval = (
                    self._connected_interval_sec if self._client_connected else self._interval_sec
                )
            now = time.monotonic()
            # Cap next_broadcast so disconnecting immediately resumes fast beacons.
            if next_broadcast > now + active_interval:
                next_broadcast = now
            if now >= next_broadcast:
                self._send_beacon(sock, target)
                next_broadcast = now + active_interval

            try:
                data, addr = sock.recvfrom(1024)
            except TimeoutError:
                continue
            except OSError as exc:
                if self._stop_event.is_set():
                    break
                logger.debug("UDP discovery recv error: %s", exc)
                self._stop_event.wait(0.1)
                continue

            if data.decode("utf-8", errors="ignore").strip() == DISCOVERY_REQUEST_MAGIC:
                self._send_beacon(sock, addr)

    def start(self) -> bool:
        """Start UDP LAN discovery broadcasting. Returns False if refused or failed."""
        with self._lock:
            if self._thread is not None and self._thread.is_alive():
                return True

            if not is_rfc1918_private_ip(self._advertise_host):
                self._warn(
                    f"refusing to broadcast on non-RFC1918 address {self._advertise_host!r}"
                )
                return False

            sock = self._create_socket()
            try:
                self._bind_socket(sock)
            except OSError as exc:
                sock.close()
                self._warn(f"could not bind UDP port {self._udp_port}: {exc}")
                return False

            self._stop_event.clear()
            self._sock = sock
            self._thread = threading.Thread(
                target=self._run,
                args=(sock,),
                name="brogrammer-discovery",
                daemon=True,
            )
            self._thread.start()
            return True

    def stop(self) -> None:
        """Stop broadcasting and release the UDP socket."""
        with self._lock:
            thread = self._thread
            sock = self._sock
            self._thread = None
            self._sock = None
            self._stop_event.set()

        if sock is not None:
            try:
                sock.close()
            except OSError as exc:
                logger.debug("Error closing UDP discovery socket: %s", exc)

        if thread is not None and thread.is_alive():
            thread.join(timeout=2.0)
