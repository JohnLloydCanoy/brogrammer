from __future__ import annotations

import re

from bro_cli.middleware.adapters.ai_processing import AGY_DIALOG_FOOTER_RE as _AGY_DIALOG_FOOTER_RE
from bro_cli.middleware.adapters.ai_processing import AUTO_APPROVE_WRAP_RE as _AUTO_APPROVE_WRAP_RE
from bro_cli.middleware.adapters.ai_processing import AUTO_MODE_LINE_RE as _AUTO_MODE_LINE_RE
from bro_cli.middleware.adapters.ai_processing import ESC_CANCEL_RE as _ESC_CANCEL_RE
from bro_cli.middleware.adapters.ai_processing import ESC_DISMISS_RE as _ESC_DISMISS_RE
from bro_cli.middleware.adapters.ai_processing import KEYBOARD_HINT_RE as _KEYBOARD_HINT_RE
from bro_cli.middleware.adapters.ai_processing import SHORTCUT_FOOTER_RE as _SHORTCUT_FOOTER_RE
from bro_cli.middleware.adapters.ai_processing import STATUS_FOOTER_RE as _STATUS_FOOTER_RE
from bro_cli.middleware.adapters.ai_processing import (
    clean_ai_reply_lines,
    is_promo_line,
    is_tip_line,
    strip_callout_boxes,
)
from bro_cli.middleware.adapters.ai_processing import is_noise_line as _is_noise_line
from bro_cli.middleware.adapters.common import (
    CURSOR_NUMBERED_OPTION_RE,
    FOOTER_HINT_RE,
    GENERIC_DIALOG_FOOTER_RE,
    TrackedTurn,
    arrow_sequences,
    collapse_blank_lines,
    detect_multi_choice_interaction,
    detect_single_choice_interaction,
    detect_write_in_prompt,
    extract_wrapped_numbered_options,
    is_bare_prompt_line,
    is_divider_line,
    is_echoed_prompt_line,
    render_cached_turn_block,
    strip_inline_emphasis,
)
from bro_cli.middleware.types import (
    ChatChoiceInteraction,
    ChatChoiceOption,
    ChatInteraction,
    ChatLoadingBlock,
    ChatOutputBlock,
    ChatRecurringChoiceInteraction,
    ChatRecurringControl,
    ChatRecurringOption,
    ChatStartupBlock,
    ChatTurnBlock,
    ChatTurnEntry,
)

_SINGLE_EFFORT_WORD_RE = re.compile(r"^(?:none|low|medium|high|xhigh|max)$", re.IGNORECASE)
_CTRL_C_EXIT_RE = re.compile(r"^ctrl\+c\s+to\s+exit\b", re.IGNORECASE)
_PROMPT_MARKER_LINE_RE = re.compile(r"^[>❯›]\s+(.+)$")
_GLUED_TRAILING_DIVIDER_RE = re.compile(r"[_\-─━═]{4,}$")

_SWITCH_MODEL_HEADING_RE = re.compile(r"^Switch Model$", re.IGNORECASE)
_EFFORT_HEADER_RE = re.compile(r"^\s*Effort\b(?:\s*[◂◄<])?", re.IGNORECASE)
_EFFORT_TRAIL_ARROW_RE = re.compile(r"^[◂▸◄►<>]+$")
_EFFORT_DOT_RE = re.compile(r"[●◉○◯]")
_EFFORT_LABELS_ROW_RE = re.compile(
    r"^\s*(?:(?:none|low|medium|high|xhigh|max)\s+){1,5}(?:none|low|medium|high|xhigh|max)\s*$",
    re.IGNORECASE,
)
_QUESTION_HEADER_RE = re.compile(r"^Question(?:\s+(\d+/\d+))?:\s*(.+)$", re.IGNORECASE)
_QUESTION_LABEL_ONLY_RE = re.compile(r"^Question$", re.IGNORECASE)
_QUESTION_BULLET_RE = re.compile(r"^(\s*)\?\s+(.+)$")
_SEARCH_LINE_RE = re.compile(r"^Search:", re.IGNORECASE)
_OPTION_CURSOR_RE = re.compile(r"^\s*([❯▸›●>])\s+(.+?)\s*$")
_CURRENT_TAG_RE = re.compile(r"\s*\(current\)\s*$", re.IGNORECASE)
_AGY_CONTROL_ROW_RE = re.compile(
    r"^\s*([▸▹❯›>])?\s*(Planner|Executor)\s+(?:[◂◄<]\s*)?(\[[^\]]+\]|[^\t\r\n]+?)(?:\s*[▸►>])?\s+(?:[◂◄<]\s*)?(\[(?:none|low|medium|high|xhigh|max)\]|none|low|medium|high|xhigh|max)(?:\s*[▸►>])?\s*$",
    re.IGNORECASE,
)

