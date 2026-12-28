from __future__ import annotations

import re
from dataclasses import dataclass

from bro_cli.middleware.types import (
    ChatChoiceInteraction,
    ChatChoiceOption,
    ChatInteraction,
    ChatMultiChoiceInteraction,
    ChatMultiChoiceOption,
    ChatOutputBlock,
    ChatRawFallbackBlock,
    ChatStartupBlock,
    ChatTurnBlock,
    ChatWriteInInteraction,
)

DIVIDER_LINE_RE = re.compile(r"^[_\-─━═╌╍┄┅┈┉·•]{6,}$")
BARE_PROMPT_MARKERS_RE = re.compile(r"^[>$#%❯›](?:\s+[>$#%❯›])*$")
PS_PROMPT_RE = re.compile(r"^(?:\([^)\r\n]+\)\s+)?PS\s+[^<>\r\n]+>$")
WIN_PATH_PROMPT_RE = re.compile(r"^(?:\([^)\r\n]+\)\s+)?[A-Za-z]:\\[^<>\r\n]*>$")
TOKEN_PROMPT_RE = re.compile(r"^(?:\([^)\r\n]+\)\s+)?[^\s<>]*[^\s<>=-][>$#%❯]$")
PROMPT_PREFIX_LINE_RE = re.compile(
    r"^((?:\([^)\r\n]+\)\s+)?(?:PS\s+[^<>\r\n]+>|[A-Za-z]:\\[^<>\r\n]*>|[^\s<>]*[^\s<>=-][>$#%❯]|[>$#%❯›](?:\s+[>$#%❯›])*))\s+(.+)$"
)
CURSOR_OPTION_RE = re.compile(r"^(\s*)([❯▸›●>])\s+(.+?)\s*$")
NUMBERED_OPTION_RE = re.compile(r"^\s*(\d+)[.)]\s+(.+?)\s*$")
CURSOR_NUMBERED_OPTION_RE = re.compile(
    r"^\s*(?:([❯▸›●>│┃|])\s+)?(\d+)[.)]\s+(.+?)\s*$"
)
ALPHA_OPTION_RE = re.compile(r"^\s*[a-zA-Z][.)]\s+\S")
BULLET_OPTION_RE = re.compile(r"^\s*[○◯◻☐☑✓·•\-*]\s+\S")
CHECKBOX_OPTION_RE = re.compile(
    r"^(\s*)(?:([❯▸›●>])\s+)?(\[[ xX✓✔]\]|[☐☑☒✓◯◉])\s+(.+?)\s*$"
)
CURRENT_TAG_RE = re.compile(r"\s*\(current\)\s*$", re.IGNORECASE)
FOOTER_HINT_RE = re.compile(
    r"^\s*(?:esc\s+to\s+(?:go\s+back|cancel|exit)|use\s+arrow\s+keys|enter\s+to\s+(?:select|confirm)|space\s+to\s+toggle|↑\/↓|ctrl\+c\s+to\s+exit)\b",
    re.IGNORECASE,
)
GENERIC_DIALOG_FOOTER_RE = re.compile(
    r"\benter\b.*\besc\b|\besc\b.*\benter\b|\besc\s+to\s+(?:go\s+back|cancel|exit)\b|\bspace\s+to\s+toggle\b",
    re.IGNORECASE,
)
YES_NO_PROMPT_RE = re.compile(
    r"\[[yY]\/[nN]\]|\([yY]\/[nN]\)|\b(?:yes\/no|y\/n)\b\s*[?:]?\s*$|continue\?\s*$",
    re.IGNORECASE,
)
ENTER_PROMPT_RE = re.compile(r"press\s+(?:enter|return|any\s+key)|hit\s+enter", re.IGNORECASE)
SECRET_PROMPT_RE = re.compile(
    r"(?:\bpassword\b|\bpassphrase\b|\bsecret\b|\bapi[_\s-]?key\b|\benter\s+pin\b)[^:\r\n]*:\s*$|\[sudo\]\s+password",
    re.IGNORECASE,
)
WRITE_IN_PROMPT_RE = re.compile(
    r"^(?:enter|type|provide|input)\s+(?:a\s+|the\s+|your\s+)?[^?.\r\n]{2,50}:\s*$",
    re.IGNORECASE,
)
BOLD_ITALIC_STRIP_RE = re.compile(r"\*\*([^*]+)\*\*|\*([^*]+)\*")


@dataclass
class TrackedTurn:
    id: str
    prompt: str
    start_line: int = 0
    origin: str = "chat"  # "chat" | "terminal"
    provider: str = "shell"
    frozen: bool = False
    cached_text: str | None = None
    cached_format: str = "markdown"
    cached_thought_meta: str | None = None
    is_startup: bool = False
    is_pre_launch_shell: bool = False


