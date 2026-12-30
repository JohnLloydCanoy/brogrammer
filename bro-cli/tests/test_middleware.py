from __future__ import annotations

import json
import threading
from pathlib import Path
from typing import Literal

from jsonschema import Draft202012Validator

from bro_cli.middleware import TabChatMiddleware
from bro_cli.middleware.adapters.agy import is_clear_conversation_prompt
from bro_cli.middleware.adapters.ai_processing import clean_ai_reply_lines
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
    assert state.turns[0].input == "git status"
    assert state.turns[0].output is not None
    assert state.turns[0].output.kind == "output"
    assert state.turns[0].output.text == "On branch main"

    # Terminal-typed command also appears.
    mw.feed_output("ls\r\nREADME.md\r\n> ")
    state2 = mw.build_state()
    assert any(t.input == "ls" for t in state2.turns)

    # Clear preserves prior chat history.
    mw.feed_output("\x1b[2J\x1b[H> ")
    state3 = mw.build_state()
    assert state3.turns[0].output is not None
    assert state3.turns[0].output.text == "On branch main"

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
    assert loading_state.turns[0].output is not None
    assert loading_state.turns[0].output.text == "On branch main"
    assert loading_state.turns[1].output is not None
    assert loading_state.turns[1].output.kind == "startup"
    assert loading_state.turns[2].output is not None
    assert loading_state.turns[2].output.kind == "loading"
    assert loading_state.turns[2].output.activity == "Running command..."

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
    reply_block = done_state.turns[2].output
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
    # Option taps only highlight (no "\r"); Apply sends confirm_sequence.
    for opt in dialog_state.active_interaction.options:
        assert "\r" not in opt.sequences
    assert dialog_state.active_interaction.options[0].sequences == ["\x1b[A"]
    assert dialog_state.active_interaction.options[1].sequences == []
    assert dialog_state.active_interaction.options[2].sequences == ["\x1b[B"]


def test_agy_switch_model_effort_slider_parses_as_control_not_options() -> None:
    mw = TabChatMiddleware("tab-effort", cols=60, rows=30, provider="agy")
    mw.feed_output(
        "\x1b[2J\x1b[H"
        "Switch Model\r\n"
        "  Gemini Neon\r\n"
        "  Gemini Carbon\r\n"
        "> Gemini Helium (current)\r\n"
        "  Gemini Hydrogen\r\n"
        "  Orchestrator\r\n"
        "  Claude Opus 5.5\r\n"
        "  Claude Sonnet 5.5\r\n"
        "Effort ◂\r\n"
        "●─────○─────○─────○\r\n"
        "▸\r\n"
        "low   medium   high   xhigh\r\n"
        "enter Select  esc Cancel\r\n"
    )
    state = mw.build_state()
    _validate_state_frame(mw.build_state_frame())
    inter = state.active_interaction
    assert inter is not None and inter.kind == "recurring_choice"
    assert len(inter.options) == 7
    assert all("effort" not in o.label.lower() and "●" not in o.label for o in inter.options)
    assert all("\r" not in o.sequences for o in inter.options)
    assert len(inter.controls) == 1
    assert inter.controls[0].id == "effort"
    assert inter.controls[0].value == "low"
    assert inter.controls[0].prev_sequences == ["\x1b[D"]
    assert inter.controls[0].next_sequences == ["\x1b[C"]

    # Medium dot selected.
    mw.feed_output(
        "\x1b[2J\x1b[H"
        "Switch Model\r\n"
        "  Gemini Neon\r\n"
        "> Gemini Helium (current)\r\n"
        "Effort ◂ ○─────●─────○─────○ ▸\r\n"
        "low   medium   high   xhigh\r\n"
        "enter Select  esc Cancel\r\n"
    )
    med = mw.build_state().active_interaction
    assert med is not None and med.kind == "recurring_choice"
    assert med.controls[0].id == "effort"
    assert med.controls[0].value == "medium"

    # XHigh dot selected.
    mw.feed_output(
        "\x1b[2J\x1b[H"
        "Switch Model\r\n"
        "  Gemini Neon\r\n"
        "> Gemini Helium (current)\r\n"
        "Effort ◂ ○─────○─────○─────● ▸\r\n"
        "low   medium   high   xhigh\r\n"
        "enter Select  esc Cancel\r\n"
    )
    xh = mw.build_state().active_interaction
    assert xh is not None and xh.kind == "recurring_choice"
    assert xh.controls[0].id == "effort"
    assert xh.controls[0].value == "xhigh"

    # Filled-prefix slider with active thumb marker (◉) matching real agy TUI output.
    for track, expected in (
        ("◉─────○─────○", "low"),
        ("●━━━━━◉─────○", "medium"),
        ("●━━━━━●━━━━━◉", "high"),
        ("●━━━━━●━━━━━●━━━━━◉", "xhigh"),
    ):
        labels_row = (
            "low   medium   high   xhigh"
            if expected == "xhigh"
            else "low   medium   high"
        )
        mw.feed_output(
            "\x1b[2J\x1b[H"
            "Switch Model\r\n"
            "  Gemini Neon\r\n"
            "> Claude Opus 5.5 (current)\r\n"
            f"Effort ◂ {track} ▸\r\n"
            f"{labels_row}\r\n"
            "Keyboard: ↑/↓ Navigate  ←/→ Effort  enter Select  esc Go Back\r\n"
        )
        parsed = mw.build_state().active_interaction
        assert parsed is not None and parsed.kind == "recurring_choice"
        assert parsed.controls[0].id == "effort"
        assert parsed.controls[0].value == expected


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
    reply = state.turns[0].output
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