_MIN_PREFIX_MATCH_LEN = 16
_FOOTER_SCAN_LIMIT = 14
_AGY_SCAN_WINDOW = 45
_SILENT_SYSTEM_COMMANDS = frozenset({"/model", "/effort"})
_CLEAR_CONVERSATION_COMMANDS = frozenset({"/clear", "/new"})


def is_silent_system_prompt(prompt: str) -> bool:
    """Return True for meta-only CLI slash commands whose output lives in ChatMeta."""
    parts = prompt.strip().split(None, 1)
    return bool(parts and parts[0].lower() in _SILENT_SYSTEM_COMMANDS)


def is_clear_conversation_prompt(prompt: str, provider: str) -> bool:
    """Return True for AI CLI slash commands that wipe the current conversation."""
    if provider == "shell":
        return False
    parts = prompt.strip().split()
    return len(parts) == 1 and parts[0].lower() in _CLEAR_CONVERSATION_COMMANDS


def is_cli_launch_prompt(prompt: str, provider: str) -> bool:
    if provider == "shell":
        return False
    parts = prompt.strip().split(None, 1)
    if not parts:
        return False
    first = parts[0].lower()
    return first == provider or (provider == "agy" and first == "antigravity")


def _is_definite_footer_signal(trimmed: str) -> bool:
    return bool(
        _SHORTCUT_FOOTER_RE.match(trimmed)
        or _STATUS_FOOTER_RE.match(trimmed)
        or _AUTO_MODE_LINE_RE.match(trimmed)
        or _KEYBOARD_HINT_RE.match(trimmed)
        or _AGY_DIALOG_FOOTER_RE.search(trimmed)
        or _CTRL_C_EXIT_RE.match(trimmed)
        or _ESC_CANCEL_RE.search(trimmed)
    )


def _is_footer_candidate(trimmed: str) -> bool:
    return bool(
        not trimmed
        or is_divider_line(trimmed)
        or _is_definite_footer_signal(trimmed)
        or _AUTO_APPROVE_WRAP_RE.match(trimmed)
        or _ESC_DISMISS_RE.match(trimmed)
        or is_tip_line(trimmed)
        or _SINGLE_EFFORT_WORD_RE.match(trimmed)
        or is_bare_prompt_line(trimmed)
    )


def find_tui_transcript_end(
    lines: list[str],
    active_dialog_start: int | None = None,
) -> int:
    limit = max(0, min(len(lines), active_dialog_start)) if active_dialog_start is not None else len(lines)
    if limit == 0:
        return 0
    cursor = limit
    scanned = 0
    saw_definite = False
    saw_divider = False
    saw_prompt = False
    while cursor > 0 and scanned < _FOOTER_SCAN_LIMIT:
        trimmed = lines[cursor - 1].strip()
        if not _is_footer_candidate(trimmed):
            break
        if _is_definite_footer_signal(trimmed):
            saw_definite = True
            saw_prompt = True
        elif is_divider_line(trimmed):
            saw_divider = True
        elif is_bare_prompt_line(trimmed):
            saw_prompt = True
        cursor -= 1
        scanned += 1
    return cursor if (saw_definite or (saw_divider and saw_prompt)) else limit