def render_cached_turn_block(turn: TrackedTurn) -> ChatTurnBlock | None:
    if turn.is_startup and turn.cached_text:
        return ChatStartupBlock(text=turn.cached_text)
    if turn.cached_text:
        return ChatOutputBlock(
            format="plain" if turn.cached_format == "plain" else "markdown",
            text=turn.cached_text,
            thought_meta=turn.cached_thought_meta,
        )
    return None


def strip_inline_emphasis(line: str) -> str:
    return BOLD_ITALIC_STRIP_RE.sub(lambda m: m.group(1) or m.group(2) or "", line)


def is_divider_line(line: str) -> bool:
    return bool(DIVIDER_LINE_RE.match(line.strip()))


def is_bare_prompt_line(line: str) -> bool:
    trimmed = line.strip()
    if not trimmed:
        return False
    return bool(
        BARE_PROMPT_MARKERS_RE.match(trimmed)
        or PS_PROMPT_RE.match(trimmed)
        or WIN_PATH_PROMPT_RE.match(trimmed)
        or TOKEN_PROMPT_RE.match(trimmed)
    )


def parse_prompt_and_command(line: str) -> str | None:
    """Return the command text if a shell line starts with a bare prompt prefix."""
    stripped = line.strip()
    if not stripped:
        return None
    match = PROMPT_PREFIX_LINE_RE.match(stripped)
    if not match:
        return None
    prompt_prefix, command = match.group(1), match.group(2).strip()
    if not command or not is_bare_prompt_line(prompt_prefix):
        return None
    return command


def is_echoed_prompt_line(line: str, echoed_prompt: str) -> bool:
    trimmed_line = line.strip()
    trimmed_prompt = echoed_prompt.strip()
    if not trimmed_line or not trimmed_prompt:
        return False
    if trimmed_line == trimmed_prompt:
        return True
    if trimmed_line.endswith(trimmed_prompt):
        prefix = trimmed_line[: len(trimmed_line) - len(trimmed_prompt)]
        return prefix[-1:].isspace() and is_bare_prompt_line(prefix)
    return False


def collapse_blank_lines(lines: list[str]) -> list[str]:
    out: list[str] = []
    for line in lines:
        if line.strip() == "":
            if out and out[-1] != "":
                out.append("")
            continue
        out.append(line)
    while out and out[-1] == "":
        out.pop()
    return out


def arrow_sequences(delta: int, tail: str = "\r") -> list[str]:
    if delta == 0:
        return [tail]
    step = "\x1b[B" if delta > 0 else "\x1b[A"
    return [step] * abs(delta) + [tail]


def detect_write_in_prompt(lines: list[str]) -> ChatWriteInInteraction | None:
    """Detect password/secret prompts and explicit free-text write-in prompts."""
    for line in reversed(lines):
        trimmed = strip_inline_emphasis(line).strip()
        if not trimmed or is_divider_line(trimmed) or FOOTER_HINT_RE.match(trimmed):
            continue
        if SECRET_PROMPT_RE.search(trimmed):
            return ChatWriteInInteraction(
                title="Password required",
                prompt_text=trimmed,
                placeholder="Enter secret...",
                masked=True,
                dismiss_sequence="\x03",
            )
        if WRITE_IN_PROMPT_RE.match(trimmed):
            return ChatWriteInInteraction(
                title="Input required",
                prompt_text=trimmed,
                placeholder="Type your response...",
                masked=False,
                dismiss_sequence="\x1b",
            )
        return None
    return None


