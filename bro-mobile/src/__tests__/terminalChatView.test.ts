import {
  TERMINAL_MIN_CONTAINER_DELTA_PX,
  TERMINAL_RESIZE_DEBOUNCE_MS,
  applyTerminalChatPatch,
  extractUrlsFromText,
  hasSignificantContainerResize,
  reconcileTerminalChatState,
  resolveWebViewSyncAction,
  shouldAutoSwitchToTerminalOnAlternate,
  shouldForwardTerminalResize,
  shouldShowJumpToBottom,
} from "../services/session/terminalChatView";
import type { TerminalChatState } from "../types/protocol";

describe("terminalChatView helpers", () => {
  it("extracts deduplicated normalized URLs in order", () => {
    const text =
      "Local: http://localhost:3000, Docs: (https://example.com/a_(b)). Again http://localhost:3000";
    expect(extractUrlsFromText(text)).toEqual([
      "http://localhost:3000",
      "https://example.com/a_(b)",
    ]);
    expect(extractUrlsFromText("javascript:alert(1) no links here")).toEqual([]);
  });

  it("forwards row-only terminal resizes only when XtermView is visible", () => {
    expect(shouldForwardTerminalResize(true, { cols: 48, rows: 16 }, 48, 30)).toBe(false);
    expect(shouldForwardTerminalResize(true, { cols: 52, rows: 16 }, 48, 30)).toBe(true);
    expect(shouldForwardTerminalResize(false, { cols: 48, rows: 16 }, 48, 30)).toBe(true);
    expect(shouldForwardTerminalResize(false, { cols: 48, rows: 30 }, 48, 30)).toBe(false);
  });

  it("auto-switches to Terminal on alternate buffer only for plain shell tabs", () => {
    expect(shouldAutoSwitchToTerminalOnAlternate("shell")).toBe(true);
    expect(shouldAutoSwitchToTerminalOnAlternate("agy")).toBe(false);
    expect(shouldAutoSwitchToTerminalOnAlternate("claude")).toBe(false);
    expect(shouldAutoSwitchToTerminalOnAlternate("codex")).toBe(false);
  });

  it("exposes settled resize constants and ignores sub-threshold container jitter", () => {
    expect(TERMINAL_RESIZE_DEBOUNCE_MS).toBeGreaterThanOrEqual(200);
    expect(TERMINAL_MIN_CONTAINER_DELTA_PX).toBe(2);

    expect(hasSignificantContainerResize(360, 420, 0, 420)).toBe(false);
    expect(hasSignificantContainerResize(360, 420, 360, 0)).toBe(false);
    expect(hasSignificantContainerResize(0, 0, 360, 420)).toBe(true);
    expect(hasSignificantContainerResize(360, 0, 360, 420)).toBe(true);
    expect(hasSignificantContainerResize(360, 420, 361, 421)).toBe(false);
    expect(hasSignificantContainerResize(360, 420, 362, 420)).toBe(true);
    expect(hasSignificantContainerResize(360, 420, 360, 418)).toBe(true);
  });

  it("reconciles full chat snapshots with structural sharing for unchanged turns", () => {
    const base: TerminalChatState = {
      tab_id: "tab-1",
      meta: { provider: "agy", is_alternate_buffer: false, model: "Gemini Neon" },
      leading_block: { kind: "startup", text: "Antigravity CLI" },
      turns: [
        { id: "t1", input: "hi", output: { kind: "output", format: "markdown", text: "hello" } },
        { id: "t2", input: "run", output: { kind: "loading", activity: "Working..." } },
      ],
      active_interaction: null,
    };

    const clone: TerminalChatState = JSON.parse(JSON.stringify(base)) as TerminalChatState;
    expect(reconcileTerminalChatState(base, clone)).toBe(base);

    const updatedTurn2: TerminalChatState = {
      ...JSON.parse(JSON.stringify(base)),
      turns: [
        { id: "t1", input: "hi", output: { kind: "output", format: "markdown", text: "hello" } },
        { id: "t2", input: "run", output: { kind: "output", format: "markdown", text: "done" } },
      ],
    };
    const reconciled = reconcileTerminalChatState(base, updatedTurn2);
    expect(reconciled).not.toBe(base);
    expect(reconciled.meta).toBe(base.meta);
    expect(reconciled.leading_block).toBe(base.leading_block);
    expect(reconciled.turns[0]).toBe(base.turns[0]);
    expect(reconciled.turns[1]).not.toBe(base.turns[1]);
  });

  it("applies incremental terminal_chat_patch updates while preserving untouched refs and null semantics", () => {
    const base: TerminalChatState = {
      tab_id: "tab-1",
      meta: { provider: "agy", is_alternate_buffer: false },
      leading_block: { kind: "startup", text: "CLI" },
      turns: [
        { id: "t1", input: "one", output: { kind: "output", format: "plain", text: "1" } },
      ],
      active_interaction: {
        kind: "choice",
        title: "Continue?",
        options: [{ label: "Yes", sequences: ["y\r"] }],
      },
    };

    // Missing or mismatched base state is safely ignored.
    expect(applyTerminalChatPatch(null, { tab_id: "tab-1", active_interaction: null })).toBeNull();
    expect(applyTerminalChatPatch(base, { tab_id: "tab-other", active_interaction: null })).toBe(
      base,
    );

    // No-op patch returns exact same reference.
    expect(
      applyTerminalChatPatch(base, {
        tab_id: "tab-1",
        upsert_turns: [{ id: "t1", input: "one", output: { kind: "output", format: "plain", text: "1" } }],
      }),
    ).toBe(base);

    // Patching a new turn + explicit null interaction leaves leading_block and t1 untouched.
    const next = applyTerminalChatPatch(base, {
      tab_id: "tab-1",
      upsert_turns: [{ id: "t2", input: "two", output: { kind: "loading", activity: "Thinking..." } }],
      active_interaction: null,
    });
    expect(next).not.toBe(base);
    expect(next?.turns[0]).toBe(base.turns[0]);
    expect(next?.turns[1].id).toBe("t2");
    expect(next?.leading_block).toBe(base.leading_block);
    expect(next?.active_interaction).toBeNull();

    // Explicit leading_block: null clears leading_block.
    const cleared = applyTerminalChatPatch(next, { tab_id: "tab-1", leading_block: null });
    expect(cleared?.leading_block).toBeNull();
    expect(cleared?.turns).toBe(next?.turns);
  });

  it("resolves WebView catch-up sync actions across noop, tail wrap, reset, and tab switch", () => {
    const synced = { tabId: "tab-1", generation: 0, totalAppended: 10 };

    expect(
      resolveWebViewSyncAction(synced, "tab-1", { text: "0123456789", generation: 0, totalAppended: 10 }, false),
    ).toEqual({ kind: "noop" });

    // Slight wrap while hidden where missed <= text.length still uses incremental tail write.
    expect(
      resolveWebViewSyncAction(synced, "tab-1", { text: "6789ABCDEF", generation: 0, totalAppended: 16 }, false),
    ).toEqual({
      kind: "write",
      data: "ABCDEF",
      nextSynced: { tabId: "tab-1", generation: 0, totalAppended: 16 },
    });

    // Overflow > text.length while hidden resets once with current buffer.
    expect(
      resolveWebViewSyncAction(synced, "tab-1", { text: "WXYZ", generation: 0, totalAppended: 25 }, false),
    ).toEqual({
      kind: "reset",
      data: "WXYZ",
      nextSynced: { tabId: "tab-1", generation: 0, totalAppended: 25 },
    });

    // Generation bump or tab switch triggers reset.
    expect(
      resolveWebViewSyncAction(synced, "tab-1", { text: "replayed", generation: 1, totalAppended: 8 }, false),
    ).toEqual({
      kind: "reset",
      data: "replayed",
      nextSynced: { tabId: "tab-1", generation: 1, totalAppended: 8 },
    });
    expect(
      resolveWebViewSyncAction(synced, "tab-2", { text: "other", generation: 0, totalAppended: 5 }, false),
    ).toEqual({
      kind: "reset",
      data: "other",
      nextSynced: { tabId: "tab-2", generation: 0, totalAppended: 5 },
    });
    expect(
      resolveWebViewSyncAction(synced, null, { text: "", generation: 0, totalAppended: 0 }, false),
    ).toEqual({
      kind: "reset",
      data: "",
      nextSynced: { tabId: null, generation: 0, totalAppended: 0 },
    });
  });

  it("shows jump-to-bottom only when scrollable and scrolled above threshold", () => {
    expect(
      shouldShowJumpToBottom({ contentHeight: 400, offsetY: 0, viewportHeight: 500 }),
    ).toBe(false);
    expect(
      shouldShowJumpToBottom({ contentHeight: 1000, offsetY: 450, viewportHeight: 500 }),
    ).toBe(false);
    expect(
      shouldShowJumpToBottom({ contentHeight: 1000, offsetY: 420, viewportHeight: 500 }),
    ).toBe(true);
    expect(
      shouldShowJumpToBottom({ contentHeight: 1000, offsetY: 420, viewportHeight: 500 }, 100),
    ).toBe(false);
    expect(
      shouldShowJumpToBottom({ contentHeight: 1000, offsetY: 0, viewportHeight: 0 }),
    ).toBe(false);
  });
});
