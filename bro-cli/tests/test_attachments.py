from __future__ import annotations

import base64
import json
from pathlib import Path
from typing import Any, cast

import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from bro_cli.app import create_app
from bro_cli.services.attachments import (
    MAX_ATTACHMENTS_PER_PROMPT,
    AttachmentError,
    AttachmentStore,
    format_prompt_with_attachments,
    sanitize_attachment_filename,
)
from bro_cli.services.pairing import generate_api_key

REPO_ROOT = Path(__file__).resolve().parents[2]
REST_SCHEMA = json.loads((REPO_ROOT / "shared" / "schemas" / "rest.schema.json").read_text(encoding="utf-8"))
UPLOAD_RES_VALIDATOR = Draft202012Validator(
    {
        "$schema": REST_SCHEMA["$schema"],
        "$defs": REST_SCHEMA["$defs"],
        "$ref": "#/$defs/AttachmentUploadResponse",
    }
)


def test_sanitize_and_format_prompt_with_attachments() -> None:
    assert sanitize_attachment_filename("../../evil/my shot (1).png") == "my_shot_1_.png"
    assert sanitize_attachment_filename("..hidden") == "hidden"
    assert sanitize_attachment_filename("") == "attachment"

    rel = [".brogrammer/attachments/boot1/0123456789abcdef01234567-shot.png"]
    assert (
        format_prompt_with_attachments("fix layout", rel, provider="agy")
        == "@.brogrammer/attachments/boot1/0123456789abcdef01234567-shot.png fix layout"
    )
    assert (
        format_prompt_with_attachments("", rel, provider="claude")
        == "@.brogrammer/attachments/boot1/0123456789abcdef01234567-shot.png"
    )
    assert (
        format_prompt_with_attachments("cat", rel, provider="shell")
        == "cat .brogrammer/attachments/boot1/0123456789abcdef01234567-shot.png"
    )


def test_attachment_store_validation_limits_and_cleanup(tmp_path: Path) -> None:
    store = AttachmentStore(tmp_path, "boot-1", max_bytes=128, max_total_bytes=180)
    png_b64 = base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"a" * 32).decode("ascii")
    staged = store.stage_base64(filename="screen.png", mime_type="image/png", data_base64=png_b64)
    assert staged.abs_path.is_file()
    assert staged.rel_path.startswith(".brogrammer/attachments/boot-1/")
    assert store.resolve_rel_paths([staged.id]) == [staged.rel_path]

    # Android octet-stream fallback allows known safe source extensions.
    ts_b64 = base64.b64encode(b"export const x = 1;\n").decode("ascii")
    ts_item = store.stage_base64(
        filename="index.ts",
        mime_type="application/octet-stream",
        data_base64=ts_b64,
    )
    assert ts_item.mime_type == "text/typescript"

    # Disallowed types, invalid base64, empty data, and oversized payloads.
    with pytest.raises(AttachmentError) as bad_type:
        store.stage_base64(filename="evil.exe", mime_type="application/octet-stream", data_base64=ts_b64)
    assert bad_type.value.status_code == 415

    with pytest.raises(AttachmentError) as bad_zip:
        store.stage_base64(filename="bundle.zip", mime_type="application/zip", data_base64=ts_b64)
    assert bad_zip.value.status_code == 415

    with pytest.raises(AttachmentError) as bad_b64:
        store.stage_base64(filename="ok.txt", mime_type="text/plain", data_base64="not!base64")
    assert bad_b64.value.status_code == 400

    with pytest.raises(AttachmentError) as too_big:
        store.stage_base64(
            filename="big.txt",
            mime_type="text/plain",
            data_base64=base64.b64encode(b"x" * 200).decode("ascii"),
        )
    assert too_big.value.status_code == 413

    with pytest.raises(AttachmentError) as quota_exceeded:
        store.stage_base64(
            filename="quota.txt",
            mime_type="text/plain",
            data_base64=base64.b64encode(b"y" * 125).decode("ascii"),
        )
    assert quota_exceeded.value.status_code == 413

    # Stale prior-boot cleanup leaves active session dir intact; cleanup removes it.
    stale_dir = tmp_path / ".brogrammer" / "attachments" / "old-boot"
    stale_dir.mkdir(parents=True)
    (stale_dir / "old.txt").write_text("stale", encoding="utf-8")
    store.cleanup_stale()
    assert not stale_dir.exists()
    assert staged.abs_path.is_file()

    store.cleanup()
    assert not staged.abs_path.exists()
    with pytest.raises(KeyError):
        store.resolve_rel_paths([staged.id])


def test_post_attachments_auth_body_cap_and_ws_forwarding(tmp_path: Path) -> None:
    key = generate_api_key()
    headers = {"Authorization": f"Bearer {key}"}

    captured_texts: list[str] = []

    class _FakeTerminalManager:
        def __init__(self) -> None:
            self._emit = None

        def set_emit(self, emit) -> None:
            self._emit = emit

        def set_client_connected(self, _connected: bool) -> None:
            pass

        def list_tabs(self) -> list[dict]:
            return []

        async def submit_chat_prompt_guarded(
            self,
            _tab_id: str,
            text: str,
            *,
            sensitive: bool = False,
            attachment_paths=(),
        ) -> None:
            assert not sensitive
            captured_texts.append(
                format_prompt_with_attachments(text, attachment_paths, provider="agy")
            )

        async def kill_all(self) -> None:
            pass

    app = create_app(tmp_path, api_key=key, terminal_manager=cast(Any, _FakeTerminalManager()))
    with TestClient(app) as client:
        # Unauthenticated upload fails with 401.
        large_payload = {
            "filename": "large.png",
            "mime_type": "image/png",
            "data_base64": base64.b64encode(b"P" * (300 * 1024)).decode("ascii"),
        }
        assert client.post("/attachments", json=large_payload).status_code == 401

        # Authenticated upload > 256 KiB succeeds on /attachments.
        res = client.post("/attachments", headers=headers, json=large_payload)
        assert res.status_code == 201, res.text
        data = res.json()
        UPLOAD_RES_VALIDATOR.validate(data)
        assert data["size_bytes"] == 300 * 1024

        # Regular routes still enforce the 256 KiB cap.
        oversized_regular = client.post(
            "/pair/exchange",
            json={"pin": "123456", "device_name": "x" * (300 * 1024)},
        )
        assert oversized_regular.status_code == 413

        with client.websocket_connect("/ws", headers=headers) as ws:
            # Empty text with valid attachment_ids succeeds.
            ws.send_json(
                {
                    "type": "terminal_chat_submit",
                    "tab_id": "tab-1",
                    "text": "",
                    "attachment_ids": [data["id"]],
                }
            )
            # Unknown attachment id returns an explicit error frame.
            ws.send_json(
                {
                    "type": "terminal_chat_submit",
                    "tab_id": "tab-1",
                    "text": "check",
                    "attachment_ids": ["f" * 24],
                }
            )
            err = ws.receive_json()
            assert err["type"] == "error"
            assert "Unknown or expired attachment id" in err["message"]

    assert captured_texts == [f"@{data['rel_path']}"]
    assert MAX_ATTACHMENTS_PER_PROMPT == 5