def test_agy_processing_leak_regression_matches_screenshots() -> None:
    mw = TabChatMiddleware("tab-5", cols=48, rows=40, provider="shell")
    mw.feed_output("> ")
    mw.record_chat_submit("agy")
    mw.set_provider("agy")
    mw.record_chat_submit("/grill-me on this project")
    mw.feed_output(
        "\x1b[2J\x1b[H"
        "> agy\r\n"
        "  Antigravity CLI 1.6.3\r\n"
        "  Gemini Helium (Medium)\r\n"
        "  ~/Desktop/Projects/brogrammer-e2e-sandbox\r\n"
        "> /grill-me on this project\r\n"
        "• Explored 6 files (README.md, plan.md, index...)\r\n"
        "• Ran (Get-ChildItem -Force; git status --shor...)\r\n"
        "• Running (Get-ChildItem...) (ctrl+o to expand)\r\n"
        "⡇ Running command... 1s\r\n"
        "└ Tip: Press esc to interrupt generation.\r\n"
        "____________________________________\r\n"
        "esc to cancel   auto · Gemini Helium · medium\r\n"
    )
    mid_state = mw.build_state()
    _validate_state_frame(mw.build_state_frame())

    startup_block = mid_state.turns[0].output
    assert startup_block is not None
    assert startup_block.kind == "startup"
    assert "> agy" not in startup_block.text
    assert "Antigravity CLI 1.6.3" in startup_block.text

    processing_block = mid_state.turns[1].output
    assert processing_block is not None
    assert processing_block.kind == "loading"
    assert processing_block.activity == "Running command..."

    # Wrapped thought + bold counted tool summary alone must stay in loading.
    mw.feed_output(
        "\x1b[2J\x1b[H"
        "  Antigravity CLI 1.6.3\r\n"
        "> /grill-me on this project\r\n"
        "○ Thought for 23.6s (Repository\r\n"
        "configuration...) \x1b[1mRan\x1b[0m 2 commands (+1 ·\r\n"
        "Get-ChildItem -Force -Name)\r\n"
    )
    thought_only_state = mw.build_state()
    _validate_state_frame(mw.build_state_frame())
    thought_block = thought_only_state.turns[1].output
    assert thought_block is not None
    assert thought_block.kind == "loading"

    # Once final prose + Question 1/4 arrives, thought pill is short and processing is gone.
    mw.feed_output(
        "\x1b[2J\x1b[H"
        "  Antigravity CLI 1.6.3\r\n"
        "> /grill-me on this project\r\n"
        "○ Thought for 23.6s (Repository\r\n"
        "configuration...) \x1b[1mRan\x1b[0m 2 commands (+1 ·\r\n"
        "Get-ChildItem -Force -Name)\r\n"
        "• You picked both \"barebones sandbox\" and\r\n"
        "  \"Full framework\". Which shape should this\r\n"
        "  repo actually have?\r\n"
        "• How should sample.txt be handled?\r\n"
        "\r\n"
        "Question 1/4: Which shape should this repo\r\n"
        "actually have?\r\n"
        "│ 1. (Recommended) Minimal framework scaffold\r\n"
        "  2. Barebones sandbox\r\n"
        "Enter to select · Esc to cancel\r\n"
    )
    final_state = mw.build_state()
    _validate_state_frame(mw.build_state_frame())
    reply = final_state.turns[1].output
    assert reply is not None
    assert reply.kind == "output"
    assert reply.thought_meta == "Thought for 23.6s"
    assert "Thought for" not in reply.text
    assert "configuration" not in reply.text
    assert "Ran 2 commands" not in reply.text
    assert "Get-ChildItem" not in reply.text
    assert "How should sample.txt be handled?" in reply.text
    assert final_state.active_interaction is not None
    assert final_state.active_interaction.kind == "recurring_choice"
    assert final_state.active_interaction.step_label == "Question 1/4"