_CALLOUT_LINE_RE = re.compile(r"^[│┃|]")
_BOX_BORDER_RE = re.compile(r"^[┌┐└┘╭╮╰╯─━═\s]+$")
_ESC_DISMISS_ANY_RE = re.compile(r"\besc\s+to\s+dismiss\b", re.IGNORECASE)


def _strip_dismissible_callout_boxes(lines: list[str]) -> list[str]:
    out: list[str] = []
    i = 0
    while i < len(lines):
        trimmed = lines[i].strip()
        if trimmed and (_CALLOUT_LINE_RE.match(trimmed) or _BOX_BORDER_RE.match(trimmed)):
            run_end = i + 1
            while run_end < len(lines):
                cand = lines[run_end].strip()
                if cand and (_CALLOUT_LINE_RE.match(cand) or _BOX_BORDER_RE.match(cand)):
                    run_end += 1
                    continue
                break
            run = lines[i:run_end]
            if not any(_ESC_DISMISS_ANY_RE.search(line) for line in run):
                out.extend(run)
            i = run_end
            continue
        out.append(lines[i])
        i += 1
    return out


def clean_startup_banner(raw_lines: list[str], launch_prompt: str | None = None) -> str:
    kept: list[str] = []
    for line in strip_callout_boxes(_strip_dismissible_callout_boxes(raw_lines)):
        trimmed = line.strip()
        if not trimmed:
            kept.append("")
            continue
        if (
            is_divider_line(trimmed)
            or _ESC_DISMISS_RE.match(trimmed)
            or _AUTO_MODE_LINE_RE.match(trimmed)
            or _AUTO_APPROVE_WRAP_RE.match(trimmed)
            or _SHORTCUT_FOOTER_RE.match(trimmed)
            or _STATUS_FOOTER_RE.match(trimmed)
            or _KEYBOARD_HINT_RE.match(trimmed)
            or is_bare_prompt_line(trimmed)
            or is_promo_line(trimmed)
            or (launch_prompt and is_echoed_prompt_line(trimmed, launch_prompt))
        ):
            continue
        kept.append(line.rstrip(" \t"))
    return "\n".join(collapse_blank_lines(kept))


def _normalize_prompt(text: str) -> str:
    return re.sub(r"\s+", " ", text.strip()).lower()


def extract_cli_prompt_line(raw_line: str) -> str | None:
    trimmed = raw_line.strip()
    match = _PROMPT_MARKER_LINE_RE.match(trimmed)
    if not match:
        return None
    text = _GLUED_TRAILING_DIVIDER_RE.sub("", match.group(1)).strip()
    if not text or _AUTO_MODE_LINE_RE.match(trimmed) or is_bare_prompt_line(text):
        return None
    return text


def _extract_prompt_candidate(raw_line: str) -> str | None:
    return extract_cli_prompt_line(raw_line)


def _matches_prompt(raw_line: str, expected_prompt: str) -> bool:
    cand_raw = _extract_prompt_candidate(raw_line)
    if not cand_raw:
        return False
    cand = _normalize_prompt(cand_raw)
    exp = _normalize_prompt(expected_prompt)
    if not cand or not exp:
        return False
    if cand == exp:
        return True
    if len(exp) > len(cand) >= _MIN_PREFIX_MATCH_LEN:
        return exp.startswith(cand)
    if len(cand) > len(exp) >= _MIN_PREFIX_MATCH_LEN:
        return cand.startswith(exp)
    return False


def _unwrap_bracket(raw: str) -> tuple[str, bool]:
    trimmed = raw.strip()
    if trimmed.startswith("[") and trimmed.endswith("]"):
        return trimmed[1:-1].strip(), True
    return trimmed, False


