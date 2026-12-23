from __future__ import annotations

from bro_cli.middleware.adapters.agy import parse_ai_cli_state
from bro_cli.middleware.adapters.common import TrackedTurn
from bro_cli.middleware.types import ChatInteraction, ChatTurnBlock, ChatTurnEntry


def parse_generic_cli_state(
    plain_lines: list[str],
    styled_lines: list[str],
    tracked_turns: list[TrackedTurn],
    provider: str,
) -> tuple[ChatTurnBlock | None, list[ChatTurnEntry], ChatInteraction | None]:
    """Shared adapter for non-agy interactive AI CLIs (claude, codex)."""
    return parse_ai_cli_state(plain_lines, styled_lines, tracked_turns, provider=provider)
