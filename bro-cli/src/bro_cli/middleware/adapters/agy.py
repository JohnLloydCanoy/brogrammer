from __future__ import annotations

import re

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

_SHORTCUT_FOOTER_RE = re.compile(r"^\?\s+for\s+shortcuts\b", re.IGNORECASE)
_STATUS_FOOTER_RE = re.compile(r"^(?:auto|safe|plan|normal)\s*[·•]\s+", re.IGNORECASE)
_ESC_DISMISS_RE = re.compile(r"^(?:[│|]\s*)?esc\s+to\s+dismiss\b", re.IGNORECASE)
_ESC_CANCEL_RE = re.compile(r"\besc\s+to\s+cancel\b", re.IGNORECASE)
_TIP_LINE_RE = re.compile(r"^Tip:\s+", re.IGNORECASE)
_SINGLE_EFFORT_WORD_RE = re.compile(r"^(?:none|low|medium|high|xhigh|max)$", re.IGNORECASE)
_BRAILLE_SPINNER_RE = re.compile(r"^[\u2800-\u28ff]+\s*(.+)$")
_TOOL_ACTIVITY_RE = re.compile(
    r"^[○◯●•✓▸▹]?\s*(?:Explored|Exploring|Running|Ran|Reading|Read|Searching|Searched|Editing|Edited|Writing|Wrote|Listing|Listed|Checking|Checked)\b(?:\s+\d+\s+files?|\s*\(|\s+command|\s+files?|\s+project|\s+directory)",
    re.IGNORECASE,
)
_CTRL_O_EXPAND_RE = re.compile(r"\(ctrl\+o\s+to\s+expand\)", re.IGNORECASE)
_ACTIVE_VERB_RE = re.compile(
    r"^(?:Running|Exploring|Reading|Searching|Editing|Writing|Listing|Checking)\b",
    re.IGNORECASE,
)
_KEYBOARD_HINT_RE = re.compile(r"^Keyboard:\s*↑\/↓", re.IGNORECASE)
_AGY_DIALOG_FOOTER_RE = re.compile(r"\besc\s+Go\s+Back\b|\benter\s+Select\b", re.IGNORECASE)
_CTRL_C_EXIT_RE = re.compile(r"^ctrl\+c\s+to\s+exit\b", re.IGNORECASE)
_AUTO_MODE_LINE_RE = re.compile(r"^[>❯›]\s+Auto mode:", re.IGNORECASE)
_AUTO_APPROVE_WRAP_RE = re.compile(r"^auto-approve\.\.\.$", re.IGNORECASE)
_CLEAR_SEARCH_RE = re.compile(r"^Clear search$", re.IGNORECASE)
_EFFORT_SCALE_RE = re.compile(
    r"^(?:none|low|medium|high|xhigh|max)(?:\s+(?:none|low|medium|high|xhigh|max)){2,}$",
    re.IGNORECASE,
)
_THOUGHT_LINE_RE = re.compile(r"^[▸▹▾•*]?\s*(Thought for [^\r\n]+)$", re.IGNORECASE)
_PROMPT_MARKER_LINE_RE = re.compile(r"^[>❯›]\s+(.+)$")
_GLUED_TRAILING_DIVIDER_RE = re.compile(r"[_\-─━═]{4,}$")
_BARE_TRIANGLE_RE = re.compile(r"^[▸▹▾►◄◂]+$")
_BLOCK_ART_CHAR_RE = re.compile(r"[▀▄█▌▐░▒▓■□▪▫]")
_SLASH_REPLY_PREFIX_RE = re.compile(r"^(\s*)└\s+")
_UNICODE_BULLET_RE = re.compile(r"^(\s*)[•◦]\s+")
_SOLID_BULLET_RE = re.compile(r"^(\s*)●\s+")
_CODE_FENCE_RE = re.compile(r"^```")
_HEADING_RE = re.compile(r"^#{1,6}\s+")
_TABLE_ROW_RE = re.compile(r"^\|.*\|$")
_BLOCKQUOTE_RE = re.compile(r"^>\s?")
_LIST_ITEM_START_RE = re.compile(r"^(?:[-*+]\s+|\d+[.)]\s+)")

