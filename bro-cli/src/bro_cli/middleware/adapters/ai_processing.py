from __future__ import annotations

import re

from bro_cli.api.schemas import TerminalProvider
from bro_cli.middleware.adapters.common import (
    collapse_blank_lines,
    is_bare_prompt_line,
    is_divider_line,
    strip_inline_emphasis,
)
from bro_cli.middleware.types import ChatMeta

SHORTCUT_FOOTER_RE = re.compile(r"^\?\s+for\s+shortcuts\b", re.IGNORECASE)
STATUS_FOOTER_RE = re.compile(r"^(?:auto|safe|plan|normal)\s*[·•]\s+", re.IGNORECASE)
ESC_DISMISS_RE = re.compile(r"^(?:[│|]\s*)?esc\s+to\s+dismiss\b", re.IGNORECASE)
ESC_CANCEL_RE = re.compile(r"\besc\s+to\s+cancel\b", re.IGNORECASE)
KEYBOARD_HINT_RE = re.compile(r"^Keyboard:\s*↑\/↓", re.IGNORECASE)
AGY_DIALOG_FOOTER_RE = re.compile(r"\besc\s+Go\s+Back\b|\benter\s+Select\b", re.IGNORECASE)
AUTO_MODE_LINE_RE = re.compile(r"^[>❯›]\s+Auto mode:", re.IGNORECASE)
AUTO_APPROVE_WRAP_RE = re.compile(r"^auto-approve\.\.\.$", re.IGNORECASE)

BOX_BORDER_LINE_RE = re.compile(r"^[┌┐└┘╭╮╰╯─━═\s]+$")
UNICODE_BOX_PIPE_RE = re.compile(r"^[│┃]")
ASCII_CALLOUT_PIPE_RE = re.compile(r"^\|(?!.*\|.*\s*$)")
PROMO_LINE_RE = re.compile(
    r"^(?:[│┃|]\s*)?Introducing\s+(?:Gemini|Claude|Codex|GPT|Antigravity)\b",
    re.IGNORECASE,
)
MODEL_SET_LINE_RE = re.compile(
    r"^(?:[└⎿│├>❯›]\s*)?(?:Model|Effort)\s+set\s+to\s+(.+)$",
    re.IGNORECASE,
)
ECHOED_SLASH_SYSTEM_PROMPT_RE = re.compile(r"^[>❯›]\s+/(?:model|effort)\b", re.IGNORECASE)
_STATUS_META_RE = re.compile(
    r"^(auto|safe|plan|normal)\s*[·•]\s*([^·•\r\n]+?)(?:\s*[·•]\s*(none|low|medium|high|xhigh|max))?\s*$",
    re.IGNORECASE,
)
_MODEL_PAREN_EFFORT_RE = re.compile(
    r"^(.+?)\s*\((none|low|medium|high|xhigh|max)\)\s*$",
    re.IGNORECASE,
)
_ESC_DISMISS_INLINE_RE = re.compile(r"\besc\s+to\s+dismiss\b", re.IGNORECASE)

_CTRL_C_EXIT_RE = re.compile(r"^ctrl\+c\s+to\s+exit\b", re.IGNORECASE)
_CLEAR_SEARCH_RE = re.compile(r"^Clear search$", re.IGNORECASE)
_EFFORT_SCALE_RE = re.compile(
    r"^(?:none|low|medium|high|xhigh|max)(?:\s+(?:none|low|medium|high|xhigh|max)){2,}$",
    re.IGNORECASE,
)
_BARE_TRIANGLE_RE = re.compile(r"^[▸▹▾►◄◂]+$")
_BLOCK_ART_CHAR_RE = re.compile(r"[▀▄█▌▐░▒▓■□▪▫]")
_SINGLE_EFFORT_WORD_RE = re.compile(r"^(?:none|low|medium|high|xhigh|max)$", re.IGNORECASE)
_TIP_LINE_RE = re.compile(r"^(?:[└⎿│├|]\s*)?Tip:\s+", re.IGNORECASE)
_THOUGHT_LINE_RE = re.compile(
    r"^[▸▹▾►●○◯⏺•*✓∴]?\s*(Thought for [^\r\n]+)$", re.IGNORECASE
)
_THINKING_LINE_RE = re.compile(
    r"^[▸▹▾►●○◯⏺•*✓∴]?\s*Thinking(?:\.{3}|…)?(?:\s*\([^)]*\))?$", re.IGNORECASE
)
_SPINNER_RE = re.compile(r"^(?:[\u2800-\u28ff]+|[✶✻✽✢✳⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏])\s+(.+)$")
_EXPAND_HINT_RE = re.compile(
    r"\(ctrl\+[or]\s+to\s+expand\)|\besc\s+to\s+interrupt\b", re.IGNORECASE
)
_TREE_DETAIL_LINE_RE = re.compile(r"^\s*[└⎿│├]\s+")
_COLLAPSED_LINES_RE = re.compile(r"^\s*…\s*\+\d+\s+lines?\b", re.IGNORECASE)