def detect_multi_choice_interaction(
    lines: list[str],
) -> tuple[ChatMultiChoiceInteraction, int] | None:
    """Detect live checkbox multi-select menus (Space toggles live, Enter confirms)."""
    end_idx = len(lines) - 1
    while end_idx >= 0 and (
        not strip_inline_emphasis(lines[end_idx]).strip()
        or is_divider_line(strip_inline_emphasis(lines[end_idx]))
        or FOOTER_HINT_RE.match(strip_inline_emphasis(lines[end_idx]))
    ):
        end_idx -= 1
    if end_idx < 1:
        return None

    hits: list[tuple[int, bool, bool, str]] = []
    idx = end_idx
    while idx >= 0:
        raw = strip_inline_emphasis(lines[idx])
        match = CHECKBOX_OPTION_RE.match(raw)
        if not match:
            break
        highlighted = bool(match.group(2))
        marker = match.group(3)
        checked = marker in {"[x]", "[X]", "[✓]", "[✔]", "☑", "☒", "✓", "◉"}
        label = match.group(4).strip()
        hits.append((idx, checked, highlighted, label))
        idx -= 1

    if len(hits) < 2 or len(hits) > 12:
        return None

    hits.reverse()
    opt_start = hits[0][0]
    found_highlight = next((i for i, item in enumerate(hits) if item[2]), 0)

    title = "Select options"
    raw_start = opt_start
    for scan in range(opt_start - 1, -1, -1):
        trimmed = strip_inline_emphasis(lines[scan]).strip()
        if not trimmed or is_divider_line(trimmed):
            continue
        if len(trimmed) <= 64 and not is_bare_prompt_line(trimmed):
            title = trimmed
            raw_start = scan
        break

    options = [
        ChatMultiChoiceOption(
            label=label,
            checked=checked,
            highlighted=(i == found_highlight),
            toggle_sequences=arrow_sequences(i - found_highlight, tail=" "),
        )
        for i, (_line_idx, checked, _hl, label) in enumerate(hits)
    ]
    return (
        ChatMultiChoiceInteraction(
            title=title,
            options=options,
            confirm_sequence="\r",
            dismiss_sequence="\x1b",
        ),
        raw_start,
    )


def _is_sibling_option(line: str, text_indent: int) -> bool:
    if not line.strip():
        return False
    if (
        CURSOR_OPTION_RE.match(line)
        or NUMBERED_OPTION_RE.match(line)
        or ALPHA_OPTION_RE.match(line)
        or BULLET_OPTION_RE.match(line)
    ):
        return True
    lead = len(line) - len(line.lstrip(" "))
    return lead >= max(2, text_indent)


def extract_wrapped_numbered_options(
    plain_lines: list[str],
    start_idx: int,
    end_idx: int,
) -> tuple[list[tuple[int, str, bool]], int] | None:
    """Parse sequential numbered options (1..N) while joining soft-wrapped continuation lines."""
    items: list[tuple[int, str, bool]] = []
    first_opt_idx = -1
    i = start_idx
    while i <= end_idx:
        raw = plain_lines[i].strip()
        if not raw:
            if items:
                # Allow blank separator lines between numbered options if another sequential item follows.
                peek = i + 1
                while peek <= end_idx and not plain_lines[peek].strip():
                    peek += 1
                if peek <= end_idx:
                    next_match = CURSOR_NUMBERED_OPTION_RE.match(plain_lines[peek])
                    if next_match and int(next_match.group(2)) == items[-1][0] + 1:
                        i = peek
                        continue
            i += 1
            continue
        match = CURSOR_NUMBERED_OPTION_RE.match(plain_lines[i])
        if match:
            marker = match.group(1)
            num = int(match.group(2))
            label = match.group(3).strip()
            if not items:
                first_opt_idx = i
                items.append((num, label, bool(marker)))
            elif num == items[-1][0] + 1:
                items.append((num, label, bool(marker)))
            else:
                break
            i += 1
            continue
        if items:
            # Join wrapped continuation lines onto the previous option label.
            cont = re.sub(r"^[│┃|]\s*", "", raw).strip()
            if cont:
                prev_num, prev_label, prev_hl = items[-1]
                sep = "" if cont[0] in ".,;:!?)]}" else " "
                items[-1] = (prev_num, f"{prev_label}{sep}{cont}", prev_hl)
        i += 1

    if not (2 <= len(items) <= 12) or first_opt_idx < 0:
        return None
    return items, first_opt_idx