def test_claude_code_tool_processing_filtered_cleanly() -> None:
    mw = TabChatMiddleware("tab-6", cols=80, rows=30, provider="claude")
    mw.record_chat_submit("check app.py")
    mw.feed_output(
        "> check app.py\r\n"
        "● Read(src/app.py)\r\n"
        "  ⎿  Read 42 lines (ctrl+r to expand)\r\n"
        "● Bash(pytest)\r\n"
        "✶ Thinking… (esc to interrupt · 4s)\r\n"
    )
    loading_state = mw.build_state()
    _validate_state_frame(mw.build_state_frame())
    assert loading_state.turns[0].output is not None
    assert loading_state.turns[0].output.kind == "loading"
    assert loading_state.turns[0].output.activity == "Thinking…"

    mw.feed_output(
        "\x1b[2J\x1b[H"
        "> check app.py\r\n"
        "● Read(src/app.py)\r\n"
        "  ⎿  Read 42 lines (ctrl+r to expand)\r\n"
        "● Bash(pytest)\r\n"
        "  ⎿  All 12 tests passed.\r\n"
        "app.py looks clean and all tests pass.\r\n"
    )
    done_state = mw.build_state()
    _validate_state_frame(mw.build_state_frame())
    reply = done_state.turns[0].output
    assert reply is not None
    assert reply.kind == "output"
    assert reply.text == "app.py looks clean and all tests pass."


def test_codex_cli_tool_processing_filtered_cleanly() -> None:
    mw = TabChatMiddleware("tab-7", cols=80, rows=30, provider="codex")
    mw.record_chat_submit("summarize changes")
    mw.feed_output(
        "> summarize changes\r\n"
        "• Explored\r\n"
        "  └ Read README.md\r\n"
        "  └ Search foo in src/\r\n"
        "• Ran git status --short\r\n"
        "  └ On branch main\r\n"
        "• Edited src/app.py (+4 -2)\r\n"
        "\r\n"
        "Updated app.py with minimal changes.\r\n"
    )
    state = mw.build_state()
    _validate_state_frame(mw.build_state_frame())
    reply = state.turns[0].output
    assert reply is not None
    assert reply.kind == "output"
    assert reply.text == "Updated app.py with minimal changes."


def test_processing_filter_preserves_prose_and_slash_confirmations() -> None:
    mw = TabChatMiddleware("tab-8", cols=80, rows=24, provider="agy")
    mw.record_chat_submit("how do I start it?")
    mw.feed_output(
        "> how do I start it?\r\n"
        "Running the server requires Python 3.11.\r\n"
        "Read the README before deploying.\r\n"
        "└ Model set to Gemini Neon\r\n"
    )
    state = mw.build_state()
    _validate_state_frame(mw.build_state_frame())
    reply = state.turns[0].output
    assert reply is not None
    assert reply.kind == "output"
    assert "Running the server requires Python 3.11." in reply.text
    assert "Read the README before deploying." in reply.text
    assert "Model set to Gemini Neon" not in reply.text
    assert state.meta.model == "Gemini Neon"
    assert state.meta.notice == "Model set to Gemini Neon"