_ACTION_VERBS = (
    r"Explored|Exploring|Ran|Running|Read|Reading|Searched|Searching|"
    r"Edited|Editing|Updated|Updating|Created|Creating|Wrote|Writing|"
    r"Deleted|Deleting|Listed|Listing|Checked|Checking|Called|Calling|"
    r"Fetched|Fetching|Executed|Executing|Used|Analyzed|Analyzing|"
    r"Inspected|Inspecting|Applied|Applying|Patched|Patching|"
    r"Viewed|Viewing|Opened|Opening|Browsed|Browsing|Found|Finding|Working"
)
_TOOL_COUNTED_RE = re.compile(
    rf"^[○◯●⏺•✓✗▸▹]?\s*(?:{_ACTION_VERBS})\s+\d+\s+"
    r"(?:files?|commands?|tools?|matches?|results?|lines?|directories|dirs?|"
    r"symbols?|references?|edits?|changes?|patches?|items?|chunks?|pages?|"
    r"tests?|errors?|warnings?|packages?|modules?|entries)\b",
    re.IGNORECASE,
)
_TOOL_CALL_RE = re.compile(
    rf"^[○◯●⏺•✓✗▸▹]?\s*(?:{_ACTION_VERBS}|Bash|Edit|MultiEdit|Write|Grep|Glob|LS|"
    r"WebFetch|WebSearch|Task|Agent|TodoWrite|NotebookEdit|MCP|Shell|Exec|"
    r"Search|Fetch|Update|Patch|ApplyPatch|ViewFile|RunCommand)\s*\(",
    re.IGNORECASE,
)
_TOOL_BULLET_HEADER_RE = re.compile(
    r"^[○◯●⏺•✓✗▸▹]\s*(?:Explored|Exploring|Ran|Running|Searched|Searching|Edited|Editing|Thinking|Working)\s*$",
    re.IGNORECASE,
)
_TOOL_BULLET_RUN_RE = re.compile(r"^[○◯●⏺•✓✗▸▹]\s*(?:Ran|Running)\s+\S", re.IGNORECASE)
_TOOL_BULLET_PATH_RE = re.compile(
    r"^[○◯●⏺•✓✗▸▹]\s*(?:Edited|Created|Deleted|Updated|Read|Wrote)\s+\S*(?:[/\\.]\S+|\(\+\d+)",
    re.IGNORECASE,
)
_TOOL_ELLIPSIS_RE = re.compile(
    r"^[○◯●⏺•✓✗▸▹]?\s*(?:Running|Exploring|Reading|Searching|Editing|Writing|Listing|Checking|Working|Thinking)"
    r"\s+(?:command|files?|project|directory)[^a-zA-Z0-9]*\.{2,}",
    re.IGNORECASE,
)
_ACTIVE_VERB_RE = re.compile(
    r"^(?:Running|Exploring|Reading|Searching|Editing|Writing|Listing|Checking|"
    r"Working|Thinking|Analyzing|Inspecting|Executing|Calling|Fetching|Updating|"
    r"Creating|Deleting|Applying|Patching|Viewing|Opening|Browsing|Finding)\b",
    re.IGNORECASE,
)

