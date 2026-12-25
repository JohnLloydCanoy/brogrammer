from __future__ import annotations

import asyncio
import json
import logging
import tomllib
from pathlib import Path
from typing import Any

from bro_cli.common import utc_now_iso
from bro_cli.services.agy_info import AgyInfoService
from bro_cli.services.skills import CommandProvider

logger = logging.getLogger(__name__)

_CLAUDE_ALIASES: tuple[tuple[str, str], ...] = (
    ("opus", "Claude Opus"),
    ("sonnet", "Claude Sonnet"),
    ("haiku", "Claude Haiku"),
)
_CLAUDE_EFFORTS: tuple[tuple[str, str], ...] = (
    ("low", "Low"),
    ("medium", "Medium"),
    ("high", "High"),
    ("xhigh", "XHigh"),
    ("max", "Max"),
)

_CODEX_MODELS: tuple[tuple[str, str], ...] = (
    ("gpt-5.4", "GPT-5.4"),
    ("gpt-5.3-codex", "GPT-5.3 Codex"),
    ("gpt-5.2-codex", "GPT-5.2 Codex"),
    ("gpt-5.1-codex-max", "GPT-5.1 Codex Max"),
    ("gpt-5.1-codex-mini", "GPT-5.1 Codex Mini"),
)
_CODEX_EFFORTS: tuple[tuple[str, str], ...] = (
    ("low", "Low"),
    ("medium", "Medium"),
    ("high", "High"),
    ("xhigh", "XHigh"),
)


def _expand_model_efforts(
    models: list[tuple[str, str]],
    efforts: tuple[tuple[str, str], ...],
    *,
    id_prefix: str = "",
) -> list[dict[str, str]]:
    expanded: list[dict[str, str]] = []
    seen_ids: set[str] = set()
    for slug, label in models:
        for effort_key, effort_label in efforts:
            model_id = f"{id_prefix}{slug}@{effort_key}"
            if model_id in seen_ids:
                continue
            seen_ids.add(model_id)
            expanded.append(
                {
                    "id": model_id,
                    "display_name": f"{label} ({effort_label})",
                }
            )
    return expanded


def _read_claude_custom_model(user_dir: Path) -> str | None:
    settings_path = user_dir / "settings.json"
    if not settings_path.is_file():
        return None
    try:
        data = json.loads(settings_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        logger.warning("Failed to read Claude settings %s: %s", settings_path, exc)
        return None
    if not isinstance(data, dict):
        return None
    raw = data.get("model")
    if isinstance(raw, str) and raw.strip():
        return raw.strip()
    return None


def _read_codex_custom_model(user_dir: Path) -> str | None:
    config_path = user_dir / "config.toml"
    if not config_path.is_file():
        return None
    try:
        data = tomllib.loads(config_path.read_text(encoding="utf-8"))
    except (OSError, tomllib.TOMLDecodeError) as exc:
        logger.warning("Failed to read Codex config %s: %s", config_path, exc)
        return None
    raw = data.get("model")
    if isinstance(raw, str) and raw.strip():
        return raw.strip()
    return None


def discover_claude_models(claude_user_dir: Path | None = None) -> list[dict[str, str]]:
    """Return selectable Claude Code model aliases and efforts, including user config."""
    user_dir = (claude_user_dir or Path.home() / ".claude").resolve()
    entries: list[tuple[str, str]] = []
    custom = _read_claude_custom_model(user_dir)
    known = {slug.lower() for slug, _ in _CLAUDE_ALIASES} | {"default"}
    if custom and custom.lower() not in known:
        entries.append((custom, custom))
    entries.extend(_CLAUDE_ALIASES)
    return _expand_model_efforts(entries, _CLAUDE_EFFORTS, id_prefix="claude-")


def discover_codex_models(codex_user_dir: Path | None = None) -> list[dict[str, str]]:
    """Return selectable Codex CLI models and reasoning efforts, including user config."""
    user_dir = (codex_user_dir or Path.home() / ".codex").resolve()
    entries: list[tuple[str, str]] = []
    custom = _read_codex_custom_model(user_dir)
    known = {slug.lower() for slug, _ in _CODEX_MODELS}
    if custom and custom.lower() not in known:
        entries.append((custom, custom))
    entries.extend(_CODEX_MODELS)
    return _expand_model_efforts(entries, _CODEX_EFFORTS)


async def get_provider_models(
    provider: CommandProvider,
    agy_info: AgyInfoService,
    *,
    refresh: bool = False,
    claude_user_dir: Path | None = None,
    codex_user_dir: Path | None = None,
) -> dict[str, Any]:
    """Resolve model options for agy, claude, or codex."""
    if provider == "agy":
        return await agy_info.get_models(refresh=refresh)
    if provider == "claude":
        models = await asyncio.to_thread(discover_claude_models, claude_user_dir)
        return {"fetched_at": utc_now_iso(), "models": models}
    models = await asyncio.to_thread(discover_codex_models, codex_user_dir)
    return {"fetched_at": utc_now_iso(), "models": models}