def test_agy_launch_does_not_duplicate_turn_or_leak_callout_box() -> None:
    mw = TabChatMiddleware("tab-9", cols=60, rows=30, provider="shell")
    mw.feed_output("> ")
    mw.record_chat_submit("git status")
    mw.feed_output("git status\r\nOn branch main\r\n> ")
    mw.build_state()

    mw.record_chat_submit("agy")
    mw.feed_output(
        "> agy\r\n"
        "     ▄▄▄\r\n"
        "  Antigravity CLI 1.6.3\r\n"
        "  ~/Desktop/Projects/brogrammer-e2e-sandbox\r\n"
        "│ Introducing Gemini Helium\r\n"
        "│ The next evolution of Gemini models for\r\n"
        "│ efficient, fast tasks.\r\n"
        "│ esc to dismiss\r\n"
        "____________________________________\r\n"
        "> \r\n"
        "____________________________________\r\n"
        "? for shortcuts\r\n"
    )
    # Simulate race where shell adapter caches raw launch output before provider switches.
    mw.build_state()

    mw.set_provider("agy")
    state = mw.build_state()
    _validate_state_frame(mw.build_state_frame())

    assert len(state.turns) == 2
    assert state.turns[0].input == "git status"
    assert state.turns[1].input == "agy"
    startup = state.turns[1].output
    assert startup is not None
    assert startup.kind == "startup"
    assert "Antigravity CLI 1.6.3" in startup.text
    assert "~/Desktop/Projects/brogrammer-e2e-sandbox" in startup.text
    assert "> agy" not in startup.text
    assert "Introducing Gemini Helium" not in startup.text
    assert "esc to dismiss" not in startup.text
    assert "? for shortcuts" not in startup.text
    assert "____" not in startup.text


def test_agy_exit_back_to_shell_preserves_ai_history_and_resumes_shell() -> None:
    mw = TabChatMiddleware("tab-10", cols=80, rows=30, provider="shell")
    mw.feed_output("> ")
    mw.record_chat_submit("git status")
    mw.feed_output("git status\r\nOn branch main\r\n> ")
    mw.build_state()

    mw.record_chat_submit("agy")
    mw.set_provider("agy")
    mw.feed_output(
        "\x1b[2J\x1b[H"
        "  Antigravity CLI 1.6.3\r\n"
        "  ~/repo\r\n"
        "____________________________________\r\n"
        "? for shortcuts\r\n"
    )
    mw.build_state()

    mw.record_chat_submit("summarize")
    mw.feed_output(
        "\x1b[2J\x1b[H"
        "  Antigravity CLI 1.6.3\r\n"
        "> summarize\r\n"
        "▸ Thought for 5s\r\n"
        "Project uses \x1b[1mFastAPI\x1b[0m.\r\n"
        "> /model\r\n"
        "└ Model set to Gemini Helium (Medium)\r\n"
        "____________________________________\r\n"
        "> \r\n"
        "____________________________________\r\n"
        "? for shortcuts\r\n"
    )
    mw.record_chat_submit("/model")
    agy_after_model = mw.build_state()
    _validate_state_frame(mw.build_state_frame())
    assert agy_after_model.meta.provider == "agy"
    assert agy_after_model.meta.model == "Gemini Helium"
    assert agy_after_model.meta.effort == "medium"
    assert agy_after_model.meta.notice == "Model set to Gemini Helium (Medium)"
    assert all(t.input != "/model" for t in agy_after_model.turns)

    mw.record_chat_submit("/exit")
    mw.feed_output(
        "____________________________________\r\n"
        "Resume with -c (or command below):\r\n"
        "agy --conversation=abc-123\r\n"
        "> "
    )
    mw.set_provider("shell")
    state = mw.build_state()
    _validate_state_frame(mw.build_state_frame())

    assert state.leading_block is None
    assert state.meta.provider == "shell"
    assert [t.input for t in state.turns] == [
        "git status",
        "agy",
        "summarize",
        "/exit",
    ]

    assert state.turns[0].output is not None
    assert state.turns[0].output.kind == "output"
    assert state.turns[0].output.format == "plain"
    assert state.turns[0].output.text == "On branch main"

    assert state.turns[1].output is not None
    assert state.turns[1].output.kind == "startup"
    assert "Antigravity CLI 1.6.3" in state.turns[1].output.text

    assert state.turns[2].output is not None
    assert state.turns[2].output.kind == "output"
    assert state.turns[2].output.format == "markdown"
    assert state.turns[2].output.thought_meta == "Thought for 5s"
    assert state.turns[2].output.text == "Project uses **FastAPI**."

    assert state.turns[3].output is not None
    assert state.turns[3].output.kind == "output"
    assert state.turns[3].output.format == "plain"
    assert "Resume with -c" in state.turns[3].output.text

    # Running a new shell command after /exit works cleanly without disturbing frozen AI history.
    mw.record_chat_submit("pwd")
    mw.feed_output("pwd\r\nC:\\repo\r\n> ")
    state_after_pwd = mw.build_state()
    _validate_state_frame(mw.build_state_frame())
    assert [t.input for t in state_after_pwd.turns] == [
        "git status",
        "agy",
        "summarize",
        "/exit",
        "pwd",
    ]
    assert state_after_pwd.turns[4].output is not None
    assert state_after_pwd.turns[4].output.text == "C:\\repo"
    assert state_after_pwd.turns[2].output is not None
    assert state_after_pwd.turns[2].output.format == "markdown"

    # Re-launching agy preserves previous agy startup and markdown turns in pre_launch.
    mw.record_chat_submit("agy")
    mw.set_provider("agy")
    mw.feed_output(
        "\x1b[2J\x1b[H"
        "  Antigravity CLI 1.6.3\r\n"
        "  ~/repo\r\n"
        "____________________________________\r\n"
        "? for shortcuts\r\n"
    )
    relaunch = mw.build_state()
    _validate_state_frame(mw.build_state_frame())
    assert relaunch.turns[1].output is not None
    assert relaunch.turns[1].output.kind == "startup"
    assert relaunch.turns[2].output is not None
    assert relaunch.turns[2].output.kind == "output"
    assert relaunch.turns[2].output.format == "markdown"
    assert relaunch.turns[3].output is not None
    assert relaunch.turns[3].output.format == "plain"