_SLASH_REPLY_PREFIX_RE = re.compile(r"^(\s*)└\s+")
_UNICODE_BULLET_RE = re.compile(r"^(\s*)[•◦]\s+")
_SOLID_BULLET_RE = re.compile(r"^(\s*)●\s+")
_QUESTION_BULLET_RE = re.compile(r"^(\s*)\?\s+(.+)$")
_CODE_FENCE_RE = re.compile(r"^```")
_HEADING_RE = re.compile(r"^#{1,6}\s+")
_TABLE_ROW_RE = re.compile(r"^\|.*\|$")
_TABLE_JUNCTION_CHARS = "┬┼┴╬╤╧╋"
_TABLE_SEP_LINE_RE = re.compile(r"^[│┃|+\-─━═├┤┼╋╬┬┴╤╧:\s]+$")
_TABLE_BORDER_TOP_RE = re.compile(r"^[┌┐╭╮┬┳╦─━═\s]+$")
_TABLE_BORDER_BOTTOM_RE = re.compile(r"^[└┘╰╯┴┻╩─━═\s]+$")
_TABLE_PIPE_SPLIT_RE = re.compile(r"[│┃|]")
_TREE_LINE_RE = re.compile(r"^\s*(?:[│┃]\s*)*[├└┣┗][─━]{1,3}\s+\S")
_TREE_ROOT_RE = re.compile(r"^\s*[^\s│┃├└]+/\s*$")
_BLOCKQUOTE_RE = re.compile(r"^>\s?")
_LIST_ITEM_START_RE = re.compile(r"^(?:[-*+]\s+|\d+[.)]\s+)")


def _is_terminal_table_sep(trimmed: str) -> bool:
    if not trimmed or not _TABLE_SEP_LINE_RE.match(trimmed):
        return False
    rule_count = sum(1 for ch in trimmed if ch in "-─━═")
    has_junction_or_pipe = any(ch in "┼╋╬+|│┃" for ch in trimmed)
    return rule_count >= 2 and has_junction_or_pipe


def _split_terminal_table_cells(
    line: str,
    *,
    strip_left: bool = True,
    strip_right: bool = True,
) -> list[str]:
    stripped = line.strip()
    if strip_left and stripped and stripped[0] in "│┃|":
        stripped = stripped[1:]
    if strip_right and stripped and stripped[-1] in "│┃|":
        stripped = stripped[:-1]
    return [cell.strip() for cell in _TABLE_PIPE_SPLIT_RE.split(stripped)]


def _is_table_pipe_row(line: str) -> bool:
    trimmed = line.strip()
    if (
        not trimmed
        or _is_terminal_table_sep(trimmed)
        or _TABLE_BORDER_TOP_RE.match(trimmed)
        or _TABLE_BORDER_BOTTOM_RE.match(trimmed)
    ):
        return False
    pipe_count = sum(1 for ch in trimmed if ch in "│┃|")
    if pipe_count == 0:
        return False
    if trimmed[0] in "│┃|" and trimmed[-1] in "│┃|":
        return len(_split_terminal_table_cells(trimmed, strip_left=True, strip_right=True)) >= 2
    if trimmed[0] in "│┃|":
        return pipe_count >= 2
    return len(_split_terminal_table_cells(trimmed, strip_left=False, strip_right=False)) >= 2


def _is_table_box_run(run: list[str]) -> bool:
    if any(any(ch in _TABLE_JUNCTION_CHARS for ch in line) for line in run):
        return True
    return any(_is_table_pipe_row(line) for line in run)


def _join_table_cell(prev: str, nxt: str) -> str:
    if not prev:
        return nxt
    if not nxt:
        return prev
    if prev.endswith("**") and nxt.startswith("**"):
        left = prev[:-2]
        right = nxt[2:]
        if left.endswith("-") and right[:1].isalnum():
            return f"{left}{right}"
        return f"{left} {right}"
    if prev.endswith("-") and nxt[:1].isalnum():
        return f"{prev}{nxt}"
    return f"{prev} {nxt}"


def _cell_ends_mid_phrase(cell: str) -> bool:
    plain = strip_inline_emphasis(cell).rstrip()
    if not plain:
        return False
    return plain.count("(") > plain.count(")") or plain.endswith(("-", "/", ",", ";", "+", "&", "("))


