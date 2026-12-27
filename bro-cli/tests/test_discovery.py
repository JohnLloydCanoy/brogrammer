from __future__ import annotations

import json
import socket
import time
from io import StringIO
from pathlib import Path

from jsonschema import Draft202012Validator

from bro_cli.services.activity_log import ActivityLog
from bro_cli.services.discovery import (
    DISCOVERY_REQUEST_MAGIC,
    DISCOVERY_UDP_PORT,
    DiscoveryBroadcaster,
    build_discovery_beacon,
    sign_beacon_hmac,
)

REST_SCHEMA_PATH = Path(__file__).resolve().parents[2] / "shared" / "schemas" / "rest.schema.json"
TEST_KEY = "a" * 64
EXPECTED_VECTOR_TAG = "0785600c7b784dea343be4e0f434ef112bdb59ee2325feac6b1570ace7cb2c8b"


def test_sign_beacon_hmac_matches_shared_vector() -> None:
    tag = sign_beacon_hmac(
        TEST_KEY,
        v=1,
        host_id="host-123",
        project_id="proj-456",
        ip="192.168.1.42",
        port=8765,
        session_boot_id="boot-789",
        ts=1766400000,
    )
    assert tag == EXPECTED_VECTOR_TAG


def test_build_discovery_beacon_matches_schema_and_omits_secrets() -> None:
    beacon = build_discovery_beacon(
        api_key=TEST_KEY,
        host_id="host-123",
        host_name="DevLaptop",
        project_id="proj-456",
        project_name="brogrammer",
        ip="192.168.1.42",
        port=8765,
        session_boot_id="boot-789",
        ips=("192.168.1.42", "10.0.0.5", "10.0.0.5"),
        ts=1766400000,
    )

    rest_schema = json.loads(REST_SCHEMA_PATH.read_text(encoding="utf-8"))
    sub = {
        "$schema": rest_schema["$schema"],
        "$defs": rest_schema["$defs"],
        "$ref": "#/$defs/DiscoveryBeacon",
    }
    Draft202012Validator(sub).validate(beacon)
    assert "key" not in beacon
    assert "api_key" not in beacon
    assert "pin" not in beacon
    assert beacon["ips"] == ["10.0.0.5"]
    assert beacon["auth_tag"] == EXPECTED_VECTOR_TAG

    no_ips = build_discovery_beacon(
        api_key=TEST_KEY,
        host_id="host-123",
        host_name="DevLaptop",
        project_id="proj-456",
        project_name="brogrammer",
        ip="192.168.1.42",
        port=8765,
        session_boot_id="boot-789",
        ts=1766400000,
    )
    assert "ips" not in no_ips
    Draft202012Validator(sub).validate(no_ips)


def test_discovery_broadcaster_refuses_non_rfc1918_ip() -> None:
    buf = StringIO()
    activity_log = ActivityLog(stream=buf, color=False)
    created = False

    def _fail_factory() -> socket.socket:
        nonlocal created
        created = True
        raise AssertionError("socket should not be created for public IP")

    broadcaster = DiscoveryBroadcaster(
        api_key=TEST_KEY,
        host_id="host-1",
        host_name="Box",
        project_id="proj-1",
        project_name="app",
        advertise_host="8.8.8.8",
        port=8765,
        session_boot_id="boot-1",
        activity_log=activity_log,
        socket_factory=_fail_factory,
    )
    assert broadcaster.start() is False
    assert created is False
    assert "non-RFC1918" in buf.getvalue()
    broadcaster.stop()


