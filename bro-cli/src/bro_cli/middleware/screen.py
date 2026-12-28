from __future__ import annotations

import logging
import re
import threading

import pyte

logger = logging.getLogger(__name__)

_ALT_ENTER_RE = re.compile(r"\x1b\[\?(?:1049|1047|47)h")
_ALT_EXIT_RE = re.compile(r"\x1b\[\?(?:1049|1047|47)l")
_SYNC_UPDATE_RE = re.compile(r"\x1b\[\?2026[hl]")
_ALNUM_RE = re.compile(r"[A-Za-z0-9]")
_OUTER_WS_RE = re.compile(r"^(\s*)([\s\S]*?)(\s*)$")

DEFAULT_MAX_HISTORY = 400


class _SafeHistoryScreen(pyte.HistoryScreen):
    """HistoryScreen subclass that ignores unsupported DEC/OSC sequences silently."""

    def set_mode(self, *modes: int, **kwargs: object) -> None:
        try:
            super().set_mode(*modes, **kwargs)
        except Exception as exc:
            logger.debug("Ignored unsupported pyte set_mode %s: %s", modes, exc)

    def reset_mode(self, *modes: int, **kwargs: object) -> None:
        try:
            super().reset_mode(*modes, **kwargs)
        except Exception as exc:
            logger.debug("Ignored unsupported pyte reset_mode %s: %s", modes, exc)

    def select_graphic_rendition(self, *attrs: int, **kwargs: object) -> None:
        try:
            super().select_graphic_rendition(*attrs, **kwargs)
        except Exception as exc:
            logger.debug("Ignored unsupported pyte SGR %s: %s", attrs, exc)


def _format_styled_run(style: int, text: str) -> str:
    if not text or style == 0:
        return text
    match = _OUTER_WS_RE.match(text)
    if match is None:
        return text
    lead, core, trail = match.groups()
    if not _ALNUM_RE.search(core) or "*" in core:
        return text
    if style & 1:
        return f"{lead}**{core}**{trail}"
    if style == 2:
        return f"{lead}*{core}*{trail}"
    return text


def _row_to_plain_and_styled(row: dict[int, pyte.screens.Char], cols: int) -> tuple[str, str]:
    if not row:
        return "", ""
    max_col = min(cols, max(row.keys()) + 1)
    plain_chars: list[str] = []
    styled_parts: list[str] = []
    run_style = 0
    run_chars: list[str] = []

    for col in range(max_col):
        cell = row.get(col)
        if cell is None:
            ch = " "
            st = 0
        else:
            ch = cell.data if cell.data else " "
            is_dim = bool(getattr(cell, "dim", False))
            if is_dim:
                st = 0
            else:
                st = (1 if getattr(cell, "bold", False) else 0) | (
                    2 if getattr(cell, "italics", False) else 0
                )
        plain_chars.append(ch)
        if st != run_style:
            if run_chars:
                styled_parts.append(_format_styled_run(run_style, "".join(run_chars)))
            run_style = st
            run_chars = [ch]
        else:
            run_chars.append(ch)

    if run_chars:
        styled_parts.append(_format_styled_run(run_style, "".join(run_chars)))

    return "".join(plain_chars).rstrip(" \t"), "".join(styled_parts).rstrip(" \t")


class VirtualTerminalScreen:
    """Host-side VT100/xterm screen state tracking scrollback, bold/italic, and alt buffer."""

    def __init__(
        self,
        cols: int = 80,
        rows: int = 24,
        history: int = DEFAULT_MAX_HISTORY,
    ) -> None:
        self._lock = threading.RLock()
        self.cols = max(10, min(500, cols))
        self.rows = max(2, min(200, rows))
        self.history_limit = history
        self._is_alternate_buffer = False
        self._screen = _SafeHistoryScreen(self.cols, self.rows, history=self.history_limit)
        self._stream = pyte.Stream(self._screen)
        # Map id(row_dict) -> (row_dict, plain, styled) so evicted rows are pruned each pass.
        self._history_row_cache: dict[int, tuple[object, str, str]] = {}

    @property
    def is_alternate_buffer(self) -> bool:
        with self._lock:
            return self._is_alternate_buffer

    def feed(self, chunk: str) -> None:
        if not chunk:
            return
        with self._lock:
            # Track DEC alternate screen buffer transitions in stream order.
            enter_pos = -1
            for match in _ALT_ENTER_RE.finditer(chunk):
                enter_pos = match.start()
            exit_pos = -1
            for match in _ALT_EXIT_RE.finditer(chunk):
                exit_pos = match.start()
            if enter_pos > exit_pos:
                self._is_alternate_buffer = True
            elif exit_pos > enter_pos:
                self._is_alternate_buffer = False

            cleaned = _SYNC_UPDATE_RE.sub("", chunk)
            try:
                self._stream.feed(cleaned)
            except Exception as exc:
                logger.debug("pyte stream feed skipped malformed sequence: %s", exc)

    def resize(self, cols: int, rows: int) -> None:
        with self._lock:
            next_cols = max(10, min(500, cols))
            next_rows = max(2, min(200, rows))
            if next_cols == self.cols and next_rows == self.rows:
                return
            self.cols = next_cols
            self.rows = next_rows
            self._history_row_cache.clear()
            self._screen.resize(lines=next_rows, columns=next_cols)

    def reset(self, cols: int | None = None, rows: int | None = None) -> None:
        with self._lock:
            if cols is not None:
                self.cols = max(10, min(500, cols))
            if rows is not None:
                self.rows = max(2, min(200, rows))
            self._is_alternate_buffer = False
            self._history_row_cache.clear()
            self._screen = _SafeHistoryScreen(self.cols, self.rows, history=self.history_limit)
            self._stream = pyte.Stream(self._screen)

    def _collect_rows(self) -> tuple[int, list[str], list[str], int]:
        with self._lock:
            all_plain: list[str] = []
            all_styled: list[str] = []

            if not self._is_alternate_buffer:
                next_cache: dict[int, tuple[object, str, str]] = {}
                for hist_row in self._screen.history.top:
                    row_id = id(hist_row)
                    cached = self._history_row_cache.get(row_id)
                    if cached is not None and cached[0] is hist_row:
                        plain, styled = cached[1], cached[2]
                        next_cache[row_id] = cached
                    else:
                        plain, styled = _row_to_plain_and_styled(hist_row, self.cols)
                        next_cache[row_id] = (hist_row, plain, styled)
                    all_plain.append(plain)
                    all_styled.append(styled)
                self._history_row_cache = next_cache

            for row_idx in range(self._screen.lines):
                row_map: dict[int, pyte.screens.Char] = self._screen.buffer.get(row_idx, {})
                plain, styled = _row_to_plain_and_styled(row_map, self.cols)
                all_plain.append(plain)
                all_styled.append(styled)

            while all_plain and all_plain[-1] == "":
                all_plain.pop()
                all_styled.pop()

            total_lines = len(all_plain)
            base_line = max(0, total_lines - self.history_limit)
            if base_line > 0:
                all_plain = all_plain[base_line:]
                all_styled = all_styled[base_line:]
            return base_line, all_plain, all_styled, total_lines

    def snapshot_lines(self) -> tuple[int, list[str], int]:
        base_line, plain, _styled, total_lines = self._collect_rows()
        return base_line, plain, total_lines

    def snapshot_styled_lines(self) -> tuple[int, list[str], list[str], int]:
        return self._collect_rows()