def _is_continuation_row(prev_row: list[str], cells: list[str]) -> bool:
    if not cells[0]:
        return True
    if all(not c for c in cells[1:]):
        return True
    if any(_cell_ends_mid_phrase(c) for c in prev_row):
        return True
    lead = cells[0].lstrip("*(")
    return bool(lead and lead[0].islower())


def _normalize_row_cells(raw_cells: list[str], col_count: int) -> list[str]:
    if len(raw_cells) >= col_count:
        return raw_cells[:col_count]
    return raw_cells + [""] * (col_count - len(raw_cells))


def _merge_cell_group(group: list[list[str]], col_count: int) -> list[str]:
    merged = [""] * col_count
    for row in group:
        for col_idx, cell in enumerate(row):
            merged[col_idx] = _join_table_cell(merged[col_idx], cell)
    return merged


def _format_gfm_row(cells: list[str]) -> str:
    escaped = [cell.replace("|", "/") for cell in cells]
    return "| " + " | ".join(escaped) + " |"


def _convert_terminal_tables(lines: list[str]) -> list[str]:
    """Convert Unicode/ASCII terminal tables into GFM Markdown before prose unwrapping."""
    out: list[str] = []
    in_fence = False
    i = 0
    while i < len(lines):
        raw = lines[i]
        trimmed = raw.strip()
        if _CODE_FENCE_RE.match(trimmed):
            in_fence = not in_fence
            out.append(raw)
            i += 1
            continue
        if in_fence or not _is_terminal_table_sep(trimmed):
            out.append(raw)
            i += 1
            continue

        header_raw: list[str] = []
        while out and _is_table_pipe_row(out[-1]):
            header_raw.append(out.pop())
        if not header_raw:
            out.append(raw)
            i += 1
            continue
        header_raw.reverse()
        had_top_border = bool(out and _TABLE_BORDER_TOP_RE.match(out[-1].strip()))
        first_header = header_raw[0].strip()
        strip_left = had_top_border or first_header.startswith(("│", "┃", "|"))
        strip_right = had_top_border or first_header.endswith(("│", "┃", "|"))
        col_count = len(
            _split_terminal_table_cells(
                header_raw[0],
                strip_left=strip_left,
                strip_right=strip_right,
            )
        )
        if col_count < 2:
            out.extend(header_raw)
            out.append(raw)
            i += 1
            continue
        if had_top_border:
            out.pop()

        header_cells = _merge_cell_group(
            [
                _normalize_row_cells(
                    _split_terminal_table_cells(
                        r,
                        strip_left=strip_left,
                        strip_right=strip_right,
                    ),
                    col_count,
                )
                for r in header_raw
            ],
            col_count,
        )

        body_entries: list[tuple[str, list[str]]] = []
        has_internal_sep = False
        j = i + 1
        while j < len(lines):
            cand = lines[j].strip()
            if _TABLE_BORDER_BOTTOM_RE.match(cand):
                j += 1
                break
            if _is_terminal_table_sep(cand):
                has_internal_sep = True
                body_entries.append(("sep", []))
                j += 1
                continue
            if _is_table_pipe_row(lines[j]):
                body_entries.append(
                    (
                        "row",
                        _normalize_row_cells(
                            _split_terminal_table_cells(
                                lines[j],
                                strip_left=strip_left,
                                strip_right=strip_right,
                            ),
                            col_count,
                        ),
                    )
                )
                j += 1
                continue
            break

        logical_rows: list[list[str]] = []
        if has_internal_sep:
            group: list[list[str]] = []
            for kind, cells in body_entries:
                if kind == "sep":
                    if group:
                        logical_rows.append(_merge_cell_group(group, col_count))
                        group = []
                else:
                    group.append(cells)
            if group:
                logical_rows.append(_merge_cell_group(group, col_count))
        else:
            for _kind, cells in body_entries:
                if logical_rows and _is_continuation_row(logical_rows[-1], cells):
                    logical_rows[-1] = _merge_cell_group([logical_rows[-1], cells], col_count)
                else:
                    logical_rows.append(list(cells))

        out.append(_format_gfm_row(header_cells))
        out.append("| " + " | ".join("---" for _ in range(col_count)) + " |")
        for row_cells in logical_rows:
            out.append(_format_gfm_row(row_cells))
        i = j
    return out


