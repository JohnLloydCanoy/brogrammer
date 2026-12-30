from __future__ import annotations

import asyncio
import json
from collections.abc import Awaitable
from typing import TYPE_CHECKING, Any

from fastapi import (
    APIRouter,
    Depends,
    FastAPI,
    Header,
    HTTPException,
    Query,
    Request,
    Response,
    WebSocket,
    WebSocketDisconnect,
    status,
)

from bro_cli.api.auth import verify_bearer_token
from bro_cli.api.schemas import (
    AttachmentUploadBody,
    AttachmentUploadResponse,
    CreateSkillBody,
    FileContentResponse,
    PairExchangeBody,
    TerminalProvider,
)
from bro_cli.common import utc_now_iso
from bro_cli.services.agy_info import AgyInfoError
from bro_cli.services.attachments import AttachmentError
from bro_cli.services.cli_models import get_provider_models
from bro_cli.services.context_map import generate_context_map, load_or_generate_context_map
from bro_cli.services.file_reader import FileReadError, read_project_file
from bro_cli.services.skills import CommandProvider, SkillScope, create_skill, discover_slash_commands
from bro_cli.services.state import (
    DEFAULT_SESSION_RETENTION_HOURS,
    MAX_SESSION_RETENTION_HOURS,
    prune_expired_sessions,
)

if TYPE_CHECKING:
    from bro_cli.app import ServerState


async def _query_agy_info(
    state: ServerState,
    label: str,
    coro: Awaitable[dict[str, Any]],
) -> dict[str, Any]:
    try:
        return await coro
    except AgyInfoError as exc:
        state.activity_log.log("ERR", f"Failed to query agy {label}: {exc}")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc


def build_pairing_router(state: ServerState) -> APIRouter:
    """Build unauthenticated LAN PIN-exchange route (the sole unauthenticated mutation route)."""
    router = APIRouter()

    @router.post("/pair/exchange")
    async def pair_exchange(body: PairExchangeBody, request: Request) -> dict[str, Any]:
        pin_manager = state.pairing_pin_manager
        if pin_manager is None:
            raise HTTPException(
                status_code=status.HTTP_410_GONE,
                detail="PIN pairing is not enabled on this host. Use QR pairing instead.",
            )
        client_ip = request.client.host if request.client else "unknown"
        outcome = pin_manager.verify_and_consume(body.pin, client_ip)
        if outcome == "invalid":
            state.activity_log.log("ERR", f"Rejected invalid pairing PIN from {client_ip}")
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Invalid pairing PIN.",
            )
        if outcome == "ip_locked":
            state.activity_log.log("ERR", f"Blocked pairing PIN attempts from {client_ip}")
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many failed PIN attempts from this device.",
            )
        if outcome in ("expired", "locked"):
            state.activity_log.log("ERR", f"Pairing PIN unavailable ({outcome}) for {client_ip}")
            raise HTTPException(
                status_code=status.HTTP_410_GONE,
                detail="Pairing PIN expired or locked. Restart `brogrammer start` for a new PIN.",
            )

        saved_sessions = await asyncio.to_thread(
            prune_expired_sessions, state.project_root, DEFAULT_SESSION_RETENTION_HOURS
        )
        device_label = f" ({body.device_name})" if body.device_name else ""
        state.activity_log.log("PAIR", f"Paired mobile client via PIN from {client_ip}{device_label}")
        payload: dict[str, Any] = {
            "key": state.api_key,
            "host_id": state.host_id,
            "project_id": state.project_id,
            "project_name": state.project_root.name,
            "session_boot_id": state.session_boot_id,
            "sessions": saved_sessions,
        }
        if state.tls_fingerprint is not None:
            payload["tls_fp"] = state.tls_fingerprint
        return payload

    return router