def _arrow_move_only(delta: int) -> list[str]:
    if delta == 0:
        return []
    step = "\x1b[B" if delta > 0 else "\x1b[A"
    return [step] * abs(delta)


def parse_agy_switch_model_dialog(
    lines: list[str],
) -> tuple[ChatRecurringChoiceInteraction, int] | None:
    scan_start = max(0, len(lines) - _AGY_SCAN_WINDOW)
    heading_idx = -1
    for i in range(len(lines) - 1, scan_start - 1, -1):
        if _SWITCH_MODEL_HEADING_RE.match(lines[i].strip()):
            heading_idx = i
            break
    if heading_idx < 0:
        return None

    has_marker = False
    keyboard_hint = ""
    for line in lines[heading_idx + 1 :]:
        trimmed = line.strip()
        if not trimmed:
            continue
        if _KEYBOARD_HINT_RE.match(trimmed):
            has_marker = True
            keyboard_hint = trimmed
            continue
        if _SEARCH_LINE_RE.match(trimmed) or _AGY_DIALOG_FOOTER_RE.search(trimmed):
            has_marker = True
    if not has_marker:
        return None

    raw_options: list[tuple[str, bool, bool]] = []
    raw_controls: list[tuple[str, str, str, bool]] = []
    in_controls = False
    in_effort = False
    effort_track_dots: list[str] = []
    effort_labels: list[str] = []

    for raw_line in lines[heading_idx + 1 :]:
        trimmed = raw_line.strip()
        if not trimmed or is_divider_line(trimmed) or _SEARCH_LINE_RE.match(trimmed):
            continue
        if (
            _KEYBOARD_HINT_RE.match(trimmed)
            or _AGY_DIALOG_FOOTER_RE.search(trimmed)
            or _STATUS_FOOTER_RE.match(trimmed)
        ):
            break

        if _EFFORT_HEADER_RE.match(raw_line):
            in_controls = True
            in_effort = True
            effort_track_dots.extend(_EFFORT_DOT_RE.findall(raw_line))
            continue

        if in_effort:
            if _EFFORT_LABELS_ROW_RE.match(trimmed):
                effort_labels = [tok.lower() for tok in trimmed.split()]
                continue
            if _EFFORT_DOT_RE.search(trimmed):
                effort_track_dots.extend(_EFFORT_DOT_RE.findall(trimmed))
                continue
            if _EFFORT_TRAIL_ARROW_RE.match(trimmed):
                continue

        ctrl_match = _AGY_CONTROL_ROW_RE.match(raw_line)
        if ctrl_match:
            in_controls = True
            in_effort = False
            role = ctrl_match.group(2)
            model_val, model_focused = _unwrap_bracket(ctrl_match.group(3))
            effort_val, effort_focused = _unwrap_bracket(ctrl_match.group(4))
            role_key = role.lower()
            raw_controls.append((f"{role_key}-model", role, model_val, model_focused))
            raw_controls.append((f"{role_key}-effort", f"{role} Effort", effort_val, effort_focused))
            continue

        if in_controls:
            continue

        cursor_match = _OPTION_CURSOR_RE.match(raw_line)
        highlighted = bool(cursor_match)
        label = (cursor_match.group(2) if cursor_match else trimmed).strip()
        current = bool(_CURRENT_TAG_RE.search(label))
        if current:
            label = _CURRENT_TAG_RE.sub("", label).strip()
        if label:
            raw_options.append((label, current, highlighted))

    if not (2 <= len(raw_options) <= 15):
        return None

    found_hl = next((i for i, opt in enumerate(raw_options) if opt[2]), 0)
    options = [
        ChatRecurringOption(
            label=label,
            current=current,
            highlighted=(idx == found_hl),
            # Highlight only; Apply sends confirm_sequence ("\r").
            sequences=_arrow_move_only(idx - found_hl),
        )
        for idx, (label, current, _hl) in enumerate(raw_options)
    ]

    focused_idx = next((i for i, ctrl in enumerate(raw_controls) if ctrl[3]), -1)
    if focused_idx < 0 and keyboard_hint:
        if re.search(r"←\/→\s+Planner\b", keyboard_hint, re.IGNORECASE):
            focused_idx = next((i for i, c in enumerate(raw_controls) if c[0] == "planner-model"), -1)
        elif re.search(r"←\/→\s+Executor\b", keyboard_hint, re.IGNORECASE):
            focused_idx = next((i for i, c in enumerate(raw_controls) if c[0] == "executor-model"), -1)

    controls: list[ChatRecurringControl] = []
    for idx, (cid, label, value, focused) in enumerate(raw_controls):
        if focused_idx < 0 or idx == focused_idx:
            prev_seq = ["\x1b[D"]
            next_seq = ["\x1b[C"]
        else:
            tabs = ["\t"] * ((idx - focused_idx) % len(raw_controls))
            prev_seq = [*tabs, "\x1b[D"]
            next_seq = [*tabs, "\x1b[C"]
        controls.append(
            ChatRecurringControl(
                id=cid,
                label=label,
                value=value,
                focused=focused,
                prev_sequences=prev_seq,
                next_sequences=next_seq,
            )
        )

    if in_effort and (effort_labels or effort_track_dots):
        if "◉" in effort_track_dots:
            active_dot_idx = effort_track_dots.index("◉")
        else:
            active_dot_idx = max(
                (i for i, d in enumerate(effort_track_dots) if d == "●"),
                default=0,
            )
        if 0 <= active_dot_idx < len(effort_labels):
            effort_val = effort_labels[active_dot_idx]
        else:
            effort_val = effort_labels[0] if effort_labels else "medium"
        controls.append(
            ChatRecurringControl(
                id="effort",
                label="Effort",
                value=effort_val,
                focused=True,
                prev_sequences=["\x1b[D"],
                next_sequences=["\x1b[C"],
            )
        )

    raw_start = heading_idx
    while raw_start > 0:
        prev = lines[raw_start - 1].strip()
        if not prev or is_divider_line(prev) or is_bare_prompt_line(prev):
            raw_start -= 1
            continue
        break

    return (
        ChatRecurringChoiceInteraction(
            title="Switch Model",
            options=options,
            controls=controls,
            confirm_sequence="\r",
            dismiss_sequence="\x1b",
        ),
        raw_start,
    )