def _is_non_tree_boundary(line: str) -> bool:
    trimmed = line.strip()
    if not trimmed:
        return True
    return bool(
        _CODE_FENCE_RE.match(trimmed)
        or _HEADING_RE.match(trimmed)
        or is_divider_line(trimmed)
        or _TABLE_ROW_RE.match(trimmed)
        or _is_terminal_table_sep(trimmed)
        or _is_table_pipe_row(line)
        or _BLOCKQUOTE_RE.match(trimmed)
        or _LIST_ITEM_START_RE.match(trimmed)
    )


def _rejoin_tree_block(raw_block: list[str]) -> list[str]:
    out: list[str] = []
    for line in raw_block:
        if not line.strip():
            continue
        if _TREE_LINE_RE.match(line):
            out.append(line.rstrip(" \t"))
        elif out and _TREE_LINE_RE.match(out[-1]):
            out[-1] = f"{out[-1].rstrip()} {line.strip()}"
        else:
            out.append(line.rstrip(" \t"))
    return out


def _has_tree_line_ahead(lines: list[str], start: int) -> bool:
    k = start
    while k < len(lines):
        if _TREE_LINE_RE.match(lines[k]):
            return True
        if _is_non_tree_boundary(lines[k]):
            return False
        k += 1
    return False


def _fence_directory_trees(lines: list[str]) -> list[str]:
    """Wrap unfenced directory trees in ```text fences and rejoin wrapped # comments."""
    out: list[str] = []
    last_block_was_tree_fence = False
    i = 0

    def _emit_tree_fence(body_lines: list[str], open_fence: str = "```text") -> None:
        nonlocal last_block_was_tree_fence
        if last_block_was_tree_fence:
            trailing_blanks = 0
            while trailing_blanks < len(out) and not out[-1 - trailing_blanks].strip():
                trailing_blanks += 1
            if (
                trailing_blanks < len(out)
                and _CODE_FENCE_RE.match(out[-1 - trailing_blanks].strip())
            ):
                del out[len(out) - trailing_blanks - 1 :]
                out.extend(body_lines)
                out.append("```")
                return
        out.append(open_fence)
        out.extend(body_lines)
        out.append("```")
        last_block_was_tree_fence = True

    while i < len(lines):
        raw = lines[i]
        trimmed = raw.strip()
        if _CODE_FENCE_RE.match(trimmed):
            open_fence = raw
            body: list[str] = []
            j = i + 1
            while j < len(lines) and not _CODE_FENCE_RE.match(lines[j].strip()):
                body.append(lines[j])
                j += 1
            tree_count = sum(1 for line in body if _TREE_LINE_RE.match(line))
            if tree_count >= 2:
                _emit_tree_fence(_rejoin_tree_block(body), open_fence)
            elif last_block_was_tree_fence and tree_count >= 1:
                _emit_tree_fence(_rejoin_tree_block(body), open_fence)
            else:
                out.append(open_fence)
                out.extend(body)
                if j < len(lines):
                    out.append(lines[j])
                last_block_was_tree_fence = False
            i = j + 1 if j < len(lines) else j
            continue

        if _TREE_LINE_RE.match(raw):
            root_line: str | None = None
            if out and _TREE_ROOT_RE.match(out[-1]):
                root_line = out.pop()
            tree_lines: list[str] = [root_line, raw] if root_line is not None else [raw]
            last_tree_line = raw
            j = i + 1
            while j < len(lines):
                cand = lines[j]
                if _TREE_LINE_RE.match(cand):
                    tree_lines.append(cand)
                    last_tree_line = cand
                    j += 1
                    continue
                if not cand.strip():
                    k = j + 1
                    while k < len(lines) and not lines[k].strip():
                        k += 1
                    if k < len(lines) and _TREE_LINE_RE.match(lines[k]):
                        j = k
                        continue
                    break
                if _is_non_tree_boundary(cand):
                    break
                if _has_tree_line_ahead(lines, j + 1):
                    tree_lines.append(cand)
                    j += 1
                    continue
                if "#" in last_tree_line and not last_tree_line.rstrip().endswith((".", "!", "?")):
                    tree_lines.append(cand)
                    last_tree_line = f"{last_tree_line.rstrip()} {cand.strip()}"
                    j += 1
                    continue
                break

            tree_count = sum(1 for line in tree_lines if _TREE_LINE_RE.match(line))
            if tree_count >= 2 or (root_line is not None and tree_count >= 1):
                _emit_tree_fence(_rejoin_tree_block(tree_lines))
            else:
                out.extend(tree_lines)
                last_block_was_tree_fence = False
            i = j
            continue

        out.append(raw)
        if trimmed:
            last_block_was_tree_fence = False
        i += 1
    return out


