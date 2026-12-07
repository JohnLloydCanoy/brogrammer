"""Live LAN E2E & latency verification script for a running Brogrammer host daemon.

Run with bro-cli's venv Python:
    bro-cli\\.venv\\Scripts\\python.exe scripts\\e2e_lan_verify.py --ip 192.168.1.53 --port 8765 --key <API_KEY>
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
import time
import uuid
from dataclasses import dataclass
from typing import Any

import httpx
import websockets
from websockets.exceptions import ConnectionClosed, InvalidStatus

TARGET_HEALTH_MS = 100.0
TARGET_PAIR_MS = 2000.0
TARGET_CONTEXT_MAP_MS = 2000.0
TARGET_ACK_MS = 200.0
TARGET_STREAM_START_MS = 500.0
TARGET_CONFIRM_PUSH_MS = 1000.0
TARGET_RECONNECT_MS = 2000.0
TARGET_SHUTDOWN_MS = 2000.0

SAFE_PROBE_CMD = "echo bro-e2e-ok"
CONFIRM_PROBE_CMD = "Remove-Item __bro_e2e_probe__*.tmp"


@dataclass
class CheckResult:
    name: str
    passed: bool
    detail: str


async def _recv_json(ws: Any, timeout: float = 10.0) -> dict[str, Any]:
    raw = await asyncio.wait_for(ws.recv(), timeout=timeout)
    return json.loads(raw)


def check_rest_auth_and_latency(
    base_url: str,
    api_key: str,
    results: list[CheckResult],
) -> str:
    good_headers = {"Authorization": f"Bearer {api_key}", "Accept": "application/json"}
    bad_headers = {"Authorization": "Bearer invalid-token", "Accept": "application/json"}

    with httpx.Client(base_url=base_url, timeout=5.0) as client:
        unauth_ok = True
        for method, path in (
            ("GET", "/health"),
            ("POST", "/pair/verify"),
            ("GET", "/sessions"),
            ("GET", "/context-map"),
        ):
            r_missing = client.request(method, path)
            r_bad = client.request(method, path, headers=bad_headers)
            if r_missing.status_code != 401 or r_bad.status_code != 401:
                unauth_ok = False
        results.append(
            CheckResult(
                "REST auth rejection (401)",
                unauth_ok,
                "All endpoints reject missing/bad Bearer token" if unauth_ok else "Unexpected non-401",
            )
        )

        # Warm up connection pool, then time /health RTT.
        warm = client.get("/health", headers=good_headers)
        warm.raise_for_status()
        t0 = time.perf_counter()
        health = client.get("/health", headers=good_headers)
        health_ms = (time.perf_counter() - t0) * 1000.0
        health.raise_for_status()
        boot_id = str(health.json()["session_boot_id"])
        results.append(
            CheckResult(
                f"GET /health RTT (<= {TARGET_HEALTH_MS:.0f} ms)",
                health_ms <= TARGET_HEALTH_MS,
                f"{health_ms:.1f} ms",
            )
        )

        t1 = time.perf_counter()
        pair = client.post("/pair/verify", headers=good_headers)
        pair_ms = (time.perf_counter() - t1) * 1000.0
        pair.raise_for_status()
        pair_body = pair.json()
        pair_ok = pair_body.get("session_boot_id") == boot_id and pair_ms <= TARGET_PAIR_MS
        results.append(
            CheckResult(
                f"POST /pair/verify (<= {TARGET_PAIR_MS:.0f} ms)",
                pair_ok,
                f"{pair_ms:.1f} ms (project={pair_body.get('project_name')})",
            )
        )

        t2 = time.perf_counter()
        ctx = client.get("/context-map", headers=good_headers)
        ctx_ms = (time.perf_counter() - t2) * 1000.0
        ctx.raise_for_status()
        file_count = len(ctx.json().get("files", []))
        results.append(
            CheckResult(
                f"GET /context-map (<= {TARGET_CONTEXT_MAP_MS:.0f} ms)",
                ctx_ms <= TARGET_CONTEXT_MAP_MS,
                f"{ctx_ms:.1f} ms ({file_count} files)",
            )
        )

        sess = client.get("/sessions", headers=good_headers)
        sess.raise_for_status()
        results.append(
            CheckResult(
                "GET /sessions",
                isinstance(sess.json().get("sessions"), list),
                f"{len(sess.json().get('sessions', []))} saved session(s)",
            )
        )

    return boot_id


async def check_ws_auth_rejection(ws_url: str, results: list[CheckResult]) -> None:
    rejected = False
    detail = "Did not reject unauthorized WS"
    try:
        async with websockets.connect(
            ws_url, additional_headers={"Authorization": "Bearer wrong-key"}, open_timeout=5.0
        ) as ws:
            await asyncio.wait_for(ws.recv(), timeout=3.0)
    except InvalidStatus as exc:
        code = exc.response.status_code
        rejected = code in (401, 403)
        detail = f"Rejected handshake with HTTP {code}"
    except ConnectionClosed as exc:
        rejected = exc.code == 1008
        detail = f"Closed with WS code {exc.code}"
    except Exception as exc:
        detail = f"Unexpected error: {exc}"
    results.append(CheckResult("WS auth rejection (401/403/1008)", rejected, detail))


async def check_shell_latency(
    ws_url: str, headers: dict[str, str], results: list[CheckResult]
) -> None:
    async with websockets.connect(ws_url, additional_headers=headers, open_timeout=5.0) as ws:
        # Warm up OS shell binary page cache before timing stream start.
        warm_id = f"e2e-warm-{uuid.uuid4().hex[:8]}"
        await ws.send(
            json.dumps(
                {
                    "type": "command",
                    "task_id": warm_id,
                    "mode": "shell",
                    "agent_mode": "safe",
                    "text": SAFE_PROBE_CMD,
                }
            )
        )
        while True:
            frame = await _recv_json(ws)
            if frame.get("type") in ("done", "error"):
                break

        task_id = f"e2e-shell-{uuid.uuid4().hex[:8]}"
        t_send = time.perf_counter()
        await ws.send(
            json.dumps(
                {
                    "type": "command",
                    "task_id": task_id,
                    "mode": "shell",
                    "agent_mode": "safe",
                    "text": SAFE_PROBE_CMD,
                }
            )
        )

        ack = await _recv_json(ws)
        ack_ms = (time.perf_counter() - t_send) * 1000.0
        results.append(
            CheckResult(
                f"WS ack latency (<= {TARGET_ACK_MS:.0f} ms)",
                ack.get("type") == "ack" and ack_ms <= TARGET_ACK_MS,
                f"{ack_ms:.1f} ms (seq={ack.get('seq')})",
            )
        )

        first_chunk_ms: float | None = None
        output_parts: list[str] = []
        exit_code: int | None = None
        while True:
            frame = await _recv_json(ws)
            ftype = frame.get("type")
            if ftype == "output_chunk":
                if first_chunk_ms is None:
                    first_chunk_ms = (time.perf_counter() - t_send) * 1000.0
                output_parts.append(str(frame.get("data", "")))
            elif ftype == "done":
                exit_code = int(frame.get("exit_code", -1))
                break
            elif ftype == "error":
                raise RuntimeError(f"Shell probe error: {frame.get('message')}")

        joined = "".join(output_parts)
        stream_ok = first_chunk_ms is not None and first_chunk_ms <= TARGET_STREAM_START_MS
        results.append(
            CheckResult(
                f"Shell stream start (<= {TARGET_STREAM_START_MS:.0f} ms)",
                stream_ok,
                f"{first_chunk_ms:.1f} ms" if first_chunk_ms is not None else "No output chunk",
            )
        )
        results.append(
            CheckResult(
                "Shell execution output & exit 0",
                exit_code == 0 and "bro-e2e-ok" in joined,
                f"exit_code={exit_code}",
            )
        )


async def check_resume_and_confirm(
    ws_url: str, headers: dict[str, str], results: list[CheckResult]
) -> None:
    # 1. Disconnect right after ack, reconnect with resume_stream, and Deny the pending confirm.
    task_deny = f"e2e-deny-{uuid.uuid4().hex[:8]}"
    async with websockets.connect(ws_url, additional_headers=headers, open_timeout=5.0) as ws1:
        await ws1.send(
            json.dumps(
                {
                    "type": "command",
                    "task_id": task_deny,
                    "mode": "shell",
                    "agent_mode": "safe",
                    "text": CONFIRM_PROBE_CMD,
                }
            )
        )
        ack = await _recv_json(ws1)
        ack_seq = int(ack["seq"])

    await asyncio.sleep(0.15)
    t_rec = time.perf_counter()
    async with websockets.connect(ws_url, additional_headers=headers, open_timeout=5.0) as ws2:
        await ws2.send(json.dumps({"type": "resume_stream", "last_seq": ack_seq}))
        replayed = await _recv_json(ws2)
        rec_ms = (time.perf_counter() - t_rec) * 1000.0
        resume_ok = (
            replayed.get("type") == "confirm_request"
            and replayed.get("task_id") == task_deny
            and rec_ms <= TARGET_RECONNECT_MS
        )
        results.append(
            CheckResult(
                f"Reconnect + resume_stream replay (<= {TARGET_RECONNECT_MS:.0f} ms)",
                resume_ok,
                f"{rec_ms:.1f} ms (replayed={replayed.get('type')})",
            )
        )

        await ws2.send(
            json.dumps(
                {
                    "type": "confirm_response",
                    "action_id": replayed["action_id"],
                    "approved": False,
                }
            )
        )
        denied_frame = await _recv_json(ws2)
        deny_ok = denied_frame.get("type") == "error" and "denied" in str(
            denied_frame.get("message", "")
        ).lower()
        results.append(
            CheckResult(
                "Destructive confirm (Deny path)",
                deny_ok,
                str(denied_frame.get("message", denied_frame)),
            )
        )

        # 2. Approve path and confirm_request push latency.
        task_approve = f"e2e-approve-{uuid.uuid4().hex[:8]}"
        t_push = time.perf_counter()
        await ws2.send(
            json.dumps(
                {
                    "type": "command",
                    "task_id": task_approve,
                    "mode": "shell",
                    "agent_mode": "safe",
                    "text": CONFIRM_PROBE_CMD,
                }
            )
        )
        ack2 = await _recv_json(ws2)
        assert ack2.get("type") == "ack"
        confirm_frame = await _recv_json(ws2)
        push_ms = (time.perf_counter() - t_push) * 1000.0
        results.append(
            CheckResult(
                f"Confirm push latency (<= {TARGET_CONFIRM_PUSH_MS:.0f} ms)",
                confirm_frame.get("type") == "confirm_request" and push_ms <= TARGET_CONFIRM_PUSH_MS,
                f"{push_ms:.1f} ms",
            )
        )

        await ws2.send(
            json.dumps(
                {
                    "type": "confirm_response",
                    "action_id": confirm_frame["action_id"],
                    "approved": True,
                }
            )
        )
        approve_exit: int | None = None
        while True:
            frame = await _recv_json(ws2)
            if frame.get("type") == "done":
                approve_exit = int(frame.get("exit_code", -1))
                break
            if frame.get("type") == "error":
                raise RuntimeError(f"Approved confirm command errored: {frame.get('message')}")
        results.append(
            CheckResult(
                "Destructive confirm (Approve path)",
                approve_exit == 0,
                f"exit_code={approve_exit}",
            )
        )


async def check_end_session(
    base_url: str, ws_url: str, headers: dict[str, str], results: list[CheckResult]
) -> None:
    t0 = time.perf_counter()
    ended_ack = False
    async with websockets.connect(ws_url, additional_headers=headers, open_timeout=5.0) as ws:
        await ws.send(json.dumps({"type": "end_session"}))
        frame = await _recv_json(ws)
        ended_ack = frame.get("type") == "session_ended"

    daemon_down = False
    deadline = time.perf_counter() + 3.0
    with httpx.Client(base_url=base_url, timeout=0.5) as client:
        while time.perf_counter() < deadline:
            try:
                client.get("/health", headers=headers)
            except httpx.HTTPError:
                daemon_down = True
                break
            await asyncio.sleep(0.1)

    shutdown_ms = (time.perf_counter() - t0) * 1000.0
    results.append(
        CheckResult(
            f"Remote end_session shutdown (<= {TARGET_SHUTDOWN_MS:.0f} ms)",
            ended_ack and daemon_down and shutdown_ms <= TARGET_SHUTDOWN_MS,
            f"{shutdown_ms:.1f} ms (session_ended={ended_ack}, stopped={daemon_down})",
        )
    )


async def run_suite(ip: str, port: int, api_key: str, test_shutdown: bool) -> int:
    base_url = f"http://{ip}:{port}"
    ws_url = f"ws://{ip}:{port}/ws"
    headers = {"Authorization": f"Bearer {api_key}"}
    results: list[CheckResult] = []

    check_rest_auth_and_latency(base_url, api_key, results)
    await check_ws_auth_rejection(ws_url, results)
    await check_shell_latency(ws_url, headers, results)
    await check_resume_and_confirm(ws_url, headers, results)
    if test_shutdown:
        await check_end_session(base_url, ws_url, headers, results)

    print(f"\nBrogrammer LAN E2E Results ({base_url})")
    print("-" * 72)
    passed_all = True
    for item in results:
        tag = "PASS" if item.passed else "FAIL"
        if not item.passed:
            passed_all = False
        print(f"[{tag}] {item.name:<48} {item.detail}")
    print("-" * 72)
    return 0 if passed_all else 1


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify Brogrammer host over live LAN TCP/WS.")
    parser.add_argument("--ip", required=True, help="Host LAN IP (e.g. 192.168.1.53)")
    parser.add_argument("--port", type=int, default=8765, help="Host port (default: 8765)")
    parser.add_argument(
        "--key",
        default=os.environ.get("BROGRAMMER_API_KEY", ""),
        help="Host Bearer API key (or set BROGRAMMER_API_KEY env var)",
    )
    parser.add_argument(
        "--test-shutdown",
        action="store_true",
        help="Also send end_session and verify clean daemon shutdown",
    )
    args = parser.parse_args()
    if not args.key:
        parser.error("--key (or BROGRAMMER_API_KEY) is required")
    return asyncio.run(run_suite(args.ip, args.port, args.key, args.test_shutdown))


if __name__ == "__main__":
    sys.exit(main())