def _consume_wrapped_prompt_end(
    lines: list[str],
    match_idx: int,
    expected_prompt: str,
    limit: int,
) -> int:
    """Advance past soft-wrapped continuation rows belonging to a matched user prompt."""
    cand_raw = _extract_prompt_candidate(lines[match_idx])
    if not cand_raw:
        return match_idx + 1
    accum = _normalize_prompt(cand_raw)
    exp = _normalize_prompt(expected_prompt)
    reply_start = match_idx + 1
    while accum != exp and reply_start < limit:
        cont = lines[reply_start].strip()
        if not cont or is_divider_line(cont) or _is_noise_line(cont):
            break
        cont_norm = _normalize_prompt(cont)
        with_space = f"{accum} {cont_norm}"
        without_space = f"{accum}{cont_norm}"
        if exp.startswith(with_space):
            accum = with_space
            reply_start += 1
            continue
        if exp.startswith(without_space):
            accum = without_space
            reply_start += 1
            continue
        break
    return reply_start


def parse_agy_question_dialog(
    lines: list[str],
) -> tuple[ChatRecurringChoiceInteraction | ChatChoiceInteraction, int] | None:
    """Parse agy's Question X/Y interactive prompts with wrapped titles and wrapped options."""
    plain = [strip_inline_emphasis(line) for line in lines]
    scan_start = max(0, len(plain) - _AGY_SCAN_WINDOW)
    header_idx = -1
    step: str | None = None
    title_parts: list[str] = []

    for i in range(len(plain) - 1, scan_start - 1, -1):
        match = _QUESTION_HEADER_RE.match(plain[i].strip())
        if match:
            header_idx = i
            step = match.group(1)
            title_parts = [match.group(2).strip()]
            break
    if header_idx < 0:
        return None

    opt_search_start = header_idx + 1
    while opt_search_start < len(plain):
        trimmed = plain[opt_search_start].strip()
        if not trimmed:
            opt_search_start += 1
            break
        if CURSOR_NUMBERED_OPTION_RE.match(plain[opt_search_start]):
            break
        title_parts.append(trimmed)
        opt_search_start += 1

    opt_end = len(plain) - 1
    while opt_end >= opt_search_start:
        trimmed = plain[opt_end].strip()
        if (
            not trimmed
            or is_divider_line(trimmed)
            or _SHORTCUT_FOOTER_RE.match(trimmed)
            or _STATUS_FOOTER_RE.match(trimmed)
            or _KEYBOARD_HINT_RE.match(trimmed)
            or _AGY_DIALOG_FOOTER_RE.search(trimmed)
            or _AUTO_MODE_LINE_RE.match(trimmed)
            or FOOTER_HINT_RE.match(trimmed)
            or GENERIC_DIALOG_FOOTER_RE.search(trimmed)
            or is_bare_prompt_line(trimmed)
        ):
            opt_end -= 1
            continue
        break

    wrapped = extract_wrapped_numbered_options(plain, opt_search_start, opt_end)
    if wrapped is None:
        return None
    items, _first_opt = wrapped
    title = " ".join(title_parts).strip()

    raw_start = header_idx
    while raw_start > 0:
        prev = plain[raw_start - 1].strip()
        if (
            not prev
            or is_divider_line(prev)
            or is_bare_prompt_line(prev)
            or _QUESTION_LABEL_ONLY_RE.match(prev)
        ):
            raw_start -= 1
            continue
        break

    any_hl = any(hl for _num, _label, hl in items)
    hl_idx = next((idx for idx, (_num, _label, hl) in enumerate(items) if hl), 0)

    if step:
        options = [
            ChatRecurringOption(
                label=f"{num}. {label}",
                highlighted=(idx == hl_idx if any_hl else False),
                sequences=arrow_sequences(idx - hl_idx) if any_hl else [f"{num}\r"],
            )
            for idx, (num, label, _hl) in enumerate(items)
        ]
        return (
            ChatRecurringChoiceInteraction(
                title=title,
                step_label=f"Question {step}",
                options=options,
                controls=[],
                confirm_sequence="\r",
                dismiss_sequence="\x1b",
            ),
            raw_start,
        )

    choice_options = [
        ChatChoiceOption(
            label=f"{num}. {label}",
            selected=(idx == hl_idx if any_hl else False),
            sequences=arrow_sequences(idx - hl_idx) if any_hl else [f"{num}\r"],
        )
        for idx, (num, label, _hl) in enumerate(items)
    ]
    return (
        ChatChoiceInteraction(
            title=title,
            options=choice_options,
            dismiss_sequence="\x1b",
        ),
        raw_start,
    )


