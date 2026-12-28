from __future__ import annotations

import asyncio
import json
import logging
import os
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


_EFFORT_LABELS: dict[str, str] = {
    "none": "None",
    "low": "Low",
    "medium": "Medium",
    "high": "High",
    "xhigh": "XHigh",
    "max": "Max",
}
_EFFORT_ALIASES: dict[str, str] = {
    "minimal": "low",
    "med": "medium",
    "extra_high": "xhigh",
    "extrahigh": "xhigh",
}


def _normalize_effort_pair(raw: str) -> tuple[str, str] | None:
    cleaned = raw.strip().lower().replace("-", "_").replace(" ", "_")
    key = _EFFORT_ALIASES.get(cleaned, cleaned)
    label = _EFFORT_LABELS.get(key)
    if label is None:
        return None
    return (key, label)


def _expand_model_efforts(
    models: list[tuple[str, str, tuple[tuple[str, str], ...]]],
    *,
    id_prefix: str = "",
) -> list[dict[str, str]]:
    expanded: list[dict[str, str]] = []
    seen_ids: set[str] = set()
    for slug, label, efforts in models:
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


def _dedupe_strings(values: list[str], *, exclude: set[str] | None = None) -> list[str]:
    seen: set[str] = set(exclude or ())
    out: list[str] = []
    for raw in values:
        item = raw.strip()
        lowered = item.lower()
        if not item or lowered in seen:
            continue
        seen.add(lowered)
        out.append(item)
    return out


