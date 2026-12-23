import {
  detectQuickPrompt,
  extractInteractiveMenuOptions,
  extractUrlsFromText,
  isBarePromptLine,
  resolveNextTurnStartLine,
  shouldAutoSwitchToTerminalOnAlternate,
  shouldForwardTerminalResize,
  sliceTurnOutput,
  type TerminalScreenSnapshot,
} from "../services/session/terminalChatView";

function makeSnapshot(lines: string[], baseLine = 0): TerminalScreenSnapshot {
  return {
    bufferType: "normal",
    baseLine,
    lines,
    totalLines: baseLine + lines.length,
  };
}

describe("terminalChatView helpers", () => {
  it("slices turn output, removes echoed command and trailing bare prompt", () => {
    const snap = makeSnapshot([
      "> git status",
      "On branch main",
      "modified: src/App.tsx",
      "",
      "> ",
    ]);
    expect(sliceTurnOutput(snap, 0, 5, "git status")).toBe(
      "On branch main\nmodified: src/App.tsx",
    );

    // Works with non-zero baseLine when scrollback window shifted.
    const shifted = makeSnapshot(
      ["PS C:\\repo> npm test", "PASS all tests", "brogrammer> "],
      100,
    );
    expect(sliceTurnOutput(shifted, 100, 103, "npm test")).toBe("PASS all tests");

    // Preserves real output lines that do not match the echoed prompt.
    const plain = makeSnapshot(["line 1", "line 2"]);
    expect(sliceTurnOutput(plain, 0, 2, "other")).toBe("line 1\nline 2");
  });

  it("extracts cursor-marked and numbered interactive menu options", () => {
    const cursorMenu = [
      "Allow Bash tool?",
      "❯ 1. Yes",
      "  2. No",
      "  3. Always allow",
      "esc to go back",
    ];
    expect(extractInteractiveMenuOptions(cursorMenu)).toEqual([
      { label: "1. Yes", sequences: ["\r"], selected: true },
      { label: "2. No", sequences: ["\x1b[B", "\r"], selected: false },
      { label: "3. Always allow", sequences: ["\x1b[B", "\x1b[B", "\r"], selected: false },
    ]);

    const numberedMenu = [
      "Select template:",
      "1. Default",
      "2. Minimal",
    ];
    expect(extractInteractiveMenuOptions(numberedMenu)).toEqual([
      { label: "1. Default", sequences: ["1\r"], selected: false },
      { label: "2. Minimal", sequences: ["2\r"], selected: false },
    ]);

    // Ignores single options and oversized lists (>8).
    expect(extractInteractiveMenuOptions(["1. Only one"])).toEqual([]);
    const tooMany = Array.from({ length: 9 }, (_, i) => `${i + 1}. Option ${i + 1}`);
    expect(extractInteractiveMenuOptions(tooMany)).toEqual([]);
  });

  it("detects quick yes/no and enter prompts unless a menu is active", () => {
    expect(detectQuickPrompt(["Delete branch? [y/N]"])).toEqual({
      kind: "yes_no",
      promptLine: "Delete branch? [y/N]",
    });
    expect(detectQuickPrompt(["Overwrite file (y/n)"])?.kind).toBe("yes_no");
    expect(detectQuickPrompt(["Continue?"])?.kind).toBe("yes_no");
    expect(detectQuickPrompt(["Press Enter to continue..."])?.kind).toBe("enter");
    expect(detectQuickPrompt(["Normal output line"])).toBeNull();

    // Suppress quick prompt when an interactive menu is detected.
    expect(detectQuickPrompt(["Continue?", "1. Yes", "2. No"])).toBeNull();
  });

  it("extracts deduplicated normalized URLs in order", () => {
    const text =
      "Local: http://localhost:3000, Docs: (https://example.com/a_(b)). Again http://localhost:3000";
    expect(extractUrlsFromText(text)).toEqual([
      "http://localhost:3000",
      "https://example.com/a_(b)",
    ]);
    expect(extractUrlsFromText("javascript:alert(1) no links here")).toEqual([]);
  });

  it("recognizes bare prompts and rejects non-prompt lines", () => {
    expect(isBarePromptLine(">")).toBe(true);
    expect(isBarePromptLine("> >")).toBe(true);
    expect(isBarePromptLine("PS C:\\My App>")).toBe(true);
    expect(isBarePromptLine("(venv) PS C:\\repo>")).toBe(true);
    expect(isBarePromptLine("user@host:~$")).toBe(true);
    expect(isBarePromptLine("❯")).toBe(true);

    expect(isBarePromptLine("<div>")).toBe(false);
    expect(isBarePromptLine("foo ->")).toBe(false);
    expect(isBarePromptLine("const f = () =>")).toBe(false);
    expect(isBarePromptLine("Total cost: 5$")).toBe(false);
  });

  it("resolves next turn startLine across padded, banner, multi-turn, and non-prompt snapshots", () => {
    expect(resolveNextTurnStartLine(undefined)).toBe(0);

    // Fresh terminal snapshot with padded blank viewport rows anchors at the bare prompt line.
    const freshSnap = makeSnapshot(["> ", "", "", ""]);
    const firstStart = resolveNextTurnStartLine(freshSnap);
    expect(firstStart).toBe(0);

    const afterGitStatus = makeSnapshot(["> git status", "On branch main", "> >"]);
    expect(sliceTurnOutput(afterGitStatus, 0, firstStart)).toBe("");
    expect(sliceTurnOutput(afterGitStatus, firstStart, afterGitStatus.totalLines, "git status")).toBe(
      "On branch main",
    );

    // Banner stays in leadingOutput; new command output starts on the prompt line.
    const bannerSnap = makeSnapshot(["Windows PowerShell", "", "PS C:\\My App> ", "", ""]);
    expect(resolveNextTurnStartLine(bannerSnap)).toBe(2);

    // Multi-turn snapshot with trailing doubled prompt anchors at the prompt line.
    const multiSnap = makeSnapshot(["> git status", "On branch main", "> >", "", ""]);
    expect(resolveNextTurnStartLine(multiSnap)).toBe(2);

    // Non-prompt trailing line advances past that line (respecting non-zero baseLine).
    const nonPromptSnap = makeSnapshot(["Server listening", "", ""], 50);
    expect(resolveNextTurnStartLine(nonPromptSnap)).toBe(51);
  });

  it("strips stacked leading and trailing bare prompts and hides prompt-only output", () => {
    const stacked = makeSnapshot([
      ">",
      ">",
      "> git branch",
      "  main",
      "* working-branch",
      ">",
      "",
      ">",
      ">",
      ">",
    ]);
    expect(sliceTurnOutput(stacked, 0, stacked.totalLines, "git branch")).toBe(
      "  main\n* working-branch",
    );

    const promptOnly = makeSnapshot([">", "", ">", "  ", ">"]);
    expect(sliceTurnOutput(promptOnly, 0, promptOnly.totalLines)).toBe("");
  });

  it("suppresses false menus on normal shell output and echoed commands while preserving real menus", () => {
    expect(
      extractInteractiveMenuOptions([
        "> git branch",
        "  main",
        "* working-branch",
        ">",
        ">",
        ">",
        ">",
      ]),
    ).toEqual([]);

    expect(
      extractInteractiveMenuOptions(
        ["> git branch", "  main", "* working-branch"],
        "git branch",
      ),
    ).toEqual([]);

    expect(
      extractInteractiveMenuOptions(
        ["Select branch:", "> main", "  dev"],
        "branch-picker",
      ),
    ).toEqual([
      { label: "main", sequences: ["\r"], selected: true },
      { label: "dev", sequences: ["\x1b[B", "\r"], selected: false },
    ]);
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
});
