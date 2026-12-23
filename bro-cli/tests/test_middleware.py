from __future__ import annotations

import json
from pathlib import Path

from jsonschema import Draft202012Validator

from bro_cli.middleware import TabChatMiddleware
from bro_cli.middleware.screen import VirtualTerminalScreen

SERVER_SCHEMA_PATH = Path(__file__).resolve().parents[2] / "shared" / "schemas" / "ws-server.schema.json"


def _validate_state_frame(frame: dict) -> None:
    schema = json.loads(SERVER_SCHEMA_PATH.read_text(encoding="utf-8"))
    stamped = {**frame, "seq": 1}
    Draft202012Validator(schema).validate(stamped)


def test_virtual_screen_tracks_bold_italic_and_alternate_buffer() -> None:
    screen = VirtualTerminalScreen(cols=80, rows=24)
    screen.feed("Hello \x1b[1mWorld\x1b[0m and \x1b[3mfast\x1b[0m!\r\n")
    _base, plain, styled, _total = screen.snapshot_styled_lines()
    assert plain == ["Hello World and fast!"]
    assert styled == ["Hello **World** and *fast*!"]
    assert screen.is_alternate_buffer is False

    screen.feed("\x1b[?1049hvim screen")
    assert screen.is_alternate_buffer is True
    screen.feed("\x1b[?1049l")
    assert screen.is_alternate_buffer is False


def test_shell_adapter_handles_output_terminal_typed_clear_password_and_yes_no() -> None:
    mw = TabChatMiddleware("tab-1", cols=80, rows=24, provider="shell")
    mw.feed_output("> ")
    mw.record_chat_submit("git status")
    mw.feed_output("git status\r\nOn branch main\r\n> \r\n> ")
    state = mw.build_state()
    frame = mw.build_state_frame()
    _validate_state_frame(frame)
    assert len(state.turns) == 1
    assert state.turns[0].prompt == "git status"
    assert state.turns[0].block is not None
    assert state.turns[0].block.kind == "output"
    assert state.turns[0].block.text == "On branch main"

    # Terminal-typed command also appears.
    mw.feed_output("ls\r\nREADME.md\r\n> ")
    state2 = mw.build_state()
    assert any(t.prompt == "ls" for t in state2.turns)

    # Clear preserves prior chat history.
    mw.feed_output("\x1b[2J\x1b[H> ")
    state3 = mw.build_state()
    assert state3.turns[0].block is not None
    assert state3.turns[0].block.text == "On branch main"

    # Sensitive password submission is never cached in history.
    mw.feed_output("sudo password: ")
    state4 = mw.build_state()
    _validate_state_frame(mw.build_state_frame())
    assert state4.active_interaction is not None
    assert state4.active_interaction.kind == "write_in"
    assert state4.active_interaction.masked is True
    before_count = len(state4.turns)
    mw.record_chat_submit("super-secret", sensitive=True)
    assert len(mw.build_state().turns) == before_count
    assert "super-secret" not in json.dumps(mw.build_state_frame())

    # Yes/no prompt becomes a choice interaction.
    mw.feed_output("\x1b[2J\x1b[HDelete branch? [y/N]")
    state5 = mw.build_state()
    assert state5.active_interaction is not None
    assert state5.active_interaction.kind == "choice"
    assert [opt.label for opt in state5.active_interaction.options] == ["Yes", "No"]


def test_agy_adapter_handles_startup_loading_reply_and_switch_model() -> None:
    mw = TabChatMiddleware("tab-2", cols=80, rows=30, provider="shell")
    mw.feed_output("> ")
    mw.record_chat_submit("git status")
    mw.feed_output("git status\r\nOn branch main\r\n> ")
    mw.build_state()  # cache shell output

    mw.record_chat_submit("agy")
    mw.set_provider("agy")
    mw.feed_output(
        "\x1b[2J\x1b[H"
        "  Antigravity CLI 1.6.3\r\n"
        "  Orchestrator (Neon)\r\n"
        "  ~/repo\r\n"
        "| esc to dismiss\r\n"
        "____________________________________\r\n"
        "> Auto mode: edits & safe commands\r\n"
        "____________________________________\r\n"
        "? for shortcuts\r\n"
    )
    mw.record_chat_submit("is the Project broken")
    mw.feed_output(
        "\x1b[2J\x1b[H"
        "  Antigravity CLI 1.6.3\r\n"
        "  Orchestrator (Neon)\r\n"
        "> is the Project broken\r\n"
        "Explored 4 files (index.html, settings.js,\r\n"
        "s...)\r\n"
        "○ Running (Get-ChildItem...) (ctrl+o to expand)\r\n"
        "⡇ Running command... 2s\r\n"
        "Tip: Press ctrl+g to open an external editor\r\n"
        "esc to cancel   auto · Gemini Helium · medium\r\n"
    )
    loading_state = mw.build_state()
    _validate_state_frame(mw.build_state_frame())
    assert loading_state.turns[0].block is not None
    assert loading_state.turns[0].block.text == "On branch main"
    assert loading_state.turns[1].block is not None
    assert loading_state.turns[1].block.kind == "startup"
    assert loading_state.turns[2].block is not None
    assert loading_state.turns[2].block.kind == "loading"
    assert loading_state.turns[2].block.activity == "Running command..."

    # Once final reply arrives, loading disappears and only clean markdown remains.
    mw.feed_output(
        "\x1b[2J\x1b[H"
        "  Antigravity CLI 1.6.3\r\n"
        "> is the Project broken\r\n"
        "Explored 4 files (index.html)\r\n"
        "▸ Thought for 4s, 210 tokens\r\n"
        "No, everything builds with \x1b[1mzero errors\x1b[0m.\r\n"
        "____________________________________\r\n"
        "? for shortcuts\r\n"
    )
    done_state = mw.build_state()
    _validate_state_frame(mw.build_state_frame())
    reply_block = done_state.turns[2].block
    assert reply_block is not None
    assert reply_block.kind == "output"
    assert reply_block.format == "markdown"
    assert reply_block.text == "No, everything builds with **zero errors**."
    assert reply_block.thought_meta == "Thought for 4s, 210 tokens"

    # Switch Model dialog becomes recurring_choice with Planner/Executor controls.
    mw.feed_output(
        "\x1b[2J\x1b[H"
        "Switch Model\r\n"
        "  Search:\r\n"
        "  Gemini Neon\r\n"
        "> Orchestrator       (current)\r\n"
        "  Claude Opus 5.5\r\n"
        "▸ Planner    ◂ [Gemini Neon] ▸       high\r\n"
        "  Executor     Gemini Helium         high\r\n"
        "Keyboard: ↑/↓ Navigate  ←/→ Planner  tab Next Field\r\n"
        "  enter Select  esc Go Back\r\n"
    )
    dialog_state = mw.build_state()
    _validate_state_frame(mw.build_state_frame())
    assert dialog_state.active_interaction is not None
    assert dialog_state.active_interaction.kind == "recurring_choice"
    assert dialog_state.active_interaction.title == "Switch Model"
    assert len(dialog_state.active_interaction.controls) == 4
    assert dialog_state.active_interaction.controls[0].focused is True


