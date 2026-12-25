from __future__ import annotations

from bro_cli.middleware.adapters.agy import is_silent_system_prompt
from bro_cli.middleware.adapters.ai_processing import is_noise_line
from bro_cli.middleware.adapters.common import (
    TrackedTurn,
    detect_multi_choice_interaction,
    detect_single_choice_interaction,
    detect_write_in_prompt,
    is_bare_prompt_line,
    is_divider_line,
    is_echoed_prompt_line,
    parse_prompt_and_command,
    render_cached_turn_block,
)
from bro_cli.middleware.types import (
    ChatInteraction,
    ChatOutputBlock,
    ChatTurnBlock,
    ChatTurnEntry,
)


def resolve_shell_next_start_line(base_line: int, lines: list[str]) -> int:
    last_idx = len(lines) - 1
    while last_idx >= 0 and lines[last_idx].strip() == "":
        last_idx -= 1
    if last_idx < 0:
        return base_line
    last_abs = base_line + last_idx
    return last_abs if is_bare_prompt_line(lines[last_idx]) else last_abs + 1


def _slice_shell_output(
    base_line: int,
    lines: list[str],
    start_abs: int,
    end_abs: int,
    echoed_prompt: str | None = None,
) -> str:
    rel_start = max(0, min(len(lines), start_abs - base_line))
    rel_end = max(rel_start, min(len(lines), end_abs - base_line))
    body = lines[rel_start:rel_end]

    while body and body[0].strip() == "":
        body = body[1:]
    while body and body[-1].strip() == "":
        body = body[:-1]
    if not body:
        return ""

    while body and is_bare_prompt_line(body[0]):
        body = body[1:]
        while body and body[0].strip() == "":
            body = body[1:]

    if echoed_prompt and body and is_echoed_prompt_line(body[0], echoed_prompt):
        body = body[1:]
        while body and body[0].strip() == "":
            body = body[1:]

    while body and is_bare_prompt_line(body[-1]):
        body = body[:-1]
        while body and body[-1].strip() == "":
            body = body[:-1]

    return "\n".join(body)


def _strip_leading_tui_chrome(text: str) -> str:
    lines = text.splitlines()
    while lines:
        trimmed = lines[0].strip()
        if not trimmed or is_divider_line(trimmed) or is_noise_line(trimmed):
            lines = lines[1:]
            continue
        break
    return "\n".join(lines)


def _discover_terminal_typed_turns(
    base_line: int,
    lines: list[str],
    tracked: list[TrackedTurn],
    *,
    min_abs_line: int = 0,
) -> list[TrackedTurn]:
    """Detect shell commands typed directly in Terminal mode that aren't in tracked yet."""
    matched_lines: set[int] = set()
    for turn in tracked:
        if turn.is_startup or turn.frozen:
            continue
        rel = turn.start_line - base_line
        if 0 <= rel < len(lines) and is_echoed_prompt_line(lines[rel], turn.prompt):
            matched_lines.add(turn.start_line)

    merged: list[TrackedTurn] = list(tracked)
    known_starts = {t.start_line for t in tracked}
    for idx, line in enumerate(lines):
        abs_line = base_line + idx
        if abs_line < min_abs_line:
            continue
        if abs_line in matched_lines or abs_line in known_starts:
            continue
        cmd = parse_prompt_and_command(line)
        if not cmd:
            continue
        # Skip if already matching a nearby tracked chat submit whose start_line drifted by 1-2 lines.
        already_tracked = any(
            t.origin == "chat" and t.prompt.strip() == cmd and abs(t.start_line - abs_line) <= 2
            for t in tracked
        )
        if already_tracked:
            continue
        merged.append(
            TrackedTurn(
                id=f"term-shell-{abs_line}",
                prompt=cmd,
                start_line=abs_line,
                origin="terminal",
            )
        )

    merged.sort(key=lambda t: t.start_line)
    return merged


def parse_shell_state(
    base_line: int,
    lines: list[str],
    total_lines: int,
    tracked_turns: list[TrackedTurn],
    *,
    shell_resume_line: int = 0,
) -> tuple[ChatTurnBlock | None, list[ChatTurnEntry], ChatInteraction | None]:
    active_turns = _discover_terminal_typed_turns(
        base_line, lines, tracked_turns, min_abs_line=shell_resume_line
    )
    last_prompt = active_turns[-1].prompt if active_turns else None

    interaction_lines = lines[max(0, shell_resume_line - base_line) :]
    interaction: ChatInteraction | None = None
    write_in = detect_write_in_prompt(interaction_lines)
    if write_in is not None:
        interaction = write_in
    else:
        multi = detect_multi_choice_interaction(interaction_lines)
        if multi is not None:
            interaction = multi[0]
        else:
            single = detect_single_choice_interaction(
                interaction_lines, last_submitted_prompt=last_prompt, require_footer=False
            )
            if single is not None:
                interaction = single[0]

    has_frozen = any(t.frozen for t in active_turns)
    if has_frozen or shell_resume_line > 0:
        leading_block: ChatTurnBlock | None = None
    else:
        leading_end = active_turns[0].start_line if active_turns else total_lines
        leading_text = _slice_shell_output(base_line, lines, 0, leading_end)
        leading_block = (
            ChatOutputBlock(format="plain", text=leading_text) if leading_text else None
        )

    turn_entries: list[ChatTurnEntry] = []
    for idx, turn in enumerate(active_turns):
        if turn.frozen:
            if turn.provider != "shell" and is_silent_system_prompt(turn.prompt):
                continue
            turn_entries.append(
                ChatTurnEntry(
                    id=turn.id,
                    input=turn.prompt,
                    output=render_cached_turn_block(turn),
                )
            )
            continue

        end_line = active_turns[idx + 1].start_line if idx + 1 < len(active_turns) else total_lines
        # Preserve cached output across clear/cls when the screen no longer holds this turn.
        rel_start = turn.start_line - base_line
        if rel_start >= len(lines) or (rel_start < 0 and turn.cached_text is not None):
            text = turn.cached_text or ""
        else:
            live = _slice_shell_output(base_line, lines, turn.start_line, end_line, turn.prompt)
            if live and turn.provider != "shell":
                live = _strip_leading_tui_chrome(live)
            text = live if live else (turn.cached_text or "")
            if live and turn.origin == "chat":
                turn.cached_text = live
                turn.cached_format = "plain"

        block: ChatTurnBlock | None = (
            ChatOutputBlock(format="plain", text=text) if text else None
        )
        turn_entries.append(ChatTurnEntry(id=turn.id, input=turn.prompt, output=block))

    return leading_block, turn_entries, interaction