def test_discovery_broadcaster_broadcasts_and_replies_to_probe() -> None:
    class FakeUdpSocket:
        def __init__(self) -> None:
            self.bound: tuple[str, int] | None = None
            self.sent: list[tuple[bytes, tuple[str, int]]] = []
            self.opts: list[tuple[int, int, int]] = []
            self._delivered_probe = False
            self.closed = False

        def setsockopt(self, level: int, optname: int, value: int) -> None:
            self.opts.append((level, optname, value))

        def bind(self, addr: tuple[str, int]) -> None:
            self.bound = addr

        def settimeout(self, _timeout: float) -> None:
            return None

        def sendto(self, data: bytes, addr: tuple[str, int]) -> int:
            self.sent.append((data, addr))
            return len(data)

        def recvfrom(self, _bufsize: int) -> tuple[bytes, tuple[str, int]]:
            if not self._delivered_probe:
                self._delivered_probe = True
                return (DISCOVERY_REQUEST_MAGIC.encode("utf-8"), ("192.168.1.99", 51234))
            time.sleep(0.02)
            raise TimeoutError

        def close(self) -> None:
            self.closed = True

    fake_sock = FakeUdpSocket()
    broadcaster = DiscoveryBroadcaster(
        api_key=TEST_KEY,
        host_id="host-123",
        host_name="Laptop",
        project_id="proj-456",
        project_name="brogrammer",
        advertise_host="192.168.1.42",
        port=8765,
        session_boot_id="boot-789",
        udp_port=DISCOVERY_UDP_PORT,
        interval_sec=10.0,
        socket_factory=lambda: fake_sock,  # type: ignore[arg-type,return-value]
    )

    assert broadcaster.start() is True
    assert broadcaster.start() is True  # idempotent
    try:
        deadline = time.monotonic() + 2.0
        while len(fake_sock.sent) < 2 and time.monotonic() < deadline:
            time.sleep(0.01)
    finally:
        broadcaster.stop()

    assert fake_sock.closed is True
    assert fake_sock.bound == ("192.168.1.42", DISCOVERY_UDP_PORT)
    assert len(fake_sock.sent) >= 2
    probe_reply, probe_addr = fake_sock.sent[1]
    assert probe_addr == ("192.168.1.99", 51234)
    decoded = json.loads(probe_reply.decode("utf-8"))
    assert decoded["project_id"] == "proj-456"
    assert "key" not in decoded
    assert "pin" not in decoded


def test_discovery_broadcaster_slows_when_connected_and_still_replies_to_probes() -> None:
    class FakeUdpSocket:
        def __init__(self) -> None:
            self.sent: list[tuple[bytes, tuple[str, int]]] = []
            self._probe_ready = False
            self.closed = False

        def trigger_probe(self) -> None:
            self._probe_ready = True

        def setsockopt(self, _level: int, _optname: int, _value: int) -> None:
            return None

        def bind(self, _addr: tuple[str, int]) -> None:
            return None

        def settimeout(self, _timeout: float) -> None:
            return None

        def sendto(self, data: bytes, addr: tuple[str, int]) -> int:
            self.sent.append((data, addr))
            return len(data)

        def recvfrom(self, _bufsize: int) -> tuple[bytes, tuple[str, int]]:
            if self._probe_ready:
                self._probe_ready = False
                return (DISCOVERY_REQUEST_MAGIC.encode("utf-8"), ("192.168.1.99", 51234))
            time.sleep(0.02)
            raise TimeoutError

        def close(self) -> None:
            self.closed = True

    fake_sock = FakeUdpSocket()
    broadcaster = DiscoveryBroadcaster(
        api_key=TEST_KEY,
        host_id="host-123",
        host_name="Laptop",
        project_id="proj-456",
        project_name="brogrammer",
        advertise_host="192.168.1.42",
        port=8765,
        session_boot_id="boot-789",
        udp_port=DISCOVERY_UDP_PORT,
        interval_sec=0.08,
        connected_interval_sec=10.0,
        socket_factory=lambda: fake_sock,  # type: ignore[arg-type,return-value]
    )
    broadcaster.set_client_connected(True)
    assert broadcaster.start() is True
    try:
        # Only the initial beacon fires while connected (10s interval).
        time.sleep(0.22)
        assert len(fake_sock.sent) == 1

        # Probes still receive immediate replies while connected.
        fake_sock.trigger_probe()
        deadline = time.monotonic() + 1.0
        while len(fake_sock.sent) < 2 and time.monotonic() < deadline:
            time.sleep(0.01)
        assert len(fake_sock.sent) == 2
        assert fake_sock.sent[1][1] == ("192.168.1.99", 51234)

        # Disconnecting immediately resumes fast 0.08s broadcasts.
        broadcaster.set_client_connected(False)
        deadline = time.monotonic() + 1.0
        while len(fake_sock.sent) < 4 and time.monotonic() < deadline:
            time.sleep(0.01)
        assert len(fake_sock.sent) >= 4
    finally:
        broadcaster.stop()