_SWITCH_MODEL_HEADING_RE = re.compile(r"^Switch Model$", re.IGNORECASE)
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


def is_cli_launch_prompt(prompt: str, provider: str) -> bool:
    if provider == "shell":
        return False
    parts = prompt.strip().split(None, 1)
    if not parts:
        return False
    first = parts[0].lower()
    return first == provider or (provider == "agy" and first == "antigravity")


def _is_block_art_line(trimmed: str) -> bool:
    if re.search(r"[A-Za-z0-9]", trimmed):
        return False
    return len(_BLOCK_ART_CHAR_RE.findall(trimmed)) >= 4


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
        or _TIP_LINE_RE.match(trimmed)
        or _SINGLE_EFFORT_WORD_RE.match(trimmed)
        or is_bare_prompt_line(trimmed)
    )


def _is_noise_line(trimmed: str) -> bool:
    return bool(
        is_divider_line(trimmed)
        or _SHORTCUT_FOOTER_RE.match(trimmed)
        or _STATUS_FOOTER_RE.match(trimmed)
        or _ESC_DISMISS_RE.match(trimmed)
        or _KEYBOARD_HINT_RE.match(trimmed)
        or _AGY_DIALOG_FOOTER_RE.search(trimmed)
        or _CTRL_C_EXIT_RE.match(trimmed)
        or _AUTO_MODE_LINE_RE.match(trimmed)
        or _AUTO_APPROVE_WRAP_RE.match(trimmed)
        or _CLEAR_SEARCH_RE.match(trimmed)
        or _EFFORT_SCALE_RE.match(trimmed)
        or _BARE_TRIANGLE_RE.match(trimmed)
        or is_bare_prompt_line(trimmed)
        or _is_block_art_line(trimmed)
    )


def _normalize_activity(raw: str) -> str:
    text = re.sub(r"^[○◯●•✓▸▹]\s*", "", raw)
    text = _CTRL_O_EXPAND_RE.sub("", text)
    text = re.sub(r"\s+Tip:\s.*$", "", text, flags=re.IGNORECASE)
    text = re.sub(r"\s+esc\s+to\s+cancel\b.*$", "", text, flags=re.IGNORECASE)
    text = re.sub(r"\s+\d+s$", "", text)
    return re.sub(r"\s{2,}", " ", text).strip()


def _dedent(lines: list[str]) -> list[str]:
    min_indent = 10_000
    in_fence = False
    for line in lines:
        trimmed = line.strip()
        if _CODE_FENCE_RE.match(trimmed):
            in_fence = not in_fence
            continue
        if in_fence or not trimmed:
            continue
        lead = len(line) - len(line.lstrip(" "))
        if lead < min_indent:
            min_indent = lead
    if min_indent in (0, 10_000):
        return lines
    out: list[str] = []
    in_fence = False
    for line in lines:
        trimmed = line.strip()
        if _CODE_FENCE_RE.match(trimmed):
            in_fence = not in_fence
            out.append(trimmed)
            continue
        out.append(line if (in_fence or not trimmed) else line[min_indent:])
    return out


def _is_structural_md(line: str) -> bool:
    trimmed = line.strip()
    if not trimmed:
        return True
    lead = len(line) - len(line.lstrip(" "))
    return bool(
        lead >= 4
        or _HEADING_RE.match(trimmed)
        or is_divider_line(trimmed)
        or _TABLE_ROW_RE.match(trimmed)
        or _BLOCKQUOTE_RE.match(trimmed)
        or _CODE_FENCE_RE.match(trimmed)
    )


def _unwrap_prose(lines: list[str]) -> list[str]:
    out: list[str] = []
    in_fence = False
    for line in lines:
        trimmed = line.strip()
        if _CODE_FENCE_RE.match(trimmed):
            in_fence = not in_fence
            out.append(trimmed)
            continue
        if in_fence:
            out.append(line)
            continue
        if not trimmed:
            out.append("")
            continue
        if not out or out[-1] == "":
            out.append(line)
            continue
        prev = out[-1]
        if _is_structural_md(prev) or _is_structural_md(line) or _LIST_ITEM_START_RE.match(trimmed):
            out.append(line)
            continue
        out[-1] = f"{prev.rstrip()} {trimmed}"
    return out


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