def test_strict_json_strips_mid_session_promos_and_repeated_model_leaks() -> None:
    mw = TabChatMiddleware("tab-strict", cols=80, rows=30, provider="agy")
    mw.record_chat_submit("explain auth")
    mw.feed_output(
        "\x1b[2J\x1b[H"
        "> explain auth\r\n"
        "Auth uses Bearer tokens.\r\n"
        "╭────────────────────────────────────────────────────────╮\r\n"
        "│ Introducing Gemini Helium, the next evolution of       │\r\n"
        "│ Gemini models for fast coding workflows.               │\r\n"
        "╰────────────────────────────────────────────────────────╯\r\n"
        "> /model\r\n"
        "└ Model set to Gemini Hydrogen (Medium)\r\n"
        "> /model\r\n"
        "└ Model set to Gemini Helium (High)\r\n"
        "auto · Gemini Helium · high\r\n"
    )
    state = mw.build_state()
    _validate_state_frame(mw.build_state_frame())

    assert state.meta.provider == "agy"
    assert state.meta.mode == "auto"
    assert state.meta.model == "Gemini Helium"
    assert state.meta.effort == "high"
    assert state.meta.notice == "Model set to Gemini Helium (High)"

    assert [t.input for t in state.turns] == ["explain auth"]
    reply = state.turns[0].output
    assert reply is not None and reply.kind == "output"
    assert reply.text == "Auth uses Bearer tokens."
    assert "Introducing" not in reply.text
    assert "/model" not in reply.text
    assert "Model set to" not in reply.text


def test_startup_banner_exemption_for_agy_claude_and_codex_strips_promos() -> None:
    cases: tuple[tuple[Literal["agy", "claude", "codex"], str, str], ...] = (
        ("agy", "agy", "Antigravity CLI 1.6.4"),
        ("claude", "claude", "Claude Code v2.1.0"),
        ("codex", "codex", "OpenAI Codex CLI 0.12.0"),
    )
    for provider, launch_cmd, banner_line in cases:
        mw = TabChatMiddleware(f"tab-{provider}", cols=80, rows=24, provider="shell")
        mw.record_chat_submit(launch_cmd)
        mw.set_provider(provider)
        mw.feed_output(
            "\x1b[2J\x1b[H"
            f"  {banner_line}\r\n"
            "  ~/Desktop/Projects/brogrammer\r\n"
            "╭──────────────────────────────────────────╮\r\n"
            "│ Introducing Gemini Helium, fast coding!  │\r\n"
            "│ esc to dismiss                           │\r\n"
            "╰──────────────────────────────────────────╯\r\n"
            "____________________________________\r\n"
            "? for shortcuts\r\n"
        )
        state = mw.build_state()
        _validate_state_frame(mw.build_state_frame())
        assert state.meta.provider == provider
        assert len(state.turns) == 1
        startup = state.turns[0].output
        assert startup is not None and startup.kind == "startup"
        assert banner_line in startup.text
        assert "Introducing" not in startup.text