def detect_single_choice_interaction(
    lines: list[str],
    last_submitted_prompt: str | None = None,
    *,
    require_footer: bool = False,
) -> tuple[ChatChoiceInteraction, int] | None:
    """Detect cursor-marked or numbered single-choice menus and yes/no/enter prompts."""
    plain = [strip_inline_emphasis(line) for line in lines]
    end_idx = len(plain) - 1
    saw_footer = False
    while end_idx >= 0:
        trimmed = plain[end_idx].strip()
        if not trimmed or is_divider_line(trimmed):
            end_idx -= 1
            continue
        if FOOTER_HINT_RE.match(trimmed) or GENERIC_DIALOG_FOOTER_RE.search(trimmed):
            saw_footer = True
            end_idx -= 1
            continue
        break

    if end_idx < 0 or is_bare_prompt_line(plain[end_idx]):
        return None
    if require_footer and not saw_footer:
        return None

    block_start = end_idx
    while (
        block_start > 0
        and plain[block_start - 1].strip() != ""
        and not is_divider_line(plain[block_start - 1])
    ):
        block_start -= 1

    block = plain[block_start : end_idx + 1]
    if len(block) >= 2:
        cursor_hits: list[tuple[int, int]] = []
        for i, line in enumerate(block):
            match = CURSOR_OPTION_RE.match(line)
            if match:
                marker_end = line.index(match.group(2), len(match.group(1))) + 1
                rest = line[marker_end:]
                gap = len(rest) - len(rest.lstrip(" "))
                cursor_hits.append((i, marker_end + gap))

        if len(cursor_hits) == 1:
            cursor_idx, text_indent = cursor_hits[0]
            if last_submitted_prompt and is_echoed_prompt_line(
                block[cursor_idx], last_submitted_prompt
            ):
                return None
            opt_start = cursor_idx
            while opt_start > 0 and _is_sibling_option(block[opt_start - 1], text_indent):
                opt_start -= 1
            opt_end = cursor_idx
            while opt_end < len(block) - 1 and _is_sibling_option(block[opt_end + 1], text_indent):
                opt_end += 1
            count = opt_end - opt_start + 1
            if 2 <= count <= 12 and opt_end == len(block) - 1:
                heading_idx = block_start + opt_start - 1 if opt_start > 0 else -1
                if heading_idx < 0:
                    for scan in range(block_start - 1, -1, -1):
                        trimmed = plain[scan].strip()
                        if not trimmed or is_divider_line(trimmed):
                            continue
                        if len(trimmed) <= 64 and not is_bare_prompt_line(trimmed):
                            heading_idx = scan
                        break
                title = plain[heading_idx].strip() if heading_idx >= 0 else "Choose option"
                raw_start = heading_idx if heading_idx >= 0 else block_start + opt_start
                highlighted_rel = cursor_idx - opt_start
                options: list[ChatChoiceOption] = []
                for i in range(opt_start, opt_end + 1):
                    match = CURSOR_OPTION_RE.match(block[i])
                    raw_label = match.group(3).strip() if match else block[i].strip()
                    is_current = bool(CURRENT_TAG_RE.search(raw_label))
                    label = CURRENT_TAG_RE.sub("", raw_label).strip() if is_current else raw_label
                    rel_idx = i - opt_start
                    options.append(
                        ChatChoiceOption(
                            label=label,
                            selected=(rel_idx == highlighted_rel),
                            current=is_current,
                            sequences=arrow_sequences(rel_idx - highlighted_rel),
                        )
                    )
                return (
                    ChatChoiceInteraction(
                        title=title,
                        options=options,
                        dismiss_sequence="\x1b",
                    ),
                    raw_start,
                )

        wrapped = extract_wrapped_numbered_options(plain, block_start, end_idx)
        if wrapped is not None:
            items, opt_line_idx = wrapped
            heading_idx = opt_line_idx - 1 if opt_line_idx > block_start else -1
            if heading_idx < 0:
                for scan in range(opt_line_idx - 1, -1, -1):
                    trimmed = plain[scan].strip()
                    if not trimmed or is_divider_line(trimmed):
                        continue
                    if len(trimmed) <= 80 and not is_bare_prompt_line(trimmed):
                        heading_idx = scan
                    break
            title = plain[heading_idx].strip() if heading_idx >= 0 else "Choose option"
            raw_start = heading_idx if heading_idx >= 0 else opt_line_idx
            any_hl = any(hl for _num, _label, hl in items)
            hl_idx = next((idx for idx, (_num, _label, hl) in enumerate(items) if hl), 0)
            options = [
                ChatChoiceOption(
                    label=f"{num}. {label}",
                    selected=(any_hl and idx == hl_idx),
                    sequences=arrow_sequences(idx - hl_idx) if any_hl else [f"{num}\r"],
                )
                for idx, (num, label, _hl) in enumerate(items)
            ]
            return (
                ChatChoiceInteraction(
                    title=title,
                    options=options,
                    dismiss_sequence="\x1b",
                ),
                raw_start,
            )

    if require_footer:
        return None

    last_line = plain[end_idx].strip()
    if YES_NO_PROMPT_RE.search(last_line):
        return (
            ChatChoiceInteraction(
                title=last_line,
                options=[
                    ChatChoiceOption(label="Yes", selected=True, sequences=["y\r"]),
                    ChatChoiceOption(label="No", sequences=["n\r"]),
                ],
                dismiss_sequence="\x03",
            ),
            end_idx,
        )
    if ENTER_PROMPT_RE.search(last_line):
        return (
            ChatChoiceInteraction(
                title=last_line,
                options=[ChatChoiceOption(label="Enter", selected=True, sequences=["\r"])],
                dismiss_sequence="\x03",
            ),
            end_idx,
        )
    return None


def make_raw_fallback(text: str, reason: str = "unrecognized_screen") -> ChatInteraction:
    return ChatRawFallbackBlock(text=text, reason=reason)