def _is_block_art_line(trimmed: str) -> bool:
    if re.search(r"[A-Za-z0-9]", trimmed):
        return False
    return len(_BLOCK_ART_CHAR_RE.findall(trimmed)) >= 4


def is_tip_line(trimmed: str) -> bool:
    return bool(_TIP_LINE_RE.match(trimmed))


def is_noise_line(trimmed: str) -> bool:
    return bool(
        is_divider_line(trimmed)
        or SHORTCUT_FOOTER_RE.match(trimmed)
        or STATUS_FOOTER_RE.match(trimmed)
        or ESC_DISMISS_RE.match(trimmed)
        or KEYBOARD_HINT_RE.match(trimmed)
        or AGY_DIALOG_FOOTER_RE.search(trimmed)
        or _CTRL_C_EXIT_RE.match(trimmed)
        or AUTO_MODE_LINE_RE.match(trimmed)
        or AUTO_APPROVE_WRAP_RE.match(trimmed)
        or _CLEAR_SEARCH_RE.match(trimmed)
        or _EFFORT_SCALE_RE.match(trimmed)
        or _BARE_TRIANGLE_RE.match(trimmed)
        or is_bare_prompt_line(trimmed)
        or _is_block_art_line(trimmed)
    )


def _is_tool_activity_line(plain_trimmed: str) -> bool:
    return bool(
        _TOOL_COUNTED_RE.match(plain_trimmed)
        or _TOOL_CALL_RE.match(plain_trimmed)
        or _TOOL_BULLET_HEADER_RE.match(plain_trimmed)
        or _TOOL_BULLET_RUN_RE.match(plain_trimmed)
        or _TOOL_BULLET_PATH_RE.match(plain_trimmed)
        or _TOOL_ELLIPSIS_RE.match(plain_trimmed)
        or _EXPAND_HINT_RE.search(plain_trimmed)
    )


def _normalize_activity(raw: str) -> str:
    text = re.sub(r"^[○◯●⏺•✓✗▸▹✶✻✽✢✳\u2800-\u28ff]+\s*", "", raw)
    text = re.sub(r"\(ctrl\+[or]\s+to\s+expand\)", "", text, flags=re.IGNORECASE)
    text = re.sub(r"\s*\([^)]*esc\s+to\s+interrupt[^)]*\)$", "", text, flags=re.IGNORECASE)
    text = re.sub(r"\s+Tip:\s.*$", "", text, flags=re.IGNORECASE)
    text = re.sub(r"\s+esc\s+to\s+cancel\b.*$", "", text, flags=re.IGNORECASE)
    text = re.sub(r"\s+esc\s+to\s+interrupt\b.*$", "", text, flags=re.IGNORECASE)
    text = re.sub(r"\s+\d+(?:\.\d+)?s$", "", text)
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
        or _is_terminal_table_sep(trimmed)
        or _is_table_pipe_row(line)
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


def _next_paren_depth(current: int, plain_trimmed: str) -> int:
    if _EXPAND_HINT_RE.search(plain_trimmed):
        return 0
    return max(0, current + plain_trimmed.count("(") - plain_trimmed.count(")"))


def is_promo_line(trimmed: str) -> bool:
    return bool(PROMO_LINE_RE.match(trimmed))