def test_virtual_screen_caches_history_rows_and_clears_on_resize_and_reset() -> None:
    screen = VirtualTerminalScreen(cols=40, rows=4)
    for i in range(10):
        screen.feed(f"line-{i}\r\n")
    _base, plain1, _styled1, _total1 = screen.snapshot_styled_lines()
    assert len(screen._history_row_cache) > 0
    assert "line-0" in plain1

    first_key, first_val = next(iter(screen._history_row_cache.items()))
    # Re-snapshotting without touching history reuses cached tuple entries.
    _base2, plain2, _styled2, _total2 = screen.snapshot_styled_lines()
    assert plain2 == plain1
    assert screen._history_row_cache[first_key] is first_val

    screen.resize(cols=50, rows=4)
    assert screen._history_row_cache == {}
    _base3, plain3, _styled3, _total3 = screen.snapshot_styled_lines()
    assert "line-0" in plain3
    assert len(screen._history_row_cache) > 0

    screen.reset()
    assert screen._history_row_cache == {}


def test_build_state_if_changed_emits_incremental_patches_and_sync_resets_baseline() -> None:
    mw = TabChatMiddleware("tab-patch", cols=80, rows=24, provider="shell")
    mw.feed_output("> ")
    mw.record_chat_submit("echo first")
    mw.feed_output("echo first\r\nfirst\r\n> ")

    initial = mw.build_state_if_changed()
    assert initial is not None
    assert initial["type"] == "terminal_chat_state"
    _validate_state_frame(initial)
    first_turn_id = initial["turns"][0]["id"]

    # Unchanged screen returns None (equality short-circuit).
    assert mw.build_state_if_changed() is None

    # Adding a second turn emits a patch containing ONLY the new turn, not turn 1.
    mw.record_chat_submit("echo second")
    mw.feed_output("echo second\r\nsecond\r\n")
    patch1 = mw.build_state_if_changed()
    assert patch1 is not None
    assert patch1["type"] == "terminal_chat_patch"
    _validate_state_frame(patch1)
    assert [t["id"] for t in patch1["upsert_turns"]] == [
        mw.build_state().turns[1].id
    ]
    assert all(t["id"] != first_turn_id for t in patch1["upsert_turns"])
    assert "active_interaction" not in patch1
    assert "leading_block" not in patch1

    # Clearing an interaction sends explicit active_interaction: null without upsert_turns.
    mw.feed_output("Delete branch? [y/N]")
    patch_inter = mw.build_state_if_changed()
    assert patch_inter is not None
    assert patch_inter["type"] == "terminal_chat_patch"
    _validate_state_frame(patch_inter)
    assert patch_inter["active_interaction"]["kind"] == "choice"

    mw.feed_output("\x1b[2J\x1b[H> ")
    patch_clear = mw.build_state_if_changed()
    assert patch_clear is not None
    assert patch_clear["type"] == "terminal_chat_patch"
    _validate_state_frame(patch_clear)
    assert "active_interaction" in patch_clear
    assert patch_clear["active_interaction"] is None
    assert "upsert_turns" not in patch_clear

    # sync_state_frame emits a full snapshot and aligns the baseline for subsequent patches.
    synced = mw.sync_state_frame()
    assert synced["type"] == "terminal_chat_state"
    _validate_state_frame(synced)
    assert mw.build_state_if_changed() is None

    # Structural turn shrinkage (e.g., adapter fallback) falls back to full terminal_chat_state.
    mw._turns.pop()
    fallback_full = mw.build_state_if_changed()
    assert fallback_full is not None
    assert fallback_full["type"] == "terminal_chat_state"
    _validate_state_frame(fallback_full)


def test_middleware_concurrent_feed_resize_and_snapshot_is_thread_safe() -> None:
    mw = TabChatMiddleware("tab-race", cols=80, rows=24, provider="shell")
    barrier = threading.Barrier(3)
    errors: list[BaseException] = []
    errors_lock = threading.Lock()
    sizes = [(40, 12), (80, 24), (120, 36), (55, 18)]

    def _record_error(exc: BaseException) -> None:
        with errors_lock:
            errors.append(exc)

    def _writer() -> None:
        try:
            barrier.wait(timeout=5.0)
            for i in range(250):
                if i % 50 == 0:
                    mw.feed_output("\x1b[?1049halt-line\r\n")
                elif i % 50 == 25:
                    mw.feed_output("\x1b[?1049lmain-line\r\n")
                else:
                    mw.feed_output(f"stream line {i} payload\r\n")
        except BaseException as exc:
            _record_error(exc)

    def _resizer() -> None:
        try:
            barrier.wait(timeout=5.0)
            for i in range(250):
                cols, rows = sizes[i % len(sizes)]
                mw.resize(cols, rows)
        except BaseException as exc:
            _record_error(exc)

    def _reader() -> None:
        try:
            barrier.wait(timeout=5.0)
            for _ in range(250):
                mw.build_state_if_changed()
                mw.screen.snapshot_styled_lines()
        except BaseException as exc:
            _record_error(exc)

    threads = [
        threading.Thread(target=_writer),
        threading.Thread(target=_resizer),
        threading.Thread(target=_reader),
    ]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=10.0)
        assert not t.is_alive(), "concurrent middleware thread deadlocked"

    assert errors == []
    final_frame = mw.build_state_frame()
    _validate_state_frame(final_frame)


