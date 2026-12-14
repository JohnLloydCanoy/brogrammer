from __future__ import annotations

import asyncio

import pytest

from bro_cli.services.agy_info import (
    AgyInfoError,
    AgyInfoService,
    format_quota_summary,
    parse_agy_models,
    parse_agy_usage,
)

SAMPLE_MODELS_OUTPUT = """Fetching available models...
gemini-4-neon-high\tGemini 4 Neon (High)
gemini-4-neon-high\tGemini 4 Neon (High)
gemini-4-neon-medium\tGemini 4 Neon (Medium)
gemini-pro-orchestrator\tOrchestrator (Carbon)
claude-opus-5-5-high\tClaude Opus 5.5 (High)
"""

SAMPLE_USAGE_OUTPUT = """Gemini Models\tWeekly Limit Remaining\t49%\t2026-12-13T08:14:22Z
Gemini Models\tFive Hour Limit Remaining\t48%\t2026-12-11T04:36:37Z
Claude and GPT models\tWeekly Limit Remaining\t55%\t2026-12-17T03:27:23Z
Claude and GPT models\tFive Hour Limit Remaining\t100%\t
"""


def test_parse_agy_models_and_dedup() -> None:
    parsed = parse_agy_models(SAMPLE_MODELS_OUTPUT)
    assert parsed == [
        {"id": "gemini-4-neon-high", "display_name": "Gemini 4 Neon (High)"},
        {"id": "gemini-4-neon-medium", "display_name": "Gemini 4 Neon (Medium)"},
        {"id": "gemini-pro-orchestrator", "display_name": "Orchestrator (Carbon)"},
        {"id": "claude-opus-5-5-high", "display_name": "Claude Opus 5.5 (High)"},
    ]


def test_parse_agy_usage_handles_blank_reset_at_100_percent() -> None:
    buckets = parse_agy_usage(SAMPLE_USAGE_OUTPUT)
    assert buckets == [
        {
            "group": "Gemini Models",
            "five_hour": {"remaining_percent": 48, "reset_at": "2026-12-11T04:36:37Z"},
            "weekly": {"remaining_percent": 49, "reset_at": "2026-12-13T08:14:22Z"},
        },
        {
            "group": "Claude and GPT models",
            "five_hour": {"remaining_percent": 100, "reset_at": None},
            "weekly": {"remaining_percent": 55, "reset_at": "2026-12-17T03:27:23Z"},
        },
    ]
    assert (
        format_quota_summary({"buckets": buckets})
        == "Gemini Models 5h 48% · Wk 49% | Claude and GPT models 5h 100% · Wk 55%"
    )
    assert format_quota_summary({"buckets": []}) == "unavailable"


def test_agy_info_service_caches_models_and_respects_refresh() -> None:
    calls: list[list[str]] = []
    now_value = [100.0]

    async def fake_run(argv: list[str], _timeout: float) -> tuple[int, str, str]:
        calls.append(argv)
        if argv[1] == "models":
            return 0, SAMPLE_MODELS_OUTPUT, ""
        return 0, SAMPLE_USAGE_OUTPUT, ""

    service = AgyInfoService(
        agy_bin="agy",
        models_cache_ttl_sec=60.0,
        run_cmd=fake_run,
        clock=lambda: now_value[0],
    )

    first = asyncio.run(service.get_models())
    assert len(first["models"]) == 4
    assert len(calls) == 1

    now_value[0] = 120.0
    cached = asyncio.run(service.get_models())
    assert cached is first
    assert len(calls) == 1

    refreshed = asyncio.run(service.get_models(refresh=True))
    assert len(refreshed["models"]) == 4
    assert len(calls) == 2

    now_value[0] = 200.0
    expired = asyncio.run(service.get_models())
    assert len(expired["models"]) == 4
    assert len(calls) == 3

    usage = asyncio.run(service.get_usage())
    assert len(usage["buckets"]) == 2
    assert len(calls) == 4


def test_agy_info_service_raises_explicit_errors_and_handles_missing_bin() -> None:
    async def fail_run(argv: list[str], _timeout: float) -> tuple[int, str, str]:
        return 1, "", f"failed running {argv[1]}"

    service = AgyInfoService(run_cmd=fail_run)
    with pytest.raises(AgyInfoError, match="failed running models"):
        asyncio.run(service.get_models())
    with pytest.raises(AgyInfoError, match="failed running usage"):
        asyncio.run(service.get_usage())

    missing_service = AgyInfoService(agy_bin="__missing_agy_binary_for_test__")
    with pytest.raises(AgyInfoError, match="not installed"):
        asyncio.run(missing_service.get_models())