def strip_callout_boxes(lines: list[str]) -> list[str]:
    """Strip Unicode callout/promo boxes and Introducing... banners outside code fences."""
    out: list[str] = []
    in_fence = False
    i = 0
    while i < len(lines):
        raw = lines[i]
        trimmed = raw.strip()
        if _CODE_FENCE_RE.match(trimmed):
            in_fence = not in_fence
            out.append(raw)
            i += 1
            continue
        if in_fence:
            out.append(raw)
            i += 1
            continue

        if (
            trimmed
            and not _TREE_LINE_RE.match(trimmed)
            and (BOX_BORDER_LINE_RE.match(trimmed) or UNICODE_BOX_PIPE_RE.match(trimmed))
        ):
            run_end = i + 1
            while run_end < len(lines):
                cand = lines[run_end].strip()
                if (
                    cand
                    and not _TREE_LINE_RE.match(cand)
                    and (BOX_BORDER_LINE_RE.match(cand) or UNICODE_BOX_PIPE_RE.match(cand))
                ):
                    run_end += 1
                    continue
                break
            # Only skip blocks that actually use box-drawing borders/pipes or promo text.
            run = lines[i:run_end]
            has_unicode_box = any(
                any(ch in line for ch in "┌┐└┘╭╮╰╯│┃") for line in run
            )
            is_promo_or_dismiss = any(
                _ESC_DISMISS_INLINE_RE.search(line) or PROMO_LINE_RE.match(line.strip())
                for line in run
            )
            if _is_table_box_run(run) and not is_promo_or_dismiss:
                out.extend(run)
                i = run_end
                continue
            if has_unicode_box or is_promo_or_dismiss:
                i = run_end
                continue
            out.extend(run)
            i = run_end
            continue

        if PROMO_LINE_RE.match(trimmed):
            i += 1
            while i < len(lines):
                cont = lines[i].strip()
                if not cont or is_divider_line(cont) or _CODE_FENCE_RE.match(cont):
                    break
                i += 1
            continue

        out.append(raw)
        i += 1
    return out


def extract_cli_meta(
    plain_lines: list[str],
    provider: TerminalProvider,
    *,
    is_alternate_buffer: bool = False,
) -> ChatMeta:
    """Compile structured CLI metadata (mode, model, effort, notice) from the live screen."""
    mode: str | None = None
    model: str | None = None
    effort: str | None = None
    notice: str | None = None

    status_idx = -1
    for idx in range(len(plain_lines) - 1, -1, -1):
        trimmed = strip_inline_emphasis(plain_lines[idx]).strip()
        if not trimmed:
            continue
        match = _STATUS_META_RE.match(trimmed)
        if match:
            mode = match.group(1).lower()
            model = match.group(2).strip()
            effort = match.group(3).lower() if match.group(3) else None
            status_idx = idx
            break

    notice_idx = -1
    for idx in range(len(plain_lines) - 1, -1, -1):
        trimmed = strip_inline_emphasis(plain_lines[idx]).strip()
        if not trimmed:
            continue
        match = MODEL_SET_LINE_RE.match(trimmed)
        if match:
            raw_val = match.group(1).strip()
            kind_prefix = "Effort set to" if re.match(r"^(?:[└⎿│├>❯›]\s*)?Effort\b", trimmed, re.IGNORECASE) else "Model set to"
            notice = f"{kind_prefix} {raw_val}"
            notice_idx = idx
            if model is None or (kind_prefix == "Model set to" and notice_idx > status_idx):
                if kind_prefix == "Model set to":
                    paren = _MODEL_PAREN_EFFORT_RE.match(raw_val)
                    if paren:
                        model = paren.group(1).strip()
                        effort = paren.group(2).lower()
                    else:
                        model = raw_val
                elif effort is None:
                    effort = raw_val.lower()
            break

    return ChatMeta(
        provider=provider,
        is_alternate_buffer=is_alternate_buffer,
        model=model,
        effort=effort,
        mode=mode,
        notice=notice,
    )