def build_rest_router(state: ServerState) -> APIRouter:
    """Build authenticated REST routes for pairing, sessions, context, models, usage, and skills."""

    def require_auth(request: Request, authorization: str | None = Header(default=None)) -> None:
        client_ip = request.client.host if request.client else "unknown"
        retry_after = str(max(1, int(state.auth_rate_limiter.window_sec)))
        if state.auth_rate_limiter.is_limited(client_ip):
            state.activity_log.log("ERR", f"Blocked rate-limited HTTP request from {client_ip}")
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many failed authentication attempts. Try again later.",
                headers={"Retry-After": retry_after},
            )
        if not verify_bearer_token(authorization, state.api_key):
            if state.auth_rate_limiter.record_failure(client_ip):
                state.activity_log.log("ERR", f"Rate-limited HTTP auth failures from {client_ip}")
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Too many failed authentication attempts. Try again later.",
                    headers={"Retry-After": retry_after},
                )
            state.activity_log.log("ERR", "Rejected unauthorized HTTP request")
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or missing Bearer token.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        state.auth_rate_limiter.reset(client_ip)

    router = APIRouter(dependencies=[Depends(require_auth)])

    @router.get("/health")
    async def health() -> dict[str, Any]:
        return {"status": "ok", "session_boot_id": state.session_boot_id}

    @router.post("/pair/verify")
    async def pair_verify(
        max_age_hours: float = Query(
            default=DEFAULT_SESSION_RETENTION_HOURS,
            ge=0.0,
            le=MAX_SESSION_RETENTION_HOURS,
        ),
    ) -> dict[str, Any]:
        saved_sessions = await asyncio.to_thread(
            prune_expired_sessions, state.project_root, max_age_hours
        )
        state.activity_log.log(
            "PAIR", f"Mobile client verified pairing ({len(saved_sessions)} saved session(s))"
        )
        return {
            "host_id": state.host_id,
            "project_id": state.project_id,
            "project_name": state.project_root.name,
            "session_boot_id": state.session_boot_id,
            "sessions": saved_sessions,
        }

    @router.get("/terminals")
    async def terminals() -> dict[str, Any]:
        return {"terminals": state.terminal_manager.list_tabs()}

    @router.get("/sessions")
    async def sessions(
        max_age_hours: float = Query(
            default=DEFAULT_SESSION_RETENTION_HOURS,
            ge=0.0,
            le=MAX_SESSION_RETENTION_HOURS,
        ),
    ) -> dict[str, Any]:
        remaining = await asyncio.to_thread(
            prune_expired_sessions, state.project_root, max_age_hours
        )
        return {"sessions": remaining}

    @router.get("/context-map")
    async def context_map(refresh: bool = Query(default=False)) -> dict[str, Any]:
        loader = generate_context_map if refresh else load_or_generate_context_map
        return await asyncio.to_thread(loader, state.project_root)

    @router.get("/file", response_model=FileContentResponse)
    async def file_content(
        response: Response,
        path: str = Query(..., min_length=1),
        allow_images: bool = Query(default=False),
    ) -> FileContentResponse:
        response.headers["Cache-Control"] = "no-store"
        try:
            return await asyncio.to_thread(
                read_project_file, state.project_root, path, allow_images=allow_images
            )
        except FileReadError as exc:
            raise HTTPException(
                status_code=exc.status_code,
                detail=exc.detail,
                headers={"Cache-Control": "no-store"},
            ) from exc

    @router.post(
        "/attachments",
        response_model=AttachmentUploadResponse,
        status_code=status.HTTP_201_CREATED,
    )
    async def upload_attachment(body: AttachmentUploadBody) -> AttachmentUploadResponse:
        try:
            staged = await asyncio.to_thread(
                state.attachment_store.stage_base64,
                filename=body.filename,
                mime_type=body.mime_type,
                data_base64=body.data_base64,
            )
        except AttachmentError as exc:
            raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
        state.activity_log.log(
            "HOST", f"Staged attachment {staged.filename} ({staged.size_bytes} B)"
        )
        return AttachmentUploadResponse(
            id=staged.id,
            filename=staged.filename,
            mime_type=staged.mime_type,
            size_bytes=staged.size_bytes,
            rel_path=staged.rel_path,
        )

    @router.get("/models")
    async def models(
        provider: CommandProvider = Query(default="agy"),
        refresh: bool = False,
    ) -> dict[str, Any]:
        if provider == "agy":
            return await _query_agy_info(state, "models", state.agy_info.get_models(refresh=refresh))
        return await get_provider_models(
            provider,
            state.agy_info,
            refresh=refresh,
            project_root=state.project_root,
        )

    @router.get("/usage")
    async def usage(
        provider: TerminalProvider = Query(default="agy"),
    ) -> dict[str, Any]:
        if provider != "agy":
            return {"fetched_at": utc_now_iso(), "buckets": []}
        return await _query_agy_info(state, "usage", state.agy_info.get_usage())

    @router.get("/commands")
    async def commands(
        provider: CommandProvider = Query(default="agy"),
    ) -> dict[str, Any]:
        discovered = await asyncio.to_thread(
            discover_slash_commands,
            state.project_root,
            provider=provider,
            user_config_dir=state.user_config_dir,
        )
        return {"fetched_at": utc_now_iso(), "commands": discovered}

    @router.post("/skills", status_code=status.HTTP_201_CREATED)
    async def create_custom_skill(body: CreateSkillBody) -> dict[str, Any]:
        scope: SkillScope = body.scope
        try:
            created = await asyncio.to_thread(
                create_skill,
                state.project_root,
                name=body.name,
                description=body.description,
                instructions=body.instructions,
                scope=scope,
                overwrite=body.overwrite,
                user_config_dir=state.user_config_dir,
            )
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=str(exc),
            ) from exc
        except FileExistsError as exc:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=str(exc),
            ) from exc

        if state.ws_manager.active_task_id is None:
            await asyncio.to_thread(state.agent_runner.invalidate_idle_process)
        state.activity_log.log("HOST", f"Created {scope} skill {created['command']['trigger']}")
        return created

    return router


