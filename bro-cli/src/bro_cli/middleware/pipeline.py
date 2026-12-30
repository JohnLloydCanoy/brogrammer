from __future__ import annotations

import re
import threading
import uuid
from typing import Any

from bro_cli.api.schemas import TerminalProvider
from bro_cli.middleware.adapters.agy import (
    is_clear_conversation_prompt,
    is_cli_launch_prompt,
    is_silent_system_prompt,
    parse_agy_state,
)
from bro_cli.middleware.adapters.ai_processing import extract_cli_meta
from bro_cli.middleware.adapters.common import TrackedTurn
from bro_cli.middleware.adapters.generic_cli import parse_generic_cli_state
from bro_cli.middleware.adapters.shell import parse_shell_state, resolve_shell_next_start_line
from bro_cli.middleware.screen import VirtualTerminalScreen
from bro_cli.middleware.types import (
    ChatMeta,
    ChatRawFallbackBlock,
    TerminalChatStatePayload,
    build_chat_patch_frame,
)

_EXIT_COMMANDS = frozenset({"/exit", "exit", "/quit", "quit"})
_CLEAR_SCROLLBACK_RE = re.compile(r"\x1b\[3J")


class TabChatMiddleware:
    """Per-tab host middleware turning live PTY output into typed Chat state frames."""

    def __init__(
        self,
        tab_id: str,
        cols: int = 80,
        rows: int = 24,
        provider: TerminalProvider = "shell",
    ) -> None:
        self._lock = threading.RLock()
        self.tab_id = tab_id
        self.provider: TerminalProvider = provider
        self.screen = VirtualTerminalScreen(cols=cols, rows=rows)
        self._turns: list[TrackedTurn] = []
        self._turn_seq = 0
        self._shell_resume_line = 0
        self._last_state: TerminalChatStatePayload | None = None
        self._last_non_empty_line: str = ""

    def clear_conversation(self) -> None:
        """Reset screen and turns while preserving provider, monotonic _turn_seq, and _last_state."""
        with self._lock:
            self.screen.reset()
            self._turns.clear()
            self._shell_resume_line = 0
            self._last_non_empty_line = ""

    def feed_output(self, chunk: str) -> bool:
        with self._lock:
            cleared_scrollback = bool(
                chunk and self.provider != "shell" and _CLEAR_SCROLLBACK_RE.search(chunk)
            )
            if cleared_scrollback:
                self._turns.clear()
                self._shell_resume_line = 0
                self._last_non_empty_line = ""
            self.screen.feed(chunk)
            return cleared_scrollback

    def resize(self, cols: int, rows: int) -> None:
        with self._lock:
            self.screen.resize(cols, rows)

    def set_provider(self, provider: TerminalProvider) -> None:
        with self._lock:
            if provider == self.provider:
                return
            if self.provider != "shell" and provider == "shell":
                last_is_exit = bool(
                    self._turns and self._turns[-1].prompt.strip().lower() in _EXIT_COMMANDS
                )
                freeze_until = len(self._turns) - 1 if last_is_exit else len(self._turns)
                for turn in self._turns[:freeze_until]:
                    turn.frozen = True
                if last_is_exit:
                    self._shell_resume_line = self._turns[-1].start_line
                else:
                    base_line, plain_lines, _total = self.screen.snapshot_lines()
                    self._shell_resume_line = resolve_shell_next_start_line(base_line, plain_lines)
            self.provider = provider

    def reset(self, cols: int | None = None, rows: int | None = None) -> None:
        with self._lock:
            self.screen.reset(cols=cols, rows=rows)
            self._turns.clear()
            self._turn_seq = 0
            self._shell_resume_line = 0
            self._last_state = None
            self._last_non_empty_line = ""

    @property
    def last_state(self) -> TerminalChatStatePayload | None:
        with self._lock:
            return self._last_state

    @property
    def last_non_empty_line(self) -> str:
        with self._lock:
            return self._last_non_empty_line

    def record_chat_submit(self, text: str, *, sensitive: bool = False) -> TrackedTurn | None:
        with self._lock:
            if sensitive:
                return None
            clean = text.strip()
            if not clean:
                return None
            # Meta-only CLI commands (`/model`, `/effort`) update ChatMeta, not chat history.
            if self.provider != "shell" and is_silent_system_prompt(clean):
                return None
            if is_clear_conversation_prompt(clean, self.provider):
                self.clear_conversation()
                return None
            base_line, plain_lines, _total = self.screen.snapshot_lines()
            start_line = resolve_shell_next_start_line(base_line, plain_lines)
            self._turn_seq += 1
            turn = TrackedTurn(
                id=f"turn-{self._turn_seq}-{uuid.uuid4().hex[:6]}",
                prompt=clean,
                start_line=start_line,
                origin="chat",
                provider=self.provider,
                is_startup=is_cli_launch_prompt(clean, self.provider),
            )
            self._turns.append(turn)
            return turn

    def build_state(self) -> TerminalChatStatePayload:
        with self._lock:
            base_line, plain_lines, styled_lines, total_lines = self.screen.snapshot_styled_lines()
            self._last_non_empty_line = next(
                (line for line in reversed(plain_lines) if line.strip()), ""
            )
            try:
                if self.provider == "shell":
                    leading, entries, interaction = parse_shell_state(
                        base_line,
                        plain_lines,
                        total_lines,
                        self._turns,
                        shell_resume_line=self._shell_resume_line,
                    )
                elif self.provider == "agy":
                    leading, entries, interaction = parse_agy_state(
                        plain_lines, styled_lines, self._turns
                    )
                else:
                    leading, entries, interaction = parse_generic_cli_state(
                        plain_lines, styled_lines, self._turns, provider=self.provider
                    )
            except Exception as exc:
                fallback_text = "\n".join(plain_lines[-40:]).strip()
                leading = None
                entries = []
                interaction = ChatRawFallbackBlock(text=fallback_text, reason=f"adapter_error: {exc}")

            if self.provider == "shell":
                meta = ChatMeta(
                    provider="shell",
                    is_alternate_buffer=self.screen.is_alternate_buffer,
                )
            else:
                meta = extract_cli_meta(
                    plain_lines,
                    self.provider,
                    is_alternate_buffer=self.screen.is_alternate_buffer,
                )

            return TerminalChatStatePayload(
                tab_id=self.tab_id,
                meta=meta,
                leading_block=leading,
                turns=entries,
                active_interaction=interaction,
            )

    def build_state_frame(self) -> dict[str, Any]:
        with self._lock:
            return self.build_state().to_frame()

    def sync_state_frame(self) -> dict[str, Any]:
        with self._lock:
            state = self.build_state()
            self._last_state = state
            return state.to_frame()

    def build_state_if_changed(self) -> dict[str, Any] | None:
        with self._lock:
            state = self.build_state()
            if self._last_state is None:
                self._last_state = state
                return state.to_frame()
            frame = build_chat_patch_frame(self._last_state, state)
            if frame is None:
                return None
            self._last_state = state
            return frame
