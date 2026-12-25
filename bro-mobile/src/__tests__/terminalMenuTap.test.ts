import {
  resolveTerminalMenuTap,
  type TerminalMenuRow,
} from "../services/session/terminalMenuTap";

function rows(lines: Array<string | [string, boolean]>): TerminalMenuRow[] {
  return lines.map((entry) =>
    typeof entry === "string" ? { text: entry, isWrapped: false } : { text: entry[0], isWrapped: entry[1] },
  );
}

describe("resolveTerminalMenuTap", () => {
  it("groups wrapped numbered cursor options and computes logical option deltas", () => {
    const screen = rows([
      "Question 1/4: How should missing files be handled?",
      "",
      "> 1. (Recommended) Recreate style.css and",
      "settings.js to match index.html and README.md",
      "  2. Keep only minimal stubs for style.css and",
      "settings.js",
      "  3. Leave them missing and strip their references",
      "from index.html",
      "  4. Write-in...",
      "",
      "↑/↓ Navigate · → Next · enter Select · esc Skip",
    ]);

    expect(resolveTerminalMenuTap(screen, 2)).toEqual({
      sequences: ["\r"],
      startRow: 2,
      endRow: 3,
    });
    expect(resolveTerminalMenuTap(screen, 3)).toEqual({
      sequences: ["\r"],
      startRow: 2,
      endRow: 3,
    });
    expect(resolveTerminalMenuTap(screen, 4)).toEqual({
      sequences: ["\x1b[B", "\r"],
      startRow: 4,
      endRow: 5,
    });
    expect(resolveTerminalMenuTap(screen, 5)).toEqual({
      sequences: ["\x1b[B", "\r"],
      startRow: 4,
      endRow: 5,
    });
    expect(resolveTerminalMenuTap(screen, 6)).toEqual({
      sequences: ["\x1b[B", "\x1b[B", "\r"],
      startRow: 6,
      endRow: 7,
    });
    expect(resolveTerminalMenuTap(screen, 7)).toEqual({
      sequences: ["\x1b[B", "\x1b[B", "\r"],
      startRow: 6,
      endRow: 7,
    });
    expect(resolveTerminalMenuTap(screen, 8)).toEqual({
      sequences: ["\x1b[B", "\x1b[B", "\x1b[B", "\r"],
      startRow: 8,
      endRow: 8,
    });
    // Footer and question header are not clickable options.
    expect(resolveTerminalMenuTap(screen, 10)).toBeNull();
    expect(resolveTerminalMenuTap(screen, 0)).toBeNull();
  });

  it("handles xterm soft-wrapped rows (isWrapped: true) in numbered cursor menus", () => {
    const screen = rows([
      "> 1. First long option",
      ["continued on next row", true],
      "  2. Second option",
      "  3. Third option",
    ]);

    expect(resolveTerminalMenuTap(screen, 1)).toEqual({
      sequences: ["\r"],
      startRow: 0,
      endRow: 1,
    });
    expect(resolveTerminalMenuTap(screen, 2)).toEqual({
      sequences: ["\x1b[B", "\r"],
      startRow: 2,
      endRow: 2,
    });
  });

  it("handles unwrapped cursor menus, tab-complete menus, and numbered-only lists", () => {
    const modelMenu = rows([
      "Switch Model",
      "  Gemini Neon",
      "> Gemini Helium",
      "  Orchestrator",
      "↑/↓ Navigate · enter Select · esc Cancel",
    ]);
    expect(resolveTerminalMenuTap(modelMenu, 1)).toEqual({
      sequences: ["\x1b[A", "\r"],
      startRow: 1,
      endRow: 1,
    });
    expect(resolveTerminalMenuTap(modelMenu, 3)).toEqual({
      sequences: ["\x1b[B", "\r"],
      startRow: 3,
      endRow: 3,
    });

    const slashMenu = rows([
      "> /plan",
      "  /theme",
      "↓ 12 more",
      "↑/↓ Navigate · enter Select · tab Complete",
    ]);
    expect(resolveTerminalMenuTap(slashMenu, 1)).toEqual({
      sequences: ["\x1b[B", "\t"],
      startRow: 1,
      endRow: 1,
    });
    expect(resolveTerminalMenuTap(slashMenu, 2)).toBeNull();

    const numberedOnly = rows([
      "1. Continue",
      "2. Abort",
    ]);
    expect(resolveTerminalMenuTap(numberedOnly, 1)).toEqual({
      sequences: ["2\r"],
      startRow: 1,
      endRow: 1,
    });

    const plainOutput = rows([
      "$ git status",
      "On branch working-branch",
    ]);
    expect(resolveTerminalMenuTap(plainOutput, 1)).toBeNull();
  });
});
