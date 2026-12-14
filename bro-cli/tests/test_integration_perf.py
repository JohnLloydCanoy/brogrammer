from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from bro_cli.runners.agent_runner import AgentMode, AgentRunner
from bro_cli.services.context_map import generate_context_map
from bro_cli.services.pairing import generate_api_key
from bro_cli.app import create_app

REPO_ROOT = Path(__file__).resolve().parents[2]
FIXTURES_DIR = REPO_ROOT / "shared" / "schemas" / "fixtures"
WS_SERVER_VALIDATOR = Draft202012Validator(
    json.loads((REPO_ROOT / "shared" / "schemas" / "ws-server.schema.json").read_text(encoding="utf-8"))
)


def test_reconnect_resume_stream_recovers_pending_confirmation(tmp_path: Path) -> None:
    target = tmp_path / "temp.txt"
    target.write_text("hello\n", encoding="utf-8")

    key = generate_api_key()
    app = create_app(
        tmp_path,
        api_key=key,
        session_boot_id="boot-confirm-replay",
        confirm_timeout_sec=10.0,
    )
    with TestClient(app) as client:
        # First connection sends destructive command, receives ack (seq=1), then disconnects
        # before handling confirm_request (seq=2).
        with client.websocket_connect("/ws", headers={"Authorization": f"Bearer {key}"}) as ws1:
            ws1.send_json(
                {
                    "type": "command",
                    "task_id": "t-rec",
                    "mode": "shell",
                    "agent_mode": "safe",
                    "text": "Remove-Item temp.txt" if os.name == "nt" else "rm temp.txt",
                }
            )
            ack = ws1.receive_json()
            WS_SERVER_VALIDATOR.validate(ack)
            assert ack["type"] == "ack"
            ack_seq = ack["seq"]

        # Reconnect and request replay from ack_seq -> recovers pending confirm_request and approves.
        with client.websocket_connect("/ws", headers={"Authorization": f"Bearer {key}"}) as ws2:
            ws2.send_json({"type": "resume_stream", "last_seq": ack_seq})
            replayed = ws2.receive_json()
            WS_SERVER_VALIDATOR.validate(replayed)
            assert replayed["type"] == "confirm_request"
            assert replayed["task_id"] == "t-rec"

            ws2.send_json(
                {
                    "type": "confirm_response",
                    "action_id": replayed["action_id"],
                    "approved": True,
                }
            )
            while True:
                frame = ws2.receive_json()
                WS_SERVER_VALIDATOR.validate(frame)
                if frame["type"] == "done":
                    assert frame["exit_code"] == 0
                    break

    assert not target.exists()


def test_conversation_id_persists_across_daemon_restart(
    tmp_path: Path, monkeypatch
) -> None:
    repo = tmp_path / "repo"
    repo.mkdir()
    monkeypatch.setenv("BROGRAMMER_HOME", str(tmp_path / "bro_home"))

    fake_agy = tmp_path / "fake_agy.py"
    fake_agy.write_text(
        """
import sys
from pathlib import Path
fixture = Path(sys.argv[1])
for raw in sys.stdin:
    if not raw.strip():
        continue
    for line in fixture.read_text(encoding="utf-8").splitlines():
        if line.strip():
            print(line, flush=True)
""".strip()
        + "\n",
        encoding="utf-8",
    )

    def builder(_mode: AgentMode, _cid: str | None) -> list[str]:
        return [sys.executable, str(fake_agy), str(FIXTURES_DIR / "agy-sample-basic.ndjson")]

    key1 = generate_api_key()
    app1 = create_app(
        repo,
        api_key=key1,
        session_boot_id="boot-before-restart",
        agent_runner=AgentRunner(repo, argv_builder=builder),
    )
    with TestClient(app1).websocket_connect(
        "/ws", headers={"Authorization": f"Bearer {key1}"}
    ) as ws:
        ws.send_json(
            {
                "type": "command",
                "task_id": "t-persist",
                "mode": "agent",
                "agent_mode": "safe",
                "text": "Reply OK",
            }
        )
        while True:
            frame = ws.receive_json()
            WS_SERVER_VALIDATOR.validate(frame)
            if frame["type"] == "done":
                break

    # Simulate full daemon restart: brand-new app, new API key, new session_boot_id.
    key2 = generate_api_key()
    app2 = create_app(repo, api_key=key2, session_boot_id="boot-after-restart")
    client2 = TestClient(app2)
    headers2 = {"Authorization": f"Bearer {key2}"}

    verify = client2.post("/pair/verify", headers=headers2).json()
    assert verify["session_boot_id"] == "boot-after-restart"
    assert verify["sessions"][0]["conversation_id"] == "0dd98e4d-9140-4106-9a63-a2106abc5b1f"

    sessions = client2.get("/sessions", headers=headers2).json()
    assert sessions["sessions"][0]["last_prompt"] == "Reply OK"


def test_performance_targets_health_ack_and_context_map(tmp_path: Path) -> None:
    key = generate_api_key()
    app = create_app(tmp_path, api_key=key, session_boot_id="boot-perf")
    client = TestClient(app)
    headers = {"Authorization": f"Bearer {key}"}

    # Warm up once, then measure /health RTT <= 100 ms.
    assert client.get("/health", headers=headers).status_code == 200
    t0 = time.perf_counter()
    res = client.get("/health", headers=headers)
    health_ms = (time.perf_counter() - t0) * 1000.0
    assert res.status_code == 200
    assert health_ms <= 100.0

    # WS ack latency <= 200 ms.
    with client.websocket_connect("/ws", headers=headers) as ws:
        t1 = time.perf_counter()
        ws.send_json(
            {
                "type": "command",
                "task_id": "t-ack-perf",
                "mode": "shell",
                "agent_mode": "safe",
                "text": "echo fast",
            }
        )
        ack = ws.receive_json()
        ack_ms = (time.perf_counter() - t1) * 1000.0
        assert ack["type"] == "ack"
        assert ack_ms <= 200.0
        while True:
            if ws.receive_json()["type"] in ("done", "error"):
                break

    # Context map generation on real workspace <= 2s.
    t2 = time.perf_counter()
    payload = generate_context_map(REPO_ROOT)
    ctx_sec = time.perf_counter() - t2
    assert len(payload["files"]) > 0
    assert ctx_sec <= 2.0