def test_unicode_terminal_table_converts_to_gfm_and_reconstructs_wrapped_cells() -> None:
    raw = [
        "Comparison:",
        "Tier /  │ Neon          │ Supabase",
        "Feature │               │",
        "────────┼───────────────┼─────────",
        "**Credit card** │ $0/month (no  │ $0/month (no",
        "**required**    │ card)         │ card)",
        "**Database**    │ 500 MB /      │ 100 CU-",
        "**storage**     │ project       │ hrs/month",
        "                │ sites         │ full-stack",
        "                │               │ only",
        "",
        "Takeaway: both tiers are free.",
    ]
    md, _thought, _activity, _working = clean_ai_reply_lines(raw)
    assert md == "\n".join(
        [
            "Comparison:",
            "| Tier / Feature | Neon | Supabase |",
            "| --- | --- | --- |",
            "| **Credit card required** | $0/month (no card) | $0/month (no card) |",
            "| **Database storage** | 500 MB / project sites | 100 CU-hrs/month full-stack only |",
            "",
            "Takeaway: both tiers are free.",
        ]
    )


def test_outer_bordered_unicode_table_preserved_while_promo_box_stripped() -> None:
    raw = [
        "┌──────────────────────────┐",
        "│ Introducing Gemini 3.0   │",
        "│ esc to dismiss           │",
        "└──────────────────────────┘",
        "┌─────────┬───────┐",
        "│ Metric  │ Value │",
        "├─────────┼───────┤",
        "│ Speed   │ Fast  │",
        "└─────────┴───────┘",
    ]
    md, _thought, _activity, _working = clean_ai_reply_lines(raw)
    assert "Introducing Gemini" not in md
    assert md == "\n".join(
        [
            "| Metric | Value |",
            "| --- | --- |",
            "| Speed | Fast |",
        ]
    )


def test_directory_tree_code_fence_preserves_exact_lines_and_indentation() -> None:
    raw = [
        "Project structure:",
        "```text",
        "portfolio/",
        "├── prisma/",
        "│   └── schema.prisma # Post and PageView models",
        "└── src/",
        "    └── app/page.tsx # Public landing page",
        "```",
    ]
    md, _thought, _activity, _working = clean_ai_reply_lines(raw)
    assert md == "\n".join(raw)


def test_unfenced_directory_tree_preserved_fenced_and_rejoins_wrapped_comments() -> None:
    raw = [
        "Improved Structure:",
        "brogrammer-e2e-sandbox/",
        "├── .agent/",
        "├── .env.example   # Template for",
        "SUPABASE_URL & SUPABASE_ANON_KEY",
        "├── db/",
        "│   ├── schema.sql   # Table definitions",
        "and Row Level Security (RLS) policies",
        "│   └── seed.sql",
        "└── style.css",
        "",
        "Keep real keys out of git.",
    ]
    md, _thought, _activity, _working = clean_ai_reply_lines(raw)
    assert md == "\n".join(
        [
            "Improved Structure:",
            "```text",
            "brogrammer-e2e-sandbox/",
            "├── .agent/",
            "├── .env.example   # Template for SUPABASE_URL & SUPABASE_ANON_KEY",
            "├── db/",
            "│   ├── schema.sql   # Table definitions and Row Level Security (RLS) policies",
            "│   └── seed.sql",
            "└── style.css",
            "```",
            "",
            "Keep real keys out of git.",
        ]
    )


def test_prefenced_directory_tree_rejoins_wrapped_comments_without_touching_prose() -> None:
    raw = [
        "```text",
        "portfolio/",
        "├── src/",
        "│   └── page.tsx   # Public landing",
        "page with featured projects",
        "└── README.md",
        "```",
        "",
        "Next step: run tests.",
    ]
    md, _thought, _activity, _working = clean_ai_reply_lines(raw)
    assert md == "\n".join(
        [
            "```text",
            "portfolio/",
            "├── src/",
            "│   └── page.tsx   # Public landing page with featured projects",
            "└── README.md",
            "```",
            "",
            "Next step: run tests.",
        ]
    )