def test_generic_cli_multi_choice_and_change_detection_and_reset() -> None:
    mw = TabChatMiddleware("tab-3", cols=80, rows=24, provider="claude")
    mw.feed_output(
        "Select tools\r\n"
        "❯ [x] Read\r\n"
        "  [ ] Write\r\n"
        "  [ ] Edit\r\n"
        "Space to toggle · Enter to confirm\r\n"
    )
    first = mw.build_state_if_changed()
    assert first is not None
    _validate_state_frame(first)
    assert first["active_interaction"]["kind"] == "multi_choice"
    assert first["active_interaction"]["options"][0]["checked"] is True
    assert first["active_interaction"]["options"][1]["toggle_sequences"] == ["\x1b[B", " "]
    assert mw.build_state_if_changed() is None

    mw.reset()
    assert mw.build_state().turns == []
    assert mw.build_state().active_interaction is None


def test_agy_wrapped_grill_me_question_dialog_and_bullets() -> None:
    mw = TabChatMiddleware("tab-4", cols=48, rows=40, provider="agy")
    mw.record_chat_submit("/grill-me on the lacking requirements on the project")
    mw.feed_output(
        "> /grill-me on the lacking requirements on the\r\n"
        "  project\r\n"
        "▸ Thought for 3s, 426 tokens\r\n"
        "I checked the repo and found a mismatch.\r\n"
        "\r\n"
        "? What runtime/language stack should the\r\n"
        "  project use?\r\n"
        "? How should we handle the missing style.css\r\n"
        "  and settings.js files?\r\n"
        "? What E2E testing and verification tooling\r\n"
        "  does the repo need?\r\n"
        "? What role should sample.txt play?\r\n"
        "\r\n"
        "Question\r\n"
        "Question 1/4: What runtime/language stack\r\n"
        "should the project use?\r\n"
        "│ 1. (Recommended) Stay zero-build vanilla\r\n"
        "  HTML/CSS/JS\r\n"
        "  2. Add a lightweight bundler/dev server (e.g.\r\n"
        "  Vite)\r\n"
        "  3. Migrate to a framework (React, Vue, etc.)\r\n"
        "  4. Write-in...\r\n"
        "Enter to select · Esc to cancel\r\n"
    )
    state = mw.build_state()
    _validate_state_frame(mw.build_state_frame())

    assert len(state.turns) == 1
    reply = state.turns[0].block
    assert reply is not None
    assert reply.kind == "output"
    assert reply.thought_meta == "Thought for 3s, 426 tokens"
    assert not reply.text.startswith("project")
    assert "Question 1/4" not in reply.text
    assert "Vite)" not in reply.text
    assert "- What runtime/language stack should the project use?" in reply.text
    assert "- How should we handle the missing style.css and settings.js files?" in reply.text
    assert "- What E2E testing and verification tooling does the repo need?" in reply.text
    assert "- What role should sample.txt play?" in reply.text

    interaction = state.active_interaction
    assert interaction is not None
    assert interaction.kind == "recurring_choice"
    assert interaction.step_label == "Question 1/4"
    assert interaction.title == "What runtime/language stack should the project use?"
    assert [opt.label for opt in interaction.options] == [
        "1. (Recommended) Stay zero-build vanilla HTML/CSS/JS",
        "2. Add a lightweight bundler/dev server (e.g. Vite)",
        "3. Migrate to a framework (React, Vue, etc.)",
        "4. Write-in...",
    ]
    assert interaction.options[0].highlighted is True
    assert interaction.options[1].sequences == ["\x1b[B", "\r"]