def clean_startup_banner(raw_lines: list[str]) -> str:
    kept: list[str] = []
    for line in raw_lines:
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
        ):
            continue
        kept.append(line.rstrip(" \t"))
    return "\n".join(collapse_blank_lines(kept))


def clean_ai_reply_lines(raw_lines: list[str]) -> tuple[str, str | None, str | None, bool]:
    """Return (markdown, thought_meta, activity_status, is_working)."""
    thought_meta: str | None = None
    activity_status: str | None = None
    is_working = False
    paren_depth = 0
    skip_tip_cont = False
    skip_effort_cont = False
    in_fence = False
    kept: list[str] = []

    for raw_line in raw_lines:
        plain_trimmed = strip_inline_emphasis(raw_line).strip()
        if _CODE_FENCE_RE.match(plain_trimmed):
            paren_depth = 0
            skip_tip_cont = False
            skip_effort_cont = False
            in_fence = not in_fence
            kept.append(plain_trimmed)
            continue
        if in_fence:
            kept.append(raw_line)
            continue
        if not plain_trimmed:
            paren_depth = 0
            skip_tip_cont = False
            kept.append("")
            continue

        if _ESC_CANCEL_RE.search(plain_trimmed):
            is_working = True
            paren_depth = 0
            skip_tip_cont = False
            skip_effort_cont = True
            continue
        if skip_effort_cont:
            skip_effort_cont = False
            if _SINGLE_EFFORT_WORD_RE.match(plain_trimmed):
                continue

        if _TIP_LINE_RE.match(plain_trimmed):
            paren_depth = 0
            skip_tip_cont = True
            continue

        spinner = _BRAILLE_SPINNER_RE.match(plain_trimmed)
        if spinner:
            is_working = True
            paren_depth = 0
            skip_tip_cont = False
            label = _normalize_activity(spinner.group(1))
            if label:
                activity_status = label
            continue

        thought = _THOUGHT_LINE_RE.match(plain_trimmed)
        if thought:
            paren_depth = 0
            skip_tip_cont = False
            thought_meta = thought.group(1).strip()
            continue

        if _is_noise_line(plain_trimmed):
            paren_depth = 0
            skip_tip_cont = False
            continue

        if paren_depth > 0:
            paren_depth = max(0, paren_depth + plain_trimmed.count("(") - plain_trimmed.count(")"))
            if _CTRL_O_EXPAND_RE.search(plain_trimmed):
                paren_depth = 0
            continue

        if _TOOL_ACTIVITY_RE.match(plain_trimmed) or _CTRL_O_EXPAND_RE.search(plain_trimmed):
            skip_tip_cont = False
            label = _normalize_activity(plain_trimmed)
            if label:
                activity_status = label
                if _ACTIVE_VERB_RE.match(label):
                    is_working = True
            delta = plain_trimmed.count("(") - plain_trimmed.count(")")
            paren_depth = max(0, delta)
            continue

        if skip_tip_cont:
            skip_tip_cont = False
            continue

        cleaned = raw_line.rstrip(" \t")
        cleaned = _SLASH_REPLY_PREFIX_RE.sub(r"\1", cleaned)
        cleaned = _UNICODE_BULLET_RE.sub(r"\1- ", cleaned)
        cleaned = _SOLID_BULLET_RE.sub(r"\1", cleaned)
        cleaned = _QUESTION_BULLET_RE.sub(r"\1- \2", cleaned)
        kept.append(cleaned)

    dedented = _dedent(kept)
    collapsed = collapse_blank_lines(dedented)
    unwrapped = _unwrap_prose(collapsed)
    return "\n".join(collapse_blank_lines(unwrapped)), thought_meta, activity_status, is_working