def _read_claude_config_models(user_dir: Path, project_root: Path | None) -> list[str]:
    found: list[str] = []
    for env_key in ("ANTHROPIC_MODEL", "CLAUDE_MODEL"):
        val = os.environ.get(env_key, "").strip()
        if val:
            found.append(val)

    settings_paths: list[Path] = []
    if project_root is not None:
        settings_paths.extend(
            [
                project_root / ".claude" / "settings.local.json",
                project_root / ".claude" / "settings.json",
            ]
        )
    settings_paths.extend([user_dir / "settings.local.json", user_dir / "settings.json"])

    for settings_path in settings_paths:
        if not settings_path.is_file():
            continue
        try:
            data = json.loads(settings_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            logger.warning("Failed to read Claude settings %s: %s", settings_path, exc)
            continue
        if not isinstance(data, dict):
            continue
        raw_model = data.get("model")
        if isinstance(raw_model, str) and raw_model.strip():
            found.append(raw_model.strip())
        available = data.get("availableModels")
        if isinstance(available, list):
            for entry in available:
                if isinstance(entry, str) and entry.strip():
                    found.append(entry.strip())

    return _dedupe_strings(found, exclude={"default"})


def _read_codex_config_models(user_dir: Path, project_root: Path | None) -> list[str]:
    found: list[str] = []
    env_model = os.environ.get("CODEX_MODEL", "").strip()
    if env_model:
        found.append(env_model)

    config_paths: list[Path] = []
    if project_root is not None:
        config_paths.append(project_root / ".codex" / "config.toml")
    config_paths.append(user_dir / "config.toml")

    for config_path in config_paths:
        if not config_path.is_file():
            continue
        try:
            data = tomllib.loads(config_path.read_text(encoding="utf-8"))
        except (OSError, tomllib.TOMLDecodeError) as exc:
            logger.warning("Failed to read Codex config %s: %s", config_path, exc)
            continue
        raw_model = data.get("model")
        if isinstance(raw_model, str) and raw_model.strip():
            found.append(raw_model.strip())
        profiles = data.get("profiles")
        if isinstance(profiles, dict):
            for profile in profiles.values():
                if isinstance(profile, dict):
                    p_model = profile.get("model")
                    if isinstance(p_model, str) and p_model.strip():
                        found.append(p_model.strip())

    return _dedupe_strings(found)


def _parse_codex_efforts(item: dict[str, Any]) -> tuple[tuple[str, str], ...]:
    raw_levels = item.get("supported_reasoning_levels")
    if not isinstance(raw_levels, list):
        raw_levels = item.get("reasoning_efforts")
    if not isinstance(raw_levels, list):
        return _CODEX_EFFORTS
    parsed: list[tuple[str, str]] = []
    seen: set[str] = set()
    for entry in raw_levels:
        raw_name = (
            entry
            if isinstance(entry, str)
            else entry.get("effort")
            if isinstance(entry, dict) and isinstance(entry.get("effort"), str)
            else None
        )
        if not raw_name:
            continue
        pair = _normalize_effort_pair(raw_name)
        if pair is None or pair[0] in seen:
            continue
        seen.add(pair[0])
        parsed.append(pair)
    return tuple(parsed) if parsed else _CODEX_EFFORTS


def _read_codex_models_cache(
    user_dir: Path,
) -> list[tuple[str, str, tuple[tuple[str, str], ...]]]:
    cache_path = user_dir / "models_cache.json"
    if not cache_path.is_file():
        return []
    try:
        data = json.loads(cache_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        logger.warning("Failed to read Codex models cache %s: %s", cache_path, exc)
        return []
    raw_models = (
        data.get("models")
        if isinstance(data, dict)
        else data
        if isinstance(data, list)
        else None
    )
    if not isinstance(raw_models, list):
        return []
    entries: list[tuple[str, str, tuple[tuple[str, str], ...]]] = []
    seen: set[str] = set()
    for item in raw_models:
        if not isinstance(item, dict):
            continue
        if str(item.get("visibility") or "").strip().lower() == "hide":
            continue
        if item.get("hidden") is True:
            continue
        slug_raw = item.get("slug") or item.get("id")
        if not isinstance(slug_raw, str) or not slug_raw.strip():
            continue
        slug = slug_raw.strip()
        if slug.lower() in seen:
            continue
        seen.add(slug.lower())
        display_raw = item.get("display_name") or item.get("name") or slug
        display_name = display_raw.strip() if isinstance(display_raw, str) and display_raw.strip() else slug
        efforts = _parse_codex_efforts(item)
        entries.append((slug, display_name, efforts))
    return entries


def discover_claude_models(
    claude_user_dir: Path | None = None,
    *,
    project_root: Path | None = None,
) -> list[dict[str, str]]:
    """Return selectable Claude Code model aliases and efforts, including dynamic config."""
    user_dir = (claude_user_dir or Path.home() / ".claude").resolve()
    configured = _read_claude_config_models(user_dir, project_root)
    known = {slug.lower() for slug, _ in _CLAUDE_ALIASES}
    entries: list[tuple[str, str, tuple[tuple[str, str], ...]]] = [
        (slug, slug, _CLAUDE_EFFORTS)
        for slug in configured
        if slug.lower() not in known
    ]
    entries.extend((slug, label, _CLAUDE_EFFORTS) for slug, label in _CLAUDE_ALIASES)
    return _expand_model_efforts(entries, id_prefix="claude-")


def discover_codex_models(
    codex_user_dir: Path | None = None,
    *,
    project_root: Path | None = None,
) -> list[dict[str, str]]:
    """Return selectable Codex CLI models and reasoning efforts from cache, config, or defaults."""
    user_dir = (codex_user_dir or Path.home() / ".codex").resolve()
    cached = _read_codex_models_cache(user_dir)
    catalog = (
        cached
        if cached
        else [(slug, label, _CODEX_EFFORTS) for slug, label in _CODEX_MODELS]
    )
    by_slug = {item[0].lower(): item for item in catalog}
    configured = _read_codex_config_models(user_dir, project_root)

    entries: list[tuple[str, str, tuple[tuple[str, str], ...]]] = []
    emitted: set[str] = set()
    for slug in configured:
        key = slug.lower()
        if key in emitted:
            continue
        emitted.add(key)
        entries.append(by_slug.get(key, (slug, slug, _CODEX_EFFORTS)))
    for item in catalog:
        key = item[0].lower()
        if key in emitted:
            continue
        emitted.add(key)
        entries.append(item)
    return _expand_model_efforts(entries)


async def get_provider_models(
    provider: CommandProvider,
    agy_info: AgyInfoService,
    *,
    refresh: bool = False,
    claude_user_dir: Path | None = None,
    codex_user_dir: Path | None = None,
    project_root: Path | None = None,
) -> dict[str, Any]:
    """Resolve model options for agy, claude, or codex."""
    if provider == "agy":
        return await agy_info.get_models(refresh=refresh)
    if provider == "claude":
        models = await asyncio.to_thread(
            discover_claude_models, claude_user_dir, project_root=project_root
        )
        return {"fetched_at": utc_now_iso(), "models": models}
    models = await asyncio.to_thread(
        discover_codex_models, codex_user_dir, project_root=project_root
    )
    return {"fetched_at": utc_now_iso(), "models": models}
