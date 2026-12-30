import {
  ANCHORED_TURN_BOTTOM_OFFSET_PX,
  CHAT_LIST_VERTICAL_PADDING_PX,
  JUMP_SETTLE_TIMEOUT_MS,
  REPIN_BOTTOM_THRESHOLD_PX,
  TERMINAL_MIN_CONTAINER_DELTA_PX,
  TERMINAL_RESIZE_DEBOUNCE_MS,
  UPWARD_DRAG_EPSILON_PX,
  applyTerminalChatPatch,
  computeAnchoredTurnMinHeight,
  computeDistanceFromBottom,
  computeScrollToBottomOffset,
  createInitialChatScrollState,
  createOptimisticChatTurn,
  extractUrlsFromText,
  hasSignificantContainerResize,
  isClearCliPrompt,
  isSilentCliPrompt,
  mergeOptimisticTurn,
  reconcileTerminalChatState,
  reduceChatJumpSettled,
  reduceChatJumpToBottom,
  reduceChatMomentumBegin,
  reduceChatMomentumEnd,
  reduceChatScrollBeginDrag,
  reduceChatScrollEndDrag,
  reduceChatScrollEvent,
  resolveWebViewSyncAction,
  shouldAutoScrollOnSizeOrLayout,
  shouldAutoSwitchToTerminalOnAlternate,
  shouldClearOptimisticTurn,
  shouldForwardTerminalResize,
  shouldShowJumpToBottom,
  type ChatScrollState,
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

  it("computes scroll bottom offsets and distances defensively", () => {
    expect(REPIN_BOTTOM_THRESHOLD_PX).toBe(24);
    expect(UPWARD_DRAG_EPSILON_PX).toBe(2);
    expect(JUMP_SETTLE_TIMEOUT_MS).toBe(450);

    expect(computeScrollToBottomOffset(1200, 500)).toBe(700);
    expect(computeScrollToBottomOffset(400, 500)).toBe(0);
    expect(computeScrollToBottomOffset(1000, 0)).toBe(0);
    expect(computeScrollToBottomOffset(Number.NaN, 500)).toBe(0);

    expect(
      computeDistanceFromBottom({ contentHeight: 1200, offsetY: 650, viewportHeight: 500 }),
    ).toBe(50);
    expect(
      computeDistanceFromBottom({ contentHeight: 1200, offsetY: 740, viewportHeight: 500 }),
    ).toBe(0);
    expect(
      computeDistanceFromBottom({ contentHeight: 400, offsetY: 0, viewportHeight: 500 }),
    ).toBe(0);
    expect(
      computeDistanceFromBottom({ contentHeight: 1200, offsetY: 0, viewportHeight: 0 }),
    ).toBe(0);
  });

  it("detaches immediately on upward drag, ignores passive shrinks, and re-pins only at bottom", () => {
    let state = createInitialChatScrollState();
    expect(shouldAutoScrollOnSizeOrLayout(state)).toBe(true);

    // Passive scroll settles at bottom.
    state = reduceChatScrollEvent(state, {
      contentHeight: 1500,
      offsetY: 1000,
      viewportHeight: 500,
    });
    expect(state.mode).toBe("following");
    expect(state.lastOffsetY).toBe(1000);

    // User starts dragging: auto-scroll stops immediately.
    state = reduceChatScrollBeginDrag(state);
    expect(state.userDragging).toBe(true);
    expect(shouldAutoScrollOnSizeOrLayout(state)).toBe(false);

    // Small 5px upward drag (still well inside 80px) detaches immediately.
    state = reduceChatScrollEvent(state, {
      contentHeight: 1500,
      offsetY: 995,
      viewportHeight: 500,
    });
    // distance = 5px <= REPIN (24px) so stays following while still at bottom...
    expect(state.mode).toBe("following");

    // Once beyond REPIN (24px), upward drag detaches immediately without waiting for 80px.
    state = reduceChatScrollEvent(state, {
      contentHeight: 1500,
      offsetY: 960,
      viewportHeight: 500,
    });
    expect(state.mode).toBe("detached");
    expect(state.showJumpToBottom).toBe(false);

    // Small upward drag released without momentum stays detached (no fight-back).
    state = reduceChatScrollEndDrag(state, {
      contentHeight: 1500,
      offsetY: 960,
      viewportHeight: 500,
    });
    expect(state.userDragging).toBe(false);
    expect(state.userMomentum).toBe(false);
    expect(state.mode).toBe("detached");
    expect(shouldAutoScrollOnSizeOrLayout(state)).toBe(false);

    // Small upward drag directly from following released without momentum also detaches.
    const smallRelease = reduceChatScrollEndDrag(
      reduceChatScrollBeginDrag({
        ...createInitialChatScrollState(),
        lastOffsetY: 1000,
      }),
      { contentHeight: 1500, offsetY: 950, viewportHeight: 500 },
    );
    expect(smallRelease.mode).toBe("detached");
    expect(smallRelease.userDragging).toBe(false);

    // Passive scroll event (e.g. contentHeight shrinking or TTS/dock layout resize) never re-pins.
    const passiveAtBottom = reduceChatScrollEvent(state, {
      contentHeight: 1460,
      offsetY: 960,
      viewportHeight: 500,
    });
    expect(passiveAtBottom.mode).toBe("detached");
    expect(passiveAtBottom.showJumpToBottom).toBe(false);
    expect(shouldAutoScrollOnSizeOrLayout(passiveAtBottom)).toBe(false);

    // Far up shows jump-to-bottom button.
    state = reduceChatScrollBeginDrag(state);
    state = reduceChatScrollEvent(state, {
      contentHeight: 1500,
      offsetY: 400,
      viewportHeight: 500,
    });
    expect(state.mode).toBe("detached");
    expect(state.showJumpToBottom).toBe(true);

    // User scrolls back down within REPIN_BOTTOM_THRESHOLD_PX (24px): re-pins & hides button.
    state = reduceChatScrollEvent(state, {
      contentHeight: 1500,
      offsetY: 980,
      viewportHeight: 500,
    });
    expect(state.mode).toBe("following");
    expect(state.showJumpToBottom).toBe(false);
  });

  it("handles jump-to-bottom flight, drag cancel, streaming growth, and fallback settle", () => {
    const detached: ChatScrollState = {
      mode: "detached",
      userDragging: false,
      userMomentum: false,
      lastOffsetY: 200,
      showJumpToBottom: true,
    };

    // Jump starts cleanly and hides button.
    let state = reduceChatJumpToBottom(detached);
    expect(state.mode).toBe("jumping_to_bottom");
    expect(state.showJumpToBottom).toBe(false);
    expect(shouldAutoScrollOnSizeOrLayout(state)).toBe(false);

    // Programmatic momentum does not set userMomentum.
    expect(reduceChatMomentumBegin(state)).toBe(state);

    // Mid-flight scroll events do not unpin or show the jump button.
    state = reduceChatScrollEvent(state, {
      contentHeight: 2000,
      offsetY: 900,
      viewportHeight: 500,
    });
    expect(state.mode).toBe("jumping_to_bottom");
    expect(state.showJumpToBottom).toBe(false);

    // User dragging mid-jump cancels the jump immediately.
    const interrupted = reduceChatScrollBeginDrag(state);
    expect(interrupted.mode).toBe("detached");
    expect(interrupted.userDragging).toBe(true);
    expect(
      reduceChatJumpSettled(interrupted, {
        contentHeight: 2000,
        offsetY: 900,
        viewportHeight: 500,
      }),
    ).toEqual({ state: interrupted, needsFinalAlign: false });

    // Momentum end after streaming grew contentHeight requests one final align.
    const grownEnd = reduceChatMomentumEnd(state, {
      contentHeight: 2200,
      offsetY: 1500,
      viewportHeight: 500,
    });
    expect(grownEnd.state.mode).toBe("following");
    expect(grownEnd.state.userMomentum).toBe(false);
    expect(grownEnd.needsFinalAlign).toBe(true);

    // Momentum end already within 24px of bottom skips redundant align.
    const exactEnd = reduceChatMomentumEnd(state, {
      contentHeight: 2000,
      offsetY: 1480,
      viewportHeight: 500,
    });
    expect(exactEnd.state.mode).toBe("following");
    expect(exactEnd.needsFinalAlign).toBe(false);

    // Fallback settle timer behaves identically when Android omits onMomentumScrollEnd.
    const timerSettled = reduceChatJumpSettled(state, {
      contentHeight: 2200,
      offsetY: 1500,
      viewportHeight: 500,
    });
    expect(timerSettled.state.mode).toBe("following");
    expect(timerSettled.needsFinalAlign).toBe(true);

    const timerSettledAtBottom = reduceChatJumpSettled(state, {
      contentHeight: 2000,
      offsetY: 1500,
      viewportHeight: 500,
    });
    expect(timerSettledAtBottom.state.mode).toBe("following");
    expect(timerSettledAtBottom.needsFinalAlign).toBe(false);

    // User momentum end far above bottom keeps detached state and shows button.
    const userMomentumEnd = reduceChatMomentumEnd(
      reduceChatMomentumBegin(interrupted),
      { contentHeight: 2000, offsetY: 500, viewportHeight: 500 },
    );
    expect(userMomentumEnd.state.mode).toBe("detached");
    expect(userMomentumEnd.state.userMomentum).toBe(false);
    expect(userMomentumEnd.state.showJumpToBottom).toBe(true);
    expect(userMomentumEnd.needsFinalAlign).toBe(false);
  });

  it("manages optimistic turns, silent CLI commands, and anchored viewport minHeight", () => {
    expect(isSilentCliPrompt("/model", "agy")).toBe(true);
    expect(isSilentCliPrompt("/EFFORT high", "claude")).toBe(true);
    expect(isSilentCliPrompt("/model", "codex")).toBe(true);
    expect(isSilentCliPrompt("/model", "shell")).toBe(false);
    expect(isSilentCliPrompt("how are u", "agy")).toBe(false);

    expect(isClearCliPrompt("/clear", "agy")).toBe(true);
    expect(isClearCliPrompt(" /NEW ", "claude")).toBe(true);
    expect(isClearCliPrompt("/clear", "codex")).toBe(true);
    expect(isClearCliPrompt("/clear extra", "agy")).toBe(false);
    expect(isClearCliPrompt("/clear", "shell")).toBe(false);
    expect(isClearCliPrompt("/new", "shell")).toBe(false);

    const agyTurn = createOptimisticChatTurn({
      id: "optimistic-1",
      input: "  how are u  ",
      provider: "agy",
    });
    expect(agyTurn).toEqual({
      id: "optimistic-1",
      input: "how are u",
      output: { kind: "loading", activity: "Thinking..." },
    });

    const shellTurn = createOptimisticChatTurn({
      id: "optimistic-2",
      input: "ls -la",
      provider: "shell",
    });
    expect(shellTurn.output).toEqual({ kind: "loading", activity: "Running..." });

    const existing = [
      { id: "t1", input: "how are u", output: { kind: "output" as const, format: "markdown" as const, text: "Good!" } },
    ];
    const pending = {
      turn: agyTurn,
      baselineTurnCount: existing.length,
      baselineLastTurnId: "t1",
    };

    // Repeating the exact same prompt as the last host turn keeps the optimistic bubble until host updates.
    expect(shouldClearOptimisticTurn(pending, existing)).toBe(false);
    expect(mergeOptimisticTurn(existing, pending)).toEqual([...existing, agyTurn]);
    expect(mergeOptimisticTurn(existing, null)).toBe(existing);

    // Host appending a new turn clears the optimistic bubble and avoids duplication.
    const withNewCount = [
      ...existing,
      { id: "t2", input: "how are u", output: { kind: "loading" as const, activity: "Thinking..." } },
    ];
    expect(shouldClearOptimisticTurn(pending, withNewCount)).toBe(true);
    expect(mergeOptimisticTurn(withNewCount, pending)).toBe(withNewCount);

    // Capped sliding-window replacement (same length, new tail id matching input) clears cleanly.
    const slidingWindow = [
      { id: "t2", input: "how are u", output: { kind: "loading" as const, activity: "Thinking..." } },
    ];
    expect(shouldClearOptimisticTurn(pending, slidingWindow)).toBe(true);

    // Active interaction, tab exit, error, or turn shrinkage (/clear) clears immediately.
    expect(shouldClearOptimisticTurn(pending, [])).toBe(true);
    expect(shouldClearOptimisticTurn(pending, existing, { hasActiveInteraction: true })).toBe(true);
    expect(shouldClearOptimisticTurn(pending, existing, { tabExited: true })).toBe(true);
    expect(shouldClearOptimisticTurn(pending, existing, { hasError: true })).toBe(true);

    expect(CHAT_LIST_VERTICAL_PADDING_PX).toBe(28);
    expect(ANCHORED_TURN_BOTTOM_OFFSET_PX).toBe(18);
    expect(computeAnchoredTurnMinHeight(0)).toBe(0);
    expect(computeAnchoredTurnMinHeight(18)).toBe(0);
    expect(computeAnchoredTurnMinHeight(Number.NaN)).toBe(0);
    expect(computeAnchoredTurnMinHeight(600.9)).toBe(582);
  });
});