def _normalize_prompt(text: str) -> str:
    return re.sub(r"\s+", " ", text.strip()).lower()


def _extract_prompt_candidate(raw_line: str) -> str | None:
    trimmed = raw_line.strip()
    match = _PROMPT_MARKER_LINE_RE.match(trimmed)
    if not match:
        return None
    text = _GLUED_TRAILING_DIVIDER_RE.sub("", match.group(1)).strip()
    if not text or _AUTO_MODE_LINE_RE.match(trimmed) or is_bare_prompt_line(text):
        return None
    return text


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

        ctrl_match = _AGY_CONTROL_ROW_RE.match(raw_line)
        if ctrl_match:
            in_controls = True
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
            sequences=arrow_sequences(idx - found_hl),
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
) -> tuple[list[TrackedTurn], dict[int, int]]:
    """Match tracked AI turns sequentially AND capture Terminal-typed prompts in order."""
    match_by_idx: dict[int, int] = {}
    search_from = 0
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
        for line_idx in range(transcript_end):
            cand = _extract_prompt_candidate(lines[line_idx])
            if not cand:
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

    ai_turns, match_by_idx = _merge_terminal_typed_ai_turns(plain_lines, transcript_end, ai_turns)
    first_ai_line = min(match_by_idx.values()) if match_by_idx else None
    startup_end = first_ai_line if first_ai_line is not None else transcript_end
    cleaned_startup = clean_startup_banner(plain_lines[:startup_end])

    entries: list[ChatTurnEntry] = []
    for turn in pre_launch:
        block: ChatTurnBlock | None = (
            ChatOutputBlock(format="plain", text=turn.cached_text)
            if turn.cached_text
            else None
        )
        entries.append(ChatTurnEntry(id=turn.id, prompt=turn.prompt, block=block))

    leading_block: ChatTurnBlock | None = None
    if launch_turn is not None:
        text = cleaned_startup if cleaned_startup else (launch_turn.cached_text or "")
        if cleaned_startup:
            launch_turn.cached_text = cleaned_startup
            launch_turn.is_startup = True
        entries.append(
            ChatTurnEntry(
                id=launch_turn.id,
                prompt=launch_turn.prompt,
                block=ChatStartupBlock(text=text) if text else None,
            )
        )
    elif cleaned_startup:
        leading_block = ChatStartupBlock(text=cleaned_startup)

    for idx, turn in enumerate(ai_turns):
        match_idx = match_by_idx.get(idx)
        if match_idx is None:
            if turn.cached_text or turn.cached_thought_meta:
                block = ChatOutputBlock(
                    format="markdown",
                    text=turn.cached_text or "",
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
            entries.append(ChatTurnEntry(id=turn.id, prompt=turn.prompt, block=block))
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
        md, thought_meta, activity, is_working = clean_ai_reply_lines(
            styled_lines[reply_start:next_boundary]
        )
        if md or thought_meta is not None:
            if md:
                turn.cached_text = md
            if thought_meta is not None:
                turn.cached_thought_meta = thought_meta
            block = ChatOutputBlock(
                format="markdown",
                text=md or (turn.cached_text or ""),
                thought_meta=thought_meta or turn.cached_thought_meta,
            )
        elif interaction is None and (
            is_working
            or activity is not None
            or (idx == len(ai_turns) - 1 and not turn.prompt.lstrip().startswith("/"))
        ):
            block = ChatLoadingBlock(activity=activity)
        elif turn.cached_text:
            block = ChatOutputBlock(
                format="markdown",
                text=turn.cached_text,
                thought_meta=turn.cached_thought_meta,
            )
        else:
            block = None

        entries.append(ChatTurnEntry(id=turn.id, prompt=turn.prompt, block=block))

    return leading_block, entries, interaction


def parse_agy_state(
    plain_lines: list[str],
    styled_lines: list[str],
    tracked_turns: list[TrackedTurn],
) -> tuple[ChatTurnBlock | None, list[ChatTurnEntry], ChatInteraction | None]:
    return parse_ai_cli_state(plain_lines, styled_lines, tracked_turns, provider="agy")