def _merge_terminal_typed_ai_turns(
    lines: list[str],
    transcript_end: int,
    ai_turns: list[TrackedTurn],
    *,
    provider: str,
    start_line: int = 0,
    excluded_prompts: set[str] | None = None,
) -> tuple[list[TrackedTurn], dict[int, int]]:
    """Match tracked AI turns sequentially AND capture Terminal-typed prompts in order."""
    match_by_idx: dict[int, int] = {}
    search_from = start_line
    for idx, turn in enumerate(ai_turns):
        for line_idx in range(search_from, transcript_end):
            if _matches_prompt(lines[line_idx], turn.prompt):
                match_by_idx[idx] = line_idx
                search_from = line_idx + 1
                break

    if not match_by_idx:
        # Discover Terminal-typed prompts if user typed directly in Terminal mode without Chat submits.
        discovered: list[TrackedTurn] = []
        disc_matches: dict[int, int] = {}
        known_norms = {_normalize_prompt(t.prompt) for t in ai_turns}
        if excluded_prompts:
            known_norms.update(excluded_prompts)
        for line_idx in range(start_line, transcript_end):
            cand = _extract_prompt_candidate(lines[line_idx])
            if not cand:
                continue
            if is_cli_launch_prompt(cand, provider):
                continue
            if is_silent_system_prompt(cand):
                continue
            if is_clear_conversation_prompt(cand, provider):
                continue
            if _normalize_prompt(cand) in known_norms:
                continue
            disc_matches[len(ai_turns) + len(discovered)] = line_idx
            discovered.append(
                TrackedTurn(id=f"term-ai-{line_idx}", prompt=cand, origin="terminal")
            )
        if discovered:
            return [*ai_turns, *discovered], disc_matches

    return ai_turns, match_by_idx