def register_ws_route(app: FastAPI, state: ServerState) -> None:
    """Register the authenticated `/ws` endpoint on the FastAPI app."""

    @app.websocket("/ws")
    async def websocket_endpoint(websocket: WebSocket) -> None:
        client_host = websocket.client.host if websocket.client else "unknown"
        if state.auth_rate_limiter.is_limited(client_host):
            state.activity_log.log(
                "ERR", f"Blocked rate-limited WebSocket connection from {client_host}"
            )
            await websocket.close(
                code=status.WS_1008_POLICY_VIOLATION,
                reason="Too many failed authentication attempts",
            )
            return
        if not verify_bearer_token(websocket.headers.get("authorization"), state.api_key):
            limited = state.auth_rate_limiter.record_failure(client_host)
            reason = "Too many failed authentication attempts" if limited else "Unauthorized"
            state.activity_log.log(
                "ERR", f"Rejected unauthorized WebSocket connection from {client_host}"
            )
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason=reason)
            return
        state.auth_rate_limiter.reset(client_host)

        await websocket.accept()
        state.activity_log.log("WS", f"Mobile connected ({client_host})")
        defer_live = websocket.query_params.get("resume") == "1"
        await state.ws_manager.attach_exclusive(websocket, defer_live=defer_live)
        try:
            while True:
                message = await websocket.receive()
                if message.get("type") == "websocket.disconnect":
                    break
                if message.get("bytes") is not None:
                    await state.ws_manager.emit(
                        {"type": "error", "message": "binary WebSocket frames are not supported"}
                    )
                    continue
                text = message.get("text")
                if not isinstance(text, str):
                    await state.ws_manager.emit(
                        {"type": "error", "message": "invalid WebSocket frame"}
                    )
                    continue
                if len(text.encode("utf-8")) > state.max_ws_message_bytes:
                    await state.ws_manager.emit(
                        {
                            "type": "error",
                            "message": (
                                f"WebSocket frame exceeds {state.max_ws_message_bytes} byte limit"
                            ),
                        }
                    )
                    continue
                try:
                    raw = json.loads(text)
                except ValueError:
                    await state.ws_manager.emit({"type": "error", "message": "invalid JSON frame"})
                    continue
                keep_open = await state.ws_manager.handle_raw_message(raw)
                if not keep_open:
                    await websocket.close(code=status.WS_1000_NORMAL_CLOSURE)
                    break
        except WebSocketDisconnect:
            return
        finally:
            state.ws_manager.detach(websocket)
            state.activity_log.log("WS", f"Mobile disconnected ({client_host})")
