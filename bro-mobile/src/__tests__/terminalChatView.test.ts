import {
  detectQuickPrompt,
  extractInteractiveMenuOptions,
  extractUrlsFromText,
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
});