def parse_ai_cli_state(
    plain_lines: list[str],
    styled_lines: list[str],
    tracked_turns: list[TrackedTurn],
    provider: str,
) -> tuple[ChatTurnBlock | None, list[ChatTurnEntry], ChatInteraction | None]:
    interaction: ChatInteraction | None = None
    dialog_start: int | None = None

    if provider == "agy":
        switch_model = parse_agy_switch_model_dialog(plain_lines)
        if switch_model is not None:
            interaction, dialog_start = switch_model
        else:
            question_dialog = parse_agy_question_dialog(plain_lines)
            if question_dialog is not None:
                interaction, dialog_start = question_dialog

    if interaction is None:
        write_in = detect_write_in_prompt(plain_lines)
        if write_in is not None:
            interaction = write_in
        else:
            multi = detect_multi_choice_interaction(plain_lines)
            if multi is not None:
                interaction, dialog_start = multi
            else:
                last_prompt = tracked_turns[-1].prompt if tracked_turns else None
                single = detect_single_choice_interaction(
                    plain_lines,
                    last_submitted_prompt=last_prompt,
                    require_footer=True,
                )
                if single is not None:
                    interaction, dialog_start = single

    transcript_end = find_tui_transcript_end(plain_lines, active_dialog_start=dialog_start)
    launch_idx = -1
    for i, turn in enumerate(tracked_turns):
        if is_cli_launch_prompt(turn.prompt, provider):
            launch_idx = i

    pre_launch = tracked_turns[:launch_idx] if launch_idx >= 0 else []
    launch_turn = tracked_turns[launch_idx] if launch_idx >= 0 else None
    ai_turns = tracked_turns[launch_idx + 1 :] if launch_idx >= 0 else list(tracked_turns)

    launch_line_idx: int | None = None
    if launch_turn is not None:
        for i in range(transcript_end):
            if is_echoed_prompt_line(plain_lines[i], launch_turn.prompt):
                launch_line_idx = i
    after_launch_line = launch_line_idx + 1 if launch_line_idx is not None else 0

    excluded = {
        _normalize_prompt(t.prompt)
        for t in [*pre_launch, *([launch_turn] if launch_turn is not None else [])]
    }
    ai_turns, match_by_idx = _merge_terminal_typed_ai_turns(
        plain_lines,
        transcript_end,
        ai_turns,
        provider=provider,
        start_line=after_launch_line,
        excluded_prompts=excluded,
    )
    first_ai_line = min(match_by_idx.values()) if match_by_idx else None
    startup_end = first_ai_line if first_ai_line is not None else transcript_end
    startup_lines = list(plain_lines[after_launch_line:startup_end])
    footer_limit = dialog_start if dialog_start is not None else len(plain_lines)
    if first_ai_line is None and transcript_end < footer_limit:
        for line in plain_lines[transcript_end:footer_limit]:
            if _ESC_DISMISS_RE.match(line.strip()):
                startup_lines.append(line)
                break
    cleaned_startup = clean_startup_banner(
        startup_lines,
        launch_prompt=launch_turn.prompt if launch_turn is not None else None,
    )

    entries: list[ChatTurnEntry] = []
    for turn in pre_launch:
        if turn.provider != "shell" and is_silent_system_prompt(turn.prompt):
            continue
        entries.append(
            ChatTurnEntry(
                id=turn.id,
                input=turn.prompt,
                output=render_cached_turn_block(turn),
            )
        )

    leading_block: ChatTurnBlock | None = None
    if launch_turn is not None:
        if cleaned_startup:
            text = cleaned_startup
            launch_turn.cached_text = cleaned_startup
            launch_turn.is_startup = True
        elif launch_turn.cached_text and not launch_turn.is_startup:
            text = clean_startup_banner(
                launch_turn.cached_text.splitlines(),
                launch_prompt=launch_turn.prompt,
            )
            if text:
                launch_turn.cached_text = text
                launch_turn.is_startup = True
        else:
            text = launch_turn.cached_text or ""
        entries.append(
            ChatTurnEntry(
                id=launch_turn.id,
                input=launch_turn.prompt,
                output=ChatStartupBlock(text=text) if text else None,
            )
        )
    elif cleaned_startup:
        leading_block = ChatStartupBlock(text=cleaned_startup)

    for idx, turn in enumerate(ai_turns):
        if is_silent_system_prompt(turn.prompt):
            continue
        match_idx = match_by_idx.get(idx)
        block: ChatTurnBlock | None
        if match_idx is None:
            if turn.cached_text:
                block = ChatOutputBlock(
                    format="markdown",
                    text=turn.cached_text,
                    thought_meta=turn.cached_thought_meta,
                )
            elif (
                idx == len(ai_turns) - 1
                and interaction is None
                and not turn.prompt.lstrip().startswith("/")
            ):
                block = ChatLoadingBlock(activity=None)
            else:
                block = None
            entries.append(ChatTurnEntry(id=turn.id, input=turn.prompt, output=block))
            continue

        next_boundary = transcript_end
        for later_idx in range(idx + 1, len(ai_turns)):
            later_match = match_by_idx.get(later_idx)
            if later_match is not None:
                next_boundary = later_match
                break

        reply_start = _consume_wrapped_prompt_end(
            plain_lines, match_idx, turn.prompt, next_boundary
        )
        # Stop at any echoed prompt marker (e.g. unrecorded `/model`) so nothing bleeds in.
        for scan_idx in range(reply_start, next_boundary):
            if _extract_prompt_candidate(plain_lines[scan_idx]) is not None:
                next_boundary = scan_idx
                break
        md, thought_meta, activity, is_working = clean_ai_reply_lines(
            styled_lines[reply_start:next_boundary]
        )
        if thought_meta is not None:
            turn.cached_thought_meta = thought_meta
        if md or turn.cached_text:
            if md:
                turn.cached_text = md
                turn.cached_format = "markdown"
            block = ChatOutputBlock(
                format="markdown",
                text=md or (turn.cached_text or ""),
                thought_meta=thought_meta or turn.cached_thought_meta,
            )
        elif interaction is None and (
            is_working
            or activity is not None
            or thought_meta is not None
            or (idx == len(ai_turns) - 1 and not turn.prompt.lstrip().startswith("/"))
        ):
            block = ChatLoadingBlock(activity=activity)
        else:
            block = None

        entries.append(ChatTurnEntry(id=turn.id, input=turn.prompt, output=block))

    return leading_block, entries, interaction


def parse_agy_state(
    plain_lines: list[str],
    styled_lines: list[str],
    tracked_turns: list[TrackedTurn],
) -> tuple[ChatTurnBlock | None, list[ChatTurnEntry], ChatInteraction | None]:
    return parse_ai_cli_state(plain_lines, styled_lines, tracked_turns, provider="agy")
