import { cleanTuiOutput, parseActiveTuiDialog } from "../services/session/tuiDialogParser";

const AGY_SWITCH_MODEL_SNAPSHOT = [
  ">",
  "____________________________________",
  "___________",
  "Switch Model",
  "",
  "  Search:",
  "  ______________________",
  "",
  "  Gemini Neon",
  "  Gemini Carbon",
  "  Gemini Helium",
  "  Gemini Hydrogen",
  "> Orchestrator       (current)",
  "  Claude Opus 5.5",
  "  Claude Sonnet 5.5",
  "",
  "▸ Planner    ◂ [Gemini Neon] ▸       high",
  "  Executor     Gemini Helium         high",
  "",
  "Keyboard: ↑/↓ Navigate  ←/→ Planner  tab Next Field",
  "  enter Select  esc Go Back",
  "",
  "         auto · Orchestrator · Gemini Neon · high",
];

describe("tuiDialogParser", () => {
  it("parses agy Switch Model dialog with models, cursor, current badge, and Orchestrator controls", () => {
    const dialog = parseActiveTuiDialog(AGY_SWITCH_MODEL_SNAPSHOT, "agy");
    expect(dialog).not.toBeNull();
    expect(dialog?.kind).toBe("model_picker");
    expect(dialog?.title).toBe("Switch Model");
    expect(dialog?.rawStartIndex).toBe(0);
    expect(dialog?.confirmSequence).toBe("\r");
    expect(dialog?.dismissSequence).toBe("\x1b");

    expect(dialog?.options).toHaveLength(7);
    expect(dialog?.options[0]).toEqual({
      label: "Gemini Neon",
      isCurrent: false,
      isHighlighted: false,
      sequences: ["\x1b[A", "\x1b[A", "\x1b[A", "\x1b[A", "\r"],
    });
    expect(dialog?.options[4]).toEqual({
      label: "Orchestrator",
      isCurrent: true,
      isHighlighted: true,
      sequences: ["\r"],
    });
    expect(dialog?.options[6]).toEqual({
      label: "Claude Sonnet 5.5",
      isCurrent: false,
      isHighlighted: false,
      sequences: ["\x1b[B", "\x1b[B", "\r"],
    });

    expect(dialog?.controls).toEqual([
      {
        id: "planner-model",
        label: "Planner",
        value: "Gemini Neon",
        focused: true,
        prevSequences: ["\x1b[D"],
        nextSequences: ["\x1b[C"],
      },
      {
        id: "planner-effort",
        label: "Planner Effort",
        value: "high",
        focused: false,
        prevSequences: ["\t", "\x1b[D"],
        nextSequences: ["\t", "\x1b[C"],
      },
      {
        id: "executor-model",
        label: "Executor",
        value: "Gemini Helium",
        focused: false,
        prevSequences: ["\t", "\t", "\x1b[D"],
        nextSequences: ["\t", "\t", "\x1b[C"],
      },
      {
        id: "executor-effort",
        label: "Executor Effort",
        value: "high",
        focused: false,
        prevSequences: ["\t", "\t", "\t", "\x1b[D"],
        nextSequences: ["\t", "\t", "\t", "\x1b[C"],
      },
    ]);
  });

  it("tracks bracketed effort focus in agy Orchestrator controls", () => {
    const effortFocused = AGY_SWITCH_MODEL_SNAPSHOT.map((line) =>
      line.includes("Planner") && line.includes("Gemini Neon")
        ? "▸ Planner     Gemini Neon       ◂ [high] ▸"
        : line,
    );
    const dialog = parseActiveTuiDialog(effortFocused, "agy");
    expect(dialog?.controls[0]).toMatchObject({
      id: "planner-model",
      value: "Gemini Neon",
      focused: false,
      prevSequences: ["\t", "\t", "\t", "\x1b[D"],
      nextSequences: ["\t", "\t", "\t", "\x1b[C"],
    });
    expect(dialog?.controls[1]).toMatchObject({
      id: "planner-effort",
      value: "high",
      focused: true,
      prevSequences: ["\x1b[D"],
      nextSequences: ["\x1b[C"],
    });
  });

  it("parses generic CLI pickers for claude/codex providers", () => {
    const claudePicker = [
      "──────────────────────────",
      "Select model",
      "❯ 1. Sonnet (current)",
      "  2. Opus",
      "  3. Haiku",
      "Enter to confirm · Esc to exit",
    ];
    const dialog = parseActiveTuiDialog(claudePicker, "claude");
    expect(dialog).toEqual({
      kind: "model_picker",
      title: "Select model",
      options: [
        { label: "1. Sonnet", isCurrent: true, isHighlighted: true, sequences: ["\r"] },
        { label: "2. Opus", isCurrent: false, isHighlighted: false, sequences: ["\x1b[B", "\r"] },
        {
          label: "3. Haiku",
          isCurrent: false,
          isHighlighted: false,
          sequences: ["\x1b[B", "\x1b[B", "\r"],
        },
      ],
      controls: [],
      rawStartIndex: 0,
      confirmSequence: "\r",
      dismissSequence: "\x1b",
    });
  });

  it("returns null for shell provider and normal agy output without an active dialog", () => {
    expect(parseActiveTuiDialog(AGY_SWITCH_MODEL_SNAPSHOT, "shell")).toBeNull();
    expect(
      parseActiveTuiDialog(["Antigravity CLI 1.6.3", "Working on your request..."], "agy"),
    ).toBeNull();
  });

  it("cleans TUI chrome on agy startup screen while preserving shell output", () => {
    const startup = [
      "  Antigravity CLI 1.6.3",
      "  user@example.com (Google AI Pro)",
      "  Orchestrator (Neon)",
      "  ~/Desktop/Projects/brogrammer-e2e-sandbox",
      "",
      "| Introducing Gemini Helium",
      "| The next evolution of Gemini models for efficient, fast tasks.",
      "| esc to dismiss",
      "____________________________________",
      "> Auto mode: edits & safe commands auto-approve...",
      "auto-approve...",
      "____________________________________",
      "? for shortcuts",
      "auto · Orchestrator",
    ].join("\n");

    expect(cleanTuiOutput(startup, "agy")).toBe(
      [
        "  Antigravity CLI 1.6.3",
        "  user@example.com (Google AI Pro)",
        "  Orchestrator (Neon)",
        "  ~/Desktop/Projects/brogrammer-e2e-sandbox",
        "",
        "| Introducing Gemini Helium",
        "| The next evolution of Gemini models for efficient, fast tasks.",
      ].join("\n"),
    );

    expect(cleanTuiOutput(startup, "shell")).toBe(startup);
  });
});
