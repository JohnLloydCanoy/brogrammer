import { HOME_THEMES, resolveProviderColor } from "../constants/homeThemes";
import {
  MAX_TAB_BUFFER_CHARS,
  MAX_TERMINAL_TABS,
  QUICK_KEYS,
  TERMINAL_AUTO_REPLY_RE,
  TERMINAL_REPLAY_REPLY_RE,
  appendTerminalOutput,
  applyTerminalClosed,
  applyTerminalExited,
  applyTerminalList,
  applyTerminalProviderChanged,
  applyTerminalResize,
  clearTerminalBuffer,
  createInitialTerminalTabsState,
  createTerminalBufferStore,
  formatTerminalTabLabel,
  isSuppressedTerminalReply,
  replaceTerminalOutput,
  resolveTerminalMenuTap,
  type TerminalBufferEvent,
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

    // Adding a tab preserves activeTabId by default, and switches when selectNewest is true.
    const t3 = makeTab({ tab_id: "tab-3", provider: "shell" });
    expect(applyTerminalList(state, [t1, t2, t3]).activeTabId).toBe("tab-1");
    const withNewActive = applyTerminalList(state, [t1, t2, t3], { selectNewest: true });
    expect(withNewActive.activeTabId).toBe("tab-3");
    expect(applyTerminalList(withNewActive, [t1, t2, t3], { selectNewest: true }).activeTabId).toBe(
      "tab-3",
    );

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

    // Replace overwrites instead of appending, caps at MAX_TAB_BUFFER_CHARS, and keeps ref when equal.
    const seeded = replaceTerminalOutput({}, "tab-1", "hello\n");
    expect(seeded["tab-1"]).toBe("hello\n");
    const replaced = replaceTerminalOutput(seeded, "tab-1", "world\n");
    expect(replaced["tab-1"]).toBe("world\n");
    expect(replaceTerminalOutput(replaced, "tab-1", "world\n")).toBe(replaced);
    const capped = replaceTerminalOutput(
      replaced,
      "tab-1",
      "X".repeat(10) + "Y".repeat(MAX_TAB_BUFFER_CHARS),
    );
    expect(capped["tab-1"]).toHaveLength(MAX_TAB_BUFFER_CHARS);
    expect(capped["tab-1"].startsWith("Y")).toBe(true);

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

  it("suppresses xterm auto-replies always and DSR/CPR only during replay", () => {
    const alwaysSuppressed = [
      "\x1b[?1;2c",
      "\x1b[?62;1;2;6;7;8;9c",
      "\x1b[>0;276;0c",
      "\x1b[?2004;1$y",
      "\x1b[4;2$y",
      "\x1bP!|00000000\x1b\\",
      "\x1bP>|xterm.js(6.0.0)\x1b\\",
      "\x1b]11;rgb:0b0b/1313/2b2b\x1b\\",
      "\x1b]10;rgb:ffff/ffff/ffff\x07",
    ];
    for (const seq of alwaysSuppressed) {
      expect(isSuppressedTerminalReply(seq, false)).toBe(true);
      expect(isSuppressedTerminalReply(seq, true)).toBe(true);
    }

    const replayOnlySuppressed = ["\x1b[0n", "\x1b[24;1R", "\x1b[?12;34R"];
    for (const seq of replayOnlySuppressed) {
      expect(isSuppressedTerminalReply(seq, true)).toBe(true);
      expect(isSuppressedTerminalReply(seq, false)).toBe(false);
    }

    const neverSuppressed = [
      "claude",
      "[?1;2c",
      "\r",
      "\x03",
      "\x1b",
      "\x1b[A",
      "\x1b[B",
      "\x1b[C",
      "\x1b[D",
      "\x1b[H",
      "\x1b[F",
      "\x1b[3~",
      "\x1b[200~ls\x1b[201~",
    ];
    for (const seq of neverSuppressed) {
      expect(isSuppressedTerminalReply(seq, false)).toBe(false);
      expect(isSuppressedTerminalReply(seq, true)).toBe(false);
    }

    const injectedAuto = new RegExp(JSON.parse(JSON.stringify(TERMINAL_AUTO_REPLY_RE.source)));
    const injectedReplay = new RegExp(JSON.parse(JSON.stringify(TERMINAL_REPLAY_REPLY_RE.source)));
    expect(injectedAuto.test("\x1b[?1;2c")).toBe(true);
    expect(injectedAuto.test("\x1b]11;rgb:0b0b/1313/2b2b\x1b\\")).toBe(true);
    expect(injectedAuto.test("\x1b[A")).toBe(false);
    expect(injectedReplay.test("\x1b[24;1R")).toBe(true);
    expect(injectedReplay.test("\x1b[0n")).toBe(true);
    expect(injectedReplay.test("\x1b[3~")).toBe(false);
  });

  it("manages mutable buffer store appends, wraps, replaces, clears, pruning, and listeners", () => {
    const store = createTerminalBufferStore(10);
    const events: TerminalBufferEvent[] = [];
    const unsubscribe = store.subscribe("tab-1", (ev) => events.push(ev));

    store.append("tab-1", "123456");
    store.append("tab-1", "7890abcd"); // wraps to 10 chars while generation stays 0
    expect(store.getSnapshot("tab-1")).toEqual({
      text: "567890abcd",
      generation: 0,
      totalAppended: 14,
    });
    expect(store.getText("tab-1")).toBe("567890abcd");
    expect(events).toEqual([
      { kind: "append", data: "123456", generation: 0, totalAppended: 6 },
      { kind: "append", data: "7890abcd", generation: 0, totalAppended: 14 },
    ]);

    // Replacing with identical text is a no-op.
    store.replace("tab-1", "567890abcd");
    expect(store.getSnapshot("tab-1").generation).toBe(0);

    // Replace bumps generation and resets totalAppended.
    store.replace("tab-1", "0123456789XYZ");
    expect(store.getSnapshot("tab-1")).toEqual({
      text: "3456789XYZ",
      generation: 1,
      totalAppended: 10,
    });

    store.clear("tab-1");
    expect(store.getSnapshot("tab-1")).toEqual({
      text: "",
      generation: 2,
      totalAppended: 0,
    });

    unsubscribe();
    store.append("tab-1", "after");
    expect(events).toHaveLength(4);

    store.append("tab-2", "keep");
    store.prune(new Set(["tab-2"]));
    expect(store.getText("tab-1")).toBe("");
    expect(store.getText("tab-2")).toBe("keep");

    store.remove("tab-2");
    expect(store.getText("tab-2")).toBe("");

    store.append("tab-3", "x");
    store.clearAll();
    expect(store.getText("tab-3")).toBe("");
  });

  it("formats compact tab labels and numbers only duplicate providers", () => {
    const shell1 = makeTab({ tab_id: "s1", provider: "shell" });
    const shell2 = makeTab({ tab_id: "s2", provider: "shell" });
    const agy1 = makeTab({ tab_id: "a1", provider: "agy" });
    const claude1 = makeTab({ tab_id: "c1", provider: "claude" });
    const codex1 = makeTab({ tab_id: "x1", provider: "codex" });

    const single = [shell1, agy1, claude1, codex1];
    expect(single.map((t) => formatTerminalTabLabel(t, single))).toEqual([
      "Shell",
      "AGY",
      "Claude",
      "Codex",
    ]);

    const mixed = [shell1, agy1, shell2, codex1];
    expect(mixed.map((t) => formatTerminalTabLabel(t, mixed))).toEqual([
      "Shell 1",
      "AGY",
      "Shell 2",
      "Codex",
    ]);
  });

  it("maps terminal providers and chatDockBg cleanly for both themes", () => {
    expect(HOME_THEMES.inkGrid.chatDockBg).toBe("rgba(17, 17, 17, 0.94)");
    expect(HOME_THEMES.kongGrid.chatDockBg).toBe("rgba(11, 12, 11, 0.94)");

    expect(resolveProviderColor("agy", HOME_THEMES.inkGrid)).toBe("#818CF8");
    expect(resolveProviderColor("claude", HOME_THEMES.inkGrid)).toBe("#F5B73B");
    expect(resolveProviderColor("codex", HOME_THEMES.inkGrid)).toBe("#22C55E");
    expect(resolveProviderColor("shell", HOME_THEMES.inkGrid)).toBe("#60A5FA");

    expect(resolveProviderColor("agy", HOME_THEMES.kongGrid)).toBe("#818CF8");
    expect(resolveProviderColor("claude", HOME_THEMES.kongGrid)).toBe("#F5B73B");
    expect(resolveProviderColor("codex", HOME_THEMES.kongGrid)).toBe("#9CF55B");
    expect(resolveProviderColor("shell", HOME_THEMES.kongGrid)).toBe("#5CE1E6");
  });
});
