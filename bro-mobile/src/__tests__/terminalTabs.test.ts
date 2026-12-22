import {
  MAX_TAB_BUFFER_CHARS,
  MAX_TERMINAL_TABS,
  QUICK_KEYS,
  appendTerminalOutput,
  applyTerminalClosed,
  applyTerminalExited,
  applyTerminalList,
  applyTerminalProviderChanged,
  applyTerminalResize,
  clearTerminalBuffer,
  computeTerminalDraftDelta,
  createInitialTerminalTabsState,
  resolveTerminalMenuTap,
  sanitizeLiveTerminalDraft,
} from "../services/session/terminalTabs";
import type { TerminalTabInfo } from "../types/protocol";

function makeTab(overrides: Partial<TerminalTabInfo> = {}): TerminalTabInfo {
  return {
    tab_id: "tab-1",
    title: "pwsh",
    shell: "pwsh.exe",
    provider: "shell",
    status: "running",
    exit_code: null,
    cols: 80,
    rows: 24,
    created_at: "2026-12-22T00:00:00Z",
    ...overrides,
  };
}

describe("terminalTabs reducers and quick keys", () => {
  it("exposes expected constants and quick-key sequences", () => {
    expect(MAX_TERMINAL_TABS).toBe(6);
    expect(MAX_TAB_BUFFER_CHARS).toBe(262_144);
    expect(QUICK_KEYS.map((k) => [k.label, k.data])).toEqual([
      ["Ctrl+C", "\x03"],
      ["Esc", "\x1b"],
      ["Tab", "\t"],
      ["↑", "\x1b[A"],
      ["↓", "\x1b[B"],
      ["⌫", "\x7f"],
      ["Enter", "\r"],
    ]);
  });

  it("applies terminal list, output capping, provider changes, exit, clear, and close", () => {
    const t1 = makeTab({ tab_id: "tab-1" });
    const t2 = makeTab({ tab_id: "tab-2", provider: "claude" });

    let state = createInitialTerminalTabsState();
    state = applyTerminalList(state, [t1, t2]);
    expect(state.activeTabId).toBe("tab-1");
    expect(state.tabs).toHaveLength(2);

    // Output appends and caps tail to MAX_TAB_BUFFER_CHARS.
    state = { ...state, buffers: appendTerminalOutput(state.buffers, "tab-1", "A".repeat(100)) };
    state = {
      ...state,
      buffers: appendTerminalOutput(state.buffers, "tab-1", "B".repeat(MAX_TAB_BUFFER_CHARS)),
    };
    expect(state.buffers["tab-1"]).toHaveLength(MAX_TAB_BUFFER_CHARS);
    expect(state.buffers["tab-1"].endsWith("BBB")).toBe(true);

    // Provider change updates target tab only.
    state = { ...state, tabs: applyTerminalProviderChanged(state.tabs, "tab-1", "codex") };
    expect(state.tabs[0].provider).toBe("codex");
    expect(state.tabs[1].provider).toBe("claude");

    // Resize updates target tab dimensions and returns same reference when unchanged.
    const resizedTabs = applyTerminalResize(state.tabs, "tab-1", 56, 32);
    expect(resizedTabs[0].cols).toBe(56);
    expect(resizedTabs[0].rows).toBe(32);
    expect(resizedTabs[1].cols).toBe(80);
    expect(applyTerminalResize(resizedTabs, "tab-1", 56, 32)).toBe(resizedTabs);
    state = { ...state, tabs: resizedTabs };

    // Exit keeps tab open with status + exit_code.
    state = { ...state, tabs: applyTerminalExited(state.tabs, "tab-1", 137) };
    expect(state.tabs[0].status).toBe("exited");
    expect(state.tabs[0].exit_code).toBe(137);

    // Clear resets tab buffer.
    state = { ...state, buffers: clearTerminalBuffer(state.buffers, "tab-1") };
    expect(state.buffers["tab-1"]).toBe("");

    // Closing active tab selects remaining tab and drops buffer.
    state = applyTerminalClosed(state, "tab-1");
    expect(state.tabs.map((t) => t.tab_id)).toEqual(["tab-2"]);
    expect(state.activeTabId).toBe("tab-2");
    expect(state.buffers["tab-1"]).toBeUndefined();

    // Closing final tab leaves activeTabId null.
    state = applyTerminalClosed(state, "tab-2");
    expect(state.tabs).toEqual([]);
    expect(state.activeTabId).toBeNull();
  });

  it("resolves cursor-arrow CLI menus accurately", () => {
    const lines = [
      "Allow Bash tool?",
      "❯ 1. Yes",
      "  2. No",
      "  3. Always allow",
      "",
    ];
    expect(resolveTerminalMenuTap(lines, 1)).toEqual(["\r"]);
    expect(resolveTerminalMenuTap(lines, 2)).toEqual(["\x1b[B", "\r"]);
    expect(resolveTerminalMenuTap(lines, 3)).toEqual(["\x1b[B", "\x1b[B", "\r"]);
    expect(resolveTerminalMenuTap(lines, 0)).toBeNull();
    expect(resolveTerminalMenuTap(lines, 4)).toBeNull();

    const upLines = [
      "Choose model:",
      "  Sonnet",
      "  Opus",
      "▸ Haiku",
    ];
    expect(resolveTerminalMenuTap(upLines, 1)).toEqual(["\x1b[A", "\x1b[A", "\r"]);
    expect(resolveTerminalMenuTap(upLines, 2)).toEqual(["\x1b[A", "\r"]);
    expect(resolveTerminalMenuTap(upLines, 3)).toEqual(["\r"]);
  });

  it("resolves numbered choice menus without cursor markers and ignores plain text", () => {
    const numbered = [
      "Select an option:",
      "1. Continue",
      "2. Abort",
      "3. Retry",
    ];
    expect(resolveTerminalMenuTap(numbered, 1)).toEqual(["1\r"]);
    expect(resolveTerminalMenuTap(numbered, 3)).toEqual(["3\r"]);
    expect(resolveTerminalMenuTap(numbered, 0)).toBeNull();

    expect(resolveTerminalMenuTap(["> git status"], 0)).toBeNull();
    expect(resolveTerminalMenuTap(["plain output line", "second line"], 0)).toBeNull();
    expect(resolveTerminalMenuTap(["1. Only one row"], 0)).toBeNull();
  });

  it("computes live terminal draft deltas and strips newlines/control chars", () => {
    expect(sanitizeLiveTerminalDraft("echo hi\r\n\x03")).toBe("echo hi");
    expect(computeTerminalDraftDelta("", "git")).toBe("git");
    expect(computeTerminalDraftDelta("git", "git status")).toBe(" status");
    expect(computeTerminalDraftDelta("git", "gi")).toBe("\x7f");
    expect(computeTerminalDraftDelta("git sttaus", "git status")).toBe("\x7f\x7f\x7f\x7fatus");
    expect(computeTerminalDraftDelta("ls", "")).toBe("\x7f\x7f");
    expect(computeTerminalDraftDelta("ls", "ls")).toBe("");
    expect(computeTerminalDraftDelta("ls", "ls\nrm -rf /")).toBe("rm -rf /");
  });
});
