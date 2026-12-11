from __future__ import annotations

import asyncio
import logging
import re
import shutil
import time
from collections.abc import Awaitable, Callable
from datetime import datetime, timezone
from typing import Any

from bro_cli.daemon import terminate_process_tree

logger = logging.getLogger(__name__)

DEFAULT_AGY_INFO_TIMEOUT_SEC = 8.0
DEFAULT_MODELS_CACHE_TTL_SEC = 300.0

_PERCENT_RE = re.compile(r"(\d+)\s*%")

CommandRunner = Callable[[list[str], float], Awaitable[tuple[int, str, str]]]


class AgyInfoError(RuntimeError):
    """Raised when querying `agy models` or `agy usage` fails."""


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def parse_agy_models(output: str) -> list[dict[str, str]]:
    """Parse TSV `<id>\\t<display_name>` lines from `agy models` output."""
    models: list[dict[str, str]] = []
    seen_ids: set[str] = set()
    for raw_line in output.splitlines():
        if "\t" not in raw_line:
            continue
        model_id, display_name = (part.strip() for part in raw_line.split("\t", 1))
        if not model_id or not display_name or model_id in seen_ids:
            continue
        seen_ids.add(model_id)
        models.append({"id": model_id, "display_name": display_name})
    return models


def _classify_usage_metric(metric: str) -> str | None:
    lowered = metric.lower()
    if "five hour" in lowered or "5h" in lowered or "5-hour" in lowered:
        return "five_hour"
    if "weekly" in lowered:
        return "weekly"
    return None


def parse_agy_usage(output: str) -> list[dict[str, Any]]:
    """Parse TSV `<group>\\t<metric>\\t<percent>\\t<reset?>` lines from `agy usage`."""
    buckets: dict[str, dict[str, Any]] = {}
    for raw_line in output.splitlines():
        if "\t" not in raw_line:
            continue
        parts = raw_line.split("\t")
        if len(parts) < 3:
            continue
        group = parts[0].strip()
        window_key = _classify_usage_metric(parts[1].strip())
        match = _PERCENT_RE.search(parts[2].strip())
        if not group or window_key is None or match is None:
            continue
        percent = int(match.group(1))
        if percent < 0 or percent > 100:
            continue
        reset_at = parts[3].strip() if len(parts) > 3 else ""
        bucket = buckets.setdefault(
            group,
            {"group": group, "five_hour": None, "weekly": None},
        )
        bucket[window_key] = {
            "remaining_percent": percent,
            "reset_at": reset_at or None,
        }
    return list(buckets.values())


def format_quota_summary(usage: dict[str, Any]) -> str:
    """Format a compact single-line summary for Live Activity Log `[QUOTA]` events."""
    buckets = usage.get("buckets")
    if not isinstance(buckets, list) or not buckets:
        return "unavailable"
    parts: list[str] = []
    for bucket in buckets:
        if not isinstance(bucket, dict):
            continue
        group = str(bucket.get("group") or "").strip()
        if not group:
            continue
        metrics: list[str] = []
        five_hour = bucket.get("five_hour")
        if isinstance(five_hour, dict) and "remaining_percent" in five_hour:
            metrics.append(f"5h {five_hour['remaining_percent']}%")
        weekly = bucket.get("weekly")
        if isinstance(weekly, dict) and "remaining_percent" in weekly:
            metrics.append(f"Wk {weekly['remaining_percent']}%")
        if metrics:
            parts.append(f"{group} {' · '.join(metrics)}")
    return " | ".join(parts) if parts else "unavailable"


async def _default_run_cmd(argv: list[str], timeout_sec: float) -> tuple[int, str, str]:
    subcommand = argv[1] if len(argv) > 1 else argv[0]
    try:
        proc = await asyncio.create_subprocess_exec(
            *argv,
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
    except FileNotFoundError as exc:
        raise AgyInfoError("agy CLI is not installed or not on PATH.") from exc

    try:
        stdout_bytes, stderr_bytes = await asyncio.wait_for(
            proc.communicate(),
            timeout=timeout_sec,
        )
    except asyncio.TimeoutError as exc:
        if proc.returncode is None and proc.pid is not None:
            terminate_process_tree(proc.pid, timeout=1.5)
        await proc.wait()
        raise AgyInfoError(f"agy {subcommand} timed out after {timeout_sec:.0f}s.") from exc

    return (
        proc.returncode or 0,
        stdout_bytes.decode("utf-8", errors="replace"),
        stderr_bytes.decode("utf-8", errors="replace"),
    )


class AgyInfoService:
    """Async wrapper over `agy models` (with TTL cache) and `agy usage`."""

    def __init__(
        self,
        *,
        agy_bin: str = "agy",
        timeout_sec: float = DEFAULT_AGY_INFO_TIMEOUT_SEC,
        models_cache_ttl_sec: float = DEFAULT_MODELS_CACHE_TTL_SEC,
        run_cmd: CommandRunner | None = None,
        clock: Callable[[], float] | None = None,
    ) -> None:
        self.agy_bin = agy_bin
        self.timeout_sec = timeout_sec
        self.models_cache_ttl_sec = models_cache_ttl_sec
        self._run_cmd = run_cmd or _default_run_cmd
        self._clock = clock or time.monotonic
        self._models_cache: dict[str, Any] | None = None
        self._models_cached_at: float | None = None

    def _resolve_bin(self) -> str:
        return shutil.which(self.agy_bin) or self.agy_bin

    async def get_models(self, *, refresh: bool = False) -> dict[str, Any]:
        now = self._clock()
        if (
            not refresh
            and self._models_cache is not None
            and self._models_cached_at is not None
            and (now - self._models_cached_at) < self.models_cache_ttl_sec
        ):
            return self._models_cache

        code, stdout, stderr = await self._run_cmd(
            [self._resolve_bin(), "models"], self.timeout_sec
        )
        if code != 0:
            detail = stderr.strip() or f"agy models failed (exit {code})"
            raise AgyInfoError(detail)

        models = parse_agy_models(stdout)
        if not models:
            raise AgyInfoError("agy models returned no model entries.")

        payload: dict[str, Any] = {"fetched_at": _utc_now_iso(), "models": models}
        self._models_cache = payload
        self._models_cached_at = self._clock()
        return payload

    async def get_usage(self) -> dict[str, Any]:
        code, stdout, stderr = await self._run_cmd(
            [self._resolve_bin(), "usage"], self.timeout_sec
        )
        if code != 0:
            detail = stderr.strip() or f"agy usage failed (exit {code})"
            raise AgyInfoError(detail)

        buckets = parse_agy_usage(stdout)
        if not buckets:
            raise AgyInfoError("agy usage returned no quota entries.")

        return {"fetched_at": _utc_now_iso(), "buckets": buckets}