def test_split_directory_tree_across_blank_line_merges_into_single_fence() -> None:
    raw = [
        "brogrammer-e2e-sandbox/",
        "├── .env.example   # Template for",
        "",
        "├── .gitignore     # Keep .brogrammer",
        "├── js/",
        "│   └── app.js     # Simple read/write",
        "└── schema.sql",
    ]
    md, _thought, _activity, _working = clean_ai_reply_lines(raw)
    assert md.count("```text") == 1
    assert md == "\n".join(
        [
            "```text",
            "brogrammer-e2e-sandbox/",
            "├── .env.example   # Template for",
            "├── .gitignore     # Keep .brogrammer",
            "├── js/",
            "│   └── app.js     # Simple read/write",
            "└── schema.sql",
            "```",
        ]
    )


def test_is_clear_conversation_prompt_rules() -> None:
    for provider in ("agy", "claude", "codex"):
        assert is_clear_conversation_prompt("/clear", provider) is True
        assert is_clear_conversation_prompt("  /CLEAR  ", provider) is True
        assert is_clear_conversation_prompt("/new", provider) is True
        assert is_clear_conversation_prompt("/New", provider) is True
        assert is_clear_conversation_prompt("/new feature", provider) is False
        assert is_clear_conversation_prompt("/clear extra", provider) is False
        assert is_clear_conversation_prompt("clear", provider) is False
    assert is_clear_conversation_prompt("/clear", "shell") is False
    assert is_clear_conversation_prompt("/new", "shell") is False


def test_clear_conversation_resets_turns_keeps_monotonic_ids_and_ignores_echo() -> None:
    for cmd in ("/clear", "/new"):
        mw = TabChatMiddleware("tab-clr", cols=80, rows=24, provider="agy")
        mw.feed_output("Antigravity CLI\r\n> ")
        first = mw.record_chat_submit("hello")
        assert first is not None
        mw.feed_output("hello\r\nHi there!\r\n> ")
        initial = mw.build_state_if_changed()
        assert initial is not None
        assert initial["type"] == "terminal_chat_state"
        assert len(initial["turns"]) == 1

        # Clear wipes turns and screen while keeping _last_state so a full empty snapshot is emitted.
        assert mw.record_chat_submit(cmd) is None
        cleared_frame = mw.build_state_if_changed()
        assert cleared_frame is not None
        assert cleared_frame["type"] == "terminal_chat_state"
        _validate_state_frame(cleared_frame)
        assert cleared_frame["turns"] == []

        # Transiently echoed `> /clear` or `> /new` must not become a ghost turn.
        mw.feed_output(f"> {cmd}\r\n> ")
        assert mw.build_state().turns == []

        # Turn sequence stays monotonic after clear.
        after = mw.record_chat_submit("next question")
        assert after is not None
        assert after.id != first.id


def test_feed_output_scrollback_clear_only_for_ai_cli_and_csi_3j() -> None:
    mw = TabChatMiddleware("tab-3j", cols=80, rows=24, provider="claude")
    mw.record_chat_submit("explain")
    mw.feed_output("explain\r\nHere is the answer.\r\n> ")
    assert len(mw.build_state().turns) == 1
    assert mw.build_state_if_changed() is not None

    # Normal TUI screen redraw (\x1b[2J) must NOT wipe turns.
    assert mw.feed_output("\x1b[2J\x1b[H> ") is False
    assert len(mw.build_state().turns) == 1

    # Explicit scrollback clear (\x1b[3J) wipes AI CLI turns and returns True.
    assert mw.feed_output("\x1b[3J\x1b[2J\x1b[H> ") is True
    cleared = mw.build_state_if_changed()
    assert cleared is not None
    assert cleared["type"] == "terminal_chat_state"
    _validate_state_frame(cleared)
    assert cleared["turns"] == []

    # Shell tabs ignore \x1b[3J and preserve history.
    shell_mw = TabChatMiddleware("tab-sh", cols=80, rows=24, provider="shell")
    shell_mw.feed_output("> ")
    shell_mw.record_chat_submit("git status")
    shell_mw.feed_output("git status\r\nOn branch main\r\n> ")
    assert len(shell_mw.build_state().turns) == 1
    assert shell_mw.feed_output("\x1b[3J\x1b[2J\x1b[H> ") is False
    shell_state = shell_mw.build_state()
    assert len(shell_state.turns) == 1
    assert shell_state.turns[0].output is not None
    assert shell_state.turns[0].output.text == "On branch main"


