import {
  cleanAiReplyMarkdown,
  cleanStartupBanner,
  extractAiCliTranscript,
  findTuiTranscriptEnd,
  isCliLaunchPrompt,
} from "../services/session/aiTranscriptParser";
import { parsePlanMarkdown } from "../services/session/planMarkdown";
import type {
  TerminalChatTurn,
  TerminalScreenSnapshot,
} from "../services/session/terminalChatView";

function makeTurn(
  id: string,
  prompt: string,
  extra?: Partial<Pick<TerminalChatTurn, "frozenOutput" | "frozenThoughtMeta">>,
): TerminalChatTurn {
  return { id, prompt, startLine: 0, sentAt: 1, ...extra };
}

function makeSnapshot(lines: string[], styledLines?: string[]): TerminalScreenSnapshot {
  return {
    bufferType: "normal",
    baseLine: 0,
    lines,
    styledLines,
    totalLines: lines.length,
  };
}

describe("aiTranscriptParser", () => {
  it("identifies CLI launcher prompts", () => {
    expect(isCliLaunchPrompt("agy", "agy")).toBe(true);
    expect(isCliLaunchPrompt("antigravity --resume", "agy")).toBe(true);
    expect(isCliLaunchPrompt("claude", "claude")).toBe(true);
    expect(isCliLaunchPrompt("agy", "shell")).toBe(false);
    expect(isCliLaunchPrompt("git status", "agy")).toBe(false);
  });

  it("finds transcript end above persistent TUI footer", () => {
    const lines = [
      "Antigravity CLI 1.6.3",
      "> how are you",
      "I am doing great!",
      "____________________________________",
      "> Auto mode: edits & safe commands auto-approve...",
      "auto-approve...",
      "____________________________________",
      "? for shortcuts",
      "auto · Orchestrator",
    ];
    expect(findTuiTranscriptEnd(lines, "agy")).toBe(3);
    expect(findTuiTranscriptEnd(lines, "shell")).toBe(lines.length);
  });

  it("handles screen clear, pre-launch shell turn, compact startup card, and short reply without cutouts", () => {
    const turns = [
      makeTurn("t1", "git status", { frozenOutput: "On branch main\nnothing to commit" }),
      makeTurn("t2", "agy"),
      makeTurn("t3", "how are you"),
    ];
    const snap = makeSnapshot([
      "  Antigravity CLI 1.6.3",
      "  Orchestrator (Neon)",
      "  ~/Desktop/Projects/brogrammer-e2e-sandbox",
      "| esc to dismiss",
      "____________________________________",
      "> how are you",
      "  I'm doing great! Ready to help.",
      "____________________________________",
      "> Auto mode: edits & safe commands auto-approve...",
      "____________________________________",
      "? for shortcuts",
      "auto · Orchestrator",
    ]);

    const result = extractAiCliTranscript(snap, turns, "agy");
    expect(result.leadingStartupText).toBe("");
    expect(result.turns[0]).toMatchObject({
      isPreLaunchShell: true,
      markdown: "On branch main\nnothing to commit",
    });
    expect(result.turns[1]).toMatchObject({
      isStartupCard: true,
      markdown:
        "  Antigravity CLI 1.6.3\n  Orchestrator (Neon)\n  ~/Desktop/Projects/brogrammer-e2e-sandbox",
    });
    expect(result.turns[2]).toMatchObject({
      isStartupCard: false,
      isPreLaunchShell: false,
      matchedInSnapshot: true,
      markdown: "I'm doing great! Ready to help.",
      thoughtMeta: null,
    });
  });

  it("unwraps soft-wrapped prose and extracts thought metadata cleanly", () => {
    const cleaned = cleanAiReplyMarkdown(
      [
        "▸ Thought for 5s, 348 tokens",
        "",
        "  I am Gemini Carbon, running at medium",
        "  reasoning",
        "  effort.",
        "  Clear search",
        "  low  medium  high  xhigh",
      ],
      "agy",
    );
    expect(cleaned).toEqual({
      markdown: "I am Gemini Carbon, running at medium reasoning effort.",
      thoughtMeta: "Thought for 5s, 348 tokens",
      activityStatus: null,
      isWorking: false,
    });
  });

  it("matches repeated /model prompts sequentially and strips slash-command prefixes", () => {
    const turns = [makeTurn("t1", "/model"), makeTurn("t2", "/model")];
    const snap = makeSnapshot([
      "> /model────────────────────────────────",
      "  └ Model set to Gemini Neon (High)",
      "> /model",
      "  └ Model set to Orchestrator: Gemini Neon (High)",
      "    plans, Gemini Helium (High) executes",
      "____________________________________",
      "? for shortcuts",
    ]);

    const result = extractAiCliTranscript(snap, turns, "agy");
    expect(result.turns[0].markdown).toBe("Model set to Gemini Neon (High)");
    expect(result.turns[1].markdown).toBe(
      "Model set to Orchestrator: Gemini Neon (High) plans, Gemini Helium (High) executes",
    );
  });

  it("preserves bold and italic styledLines through cleanAiReplyMarkdown into parsePlanMarkdown", () => {
    const plain = [
      "> what is the model I am using now",
      "  I am Gemini Neon, running at high effort.",
      "? for shortcuts",
    ];
    const styled = [
      "> what is the model I am using now",
      "  I am **Gemini Neon**, running at *high* effort.",
      "? for shortcuts",
    ];
    const result = extractAiCliTranscript(makeSnapshot(plain, styled), [
      makeTurn("t1", "what is the model I am using now"),
    ], "agy");

    const blocks = parsePlanMarkdown(result.turns[0].markdown);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].type).toBe("paragraph");
    if (blocks[0].type === "paragraph") {
      expect(blocks[0].spans).toContainEqual({ type: "bold", text: "Gemini Neon" });
      expect(blocks[0].spans).toContainEqual({ type: "italic", text: "high" });
    }
  });

  it("falls back to frozenOutput/frozenThoughtMeta for scrolled-off turns and respects activeDialogStart", () => {
    const turns = [
      makeTurn("old", "first question", {
        frozenOutput: "Cached first answer",
        frozenThoughtMeta: "Thought for 2s",
      }),
      makeTurn("cur", "second question"),
    ];
    const snap = makeSnapshot([
      "> second question",
      "  Fresh second answer",
      "Switch Model",
      "  Gemini Neon",
    ]);

    const result = extractAiCliTranscript(snap, turns, "agy", 2);
    expect(result.turns[0]).toMatchObject({
      matchedInSnapshot: false,
      markdown: "Cached first answer",
      thoughtMeta: "Thought for 2s",
    });
    expect(result.turns[1]).toMatchObject({
      matchedInSnapshot: true,
      markdown: "Fresh second answer",
    });
    expect(cleanStartupBanner(["Antigravity CLI 1.6.3", "________", "? for shortcuts"])).toBe(
      "Antigravity CLI 1.6.3",
    );
  });

  it("extracts live tool activity into isLoading state without leaking Tip or esc to cancel", () => {
    const turns = [makeTurn("t1", "is the Project broken")];
    const snap1 = makeSnapshot([
      "> is the Project broken",
      "Explored 4 files (index.html, settings.js,",
      "s...)",
      "○ Running (Get-ChildItem...) (ctrl+o to expand)",
      "⡇ Running command... 2s",
      "Tip: Press ctrl+g to open an external editor for",
      "your prompt",
      "esc to cancel        auto · Gemini Helium ·",
      "medium",
    ]);
    const res1 = extractAiCliTranscript(snap1, turns, "agy");
    expect(res1.turns[0]).toMatchObject({
      markdown: "",
      isLoading: true,
      activityStatus: "Running command...",
    });

    const snap2 = makeSnapshot([
      "> is the Project broken",
      "Explored 4 files (index...) (ctrl+o to expand)",
      "⡇ Reading file...",
      "Tip: Press ctrl+g to open an external editor for",
      "esc to cancel        auto · Gemini Helium · medium",
    ]);
    const res2 = extractAiCliTranscript(snap2, turns, "agy");
    expect(res2.turns[0]).toMatchObject({
      markdown: "",
      isLoading: true,
      activityStatus: "Reading file...",
    });
  });

  it("hides explored activity once the final AI reply arrives", () => {
    const turns = [makeTurn("t1", "is the Project broken")];
    const plain = [
      "> is the Project broken",
      "Explored 4 files (index.html, settings.js)",
      "▸ Thought for 4s, 210 tokens",
      "No, the project builds cleanly with zero errors.",
      "____________________________________",
      "? for shortcuts",
    ];
    const styled = [
      "> is the Project broken",
      "**Explored** 4 files (index.html, settings.js)",
      "▸ Thought for 4s, 210 tokens",
      "No, the project builds cleanly with **zero errors**.",
      "____________________________________",
      "? for shortcuts",
    ];
    const res = extractAiCliTranscript(makeSnapshot(plain, styled), turns, "agy");
    expect(res.turns[0]).toMatchObject({
      markdown: "No, the project builds cleanly with **zero errors**.",
      thoughtMeta: "Thought for 4s, 210 tokens",
      isLoading: false,
    });
  });
});