def clean_ai_reply_lines(raw_lines: list[str]) -> tuple[str, str | None, str | None, bool]:
    """Return (markdown, thought_meta, activity_status, is_working)."""
    filtered_lines = strip_callout_boxes(raw_lines)
    thought_meta: str | None = None
    activity_status: str | None = None
    is_working = False
    paren_depth = 0
    in_tool_block = False
    skip_tip_cont = False
    skip_effort_cont = False
    in_fence = False
    kept: list[str] = []

    for raw_line in filtered_lines:
        plain_trimmed = strip_inline_emphasis(raw_line).strip()
        if _CODE_FENCE_RE.match(plain_trimmed):
            paren_depth = 0
            in_tool_block = False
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
            in_tool_block = False
            skip_tip_cont = False
            kept.append("")
            continue

        if ESC_CANCEL_RE.search(plain_trimmed):
            is_working = True
            paren_depth = 0
            in_tool_block = False
            skip_tip_cont = False
            skip_effort_cont = True
            continue
        if skip_effort_cont:
            skip_effort_cont = False
            if _SINGLE_EFFORT_WORD_RE.match(plain_trimmed):
                continue

        if is_tip_line(plain_trimmed):
            paren_depth = 0
            in_tool_block = False
            skip_tip_cont = not plain_trimmed.rstrip().endswith((".", "!", "?"))
            continue

        spinner = _SPINNER_RE.match(plain_trimmed)
        if spinner:
            is_working = True
            in_tool_block = True
            skip_tip_cont = False
            label = _normalize_activity(spinner.group(1))
            if label:
                activity_status = label
            paren_depth = _next_paren_depth(0, plain_trimmed)
            continue

        thought = _THOUGHT_LINE_RE.match(plain_trimmed)
        if thought:
            in_tool_block = False
            skip_tip_cont = False
            raw_thought = thought.group(1).strip()
            thought_meta = re.sub(r"\s*\([^)]*\)?.*$", "", raw_thought).strip() or raw_thought
            paren_depth = max(0, plain_trimmed.count("(") - plain_trimmed.count(")"))
            continue

        if _THINKING_LINE_RE.match(plain_trimmed):
            is_working = True
            in_tool_block = False
            skip_tip_cont = False
            activity_status = "Thinking..."
            paren_depth = _next_paren_depth(0, plain_trimmed)
            continue

        if (
            is_noise_line(plain_trimmed)
            or PROMO_LINE_RE.match(plain_trimmed)
            or MODEL_SET_LINE_RE.match(plain_trimmed)
            or ECHOED_SLASH_SYSTEM_PROMPT_RE.match(plain_trimmed)
        ):
            paren_depth = 0
            in_tool_block = False
            skip_tip_cont = False
            continue

        if paren_depth > 0:
            paren_depth = _next_paren_depth(paren_depth, plain_trimmed)
            continue

        if (
            in_tool_block
            and not _TREE_LINE_RE.match(plain_trimmed)
            and (
                _TREE_DETAIL_LINE_RE.match(plain_trimmed)
                or _COLLAPSED_LINES_RE.match(plain_trimmed)
            )
        ):
            paren_depth = _next_paren_depth(0, plain_trimmed)
            continue

        if _is_tool_activity_line(plain_trimmed):
            in_tool_block = True
            skip_tip_cont = False
            label = _normalize_activity(plain_trimmed)
            if label:
                activity_status = label
                if _ACTIVE_VERB_RE.match(label):
                    is_working = True
            paren_depth = _next_paren_depth(0, plain_trimmed)
            continue

        if skip_tip_cont:
            skip_tip_cont = False
            continue

        in_tool_block = False
        cleaned = raw_line.rstrip(" \t")
        cleaned = _SLASH_REPLY_PREFIX_RE.sub(r"\1", cleaned)
        cleaned = _UNICODE_BULLET_RE.sub(r"\1- ", cleaned)
        cleaned = _SOLID_BULLET_RE.sub(r"\1", cleaned)
        cleaned = _QUESTION_BULLET_RE.sub(r"\1- \2", cleaned)
        kept.append(cleaned)

    dedented = _dedent(kept)
    collapsed = collapse_blank_lines(dedented)
    tables_converted = _convert_terminal_tables(collapsed)
    fenced_trees = _fence_directory_trees(tables_converted)
    unwrapped = _unwrap_prose(fenced_trees)
    return "\n".join(collapse_blank_lines(unwrapped)), thought_meta, activity_status, is_working
