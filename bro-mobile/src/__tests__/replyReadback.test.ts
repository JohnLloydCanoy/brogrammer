import {
  AUTO_READBACK_FALLBACK_MAX_CHARS,
  DEFAULT_FALLBACK_SUMMARY,
  buildDirectReadAloudText,
  buildFallbackSpokenSummary,
  buildReplyInputForSummary,
  buildTerminalTurnSummaryInput,
  speakCompletedEntry,
  speakCompletedTerminalTurn,
  stripForSpeech,
  summarizeCliReplyLocally,
  type LocalSummaryLlm,
  type ReplySummaryInput,
} from "../services/voice/replyReadback";
import type { EchoGuardedSpeaker } from "../services/voice/speechCue";

function makeEntry(overrides: Partial<ReplySummaryInput> = {}): ReplySummaryInput {
  return {
    mode: "agent",
    commandText: "run unit tests",
    segments: [{ stream: "agent", data: "All 12 tests passed cleanly." }],
    editSummary: undefined,
    planDocument: undefined,
    exitCode: 0,
    error: undefined,
    ...overrides,
  };
}

describe("replyReadback", () => {
  it("strips code fences, markdown, and file paths for natural speech", () => {
    const raw =
      "## Summary\nUpdated `/src/services/replyReadback.ts` with [details](https://example.com).\n```ts\nconst x = 1;\n```";
    expect(stripForSpeech(raw)).toBe("Summary Updated with details.");
  });

  it("builds deterministic fallback summaries and strips [tool] lines", () => {
    const entry = makeEntry({
      segments: [
        {
          stream: "agent",
          data: "[tool] read_file src/app.ts\nUpdated the parser and verified all tests pass.",
        },
      ],
    });
    expect(buildReplyInputForSummary(entry)).not.toContain("[tool]");
    expect(buildDirectReadAloudText(entry)).toBe(
      "Updated the parser and verified all tests pass.",
    );

    const longText = "word ".repeat(200);
    const shortFallback = buildDirectReadAloudText(
      makeEntry({ segments: [{ stream: "agent", data: longText }] }),
      AUTO_READBACK_FALLBACK_MAX_CHARS,
    );
    expect(shortFallback.length).toBeLessThanOrEqual(AUTO_READBACK_FALLBACK_MAX_CHARS + 3);
    expect(shortFallback.endsWith("...")).toBe(true);

    expect(buildFallbackSpokenSummary(makeEntry({ segments: [] }))).toBe(
      DEFAULT_FALLBACK_SUMMARY,
    );
  });

  it("uses local llama.rn when ready and falls back when unloaded or failing", async () => {
    const entry = makeEntry();
    const readyLlm: LocalSummaryLlm = {
      getStatus: () => "ready",
      complete: jest.fn(async () => "All twelve tests passed."),
    };
    await expect(summarizeCliReplyLocally(entry, readyLlm)).resolves.toEqual({
      text: "All twelve tests passed.",
      source: "local_llm",
    });

    const unloadedLlm: LocalSummaryLlm = {
      getStatus: () => "unloaded",
      complete: jest.fn(async () => "should not be called"),
    };
    const fallbackUnloaded = await summarizeCliReplyLocally(entry, unloadedLlm);
    expect(fallbackUnloaded.source).toBe("fallback");
    expect(unloadedLlm.complete).not.toHaveBeenCalled();

    const failingLlm: LocalSummaryLlm = {
      getStatus: () => "ready",
      complete: jest.fn(async () => {
        throw new Error("Context busy");
      }),
    };
    const fallbackError = await summarizeCliReplyLocally(entry, failingLlm);
    expect(fallbackError).toEqual({
      text: "All 12 tests passed cleanly.",
      source: "fallback",
    });
  });

  it("speaks completed entries only when spokenReadback is enabled and unmuted", async () => {
    const speak = jest.fn(async () => undefined);
    const speaker: Pick<EchoGuardedSpeaker, "isMuted" | "speak"> = {
      isMuted: false,
      speak,
    };

    const disabled = await speakCompletedEntry({
      entry: makeEntry(),
      spokenReadback: false,
      speaker,
    });
    expect(disabled).toBeNull();
    expect(speak).not.toHaveBeenCalled();

    const spoken = await speakCompletedEntry({
      entry: makeEntry(),
      spokenReadback: true,
      speaker,
    });
    expect(spoken?.source).toBe("fallback");
    expect(speak).toHaveBeenCalledWith("All 12 tests passed cleanly.");
  });

  it("converts completed PTY turns and skips loading/startup/empty blocks", async () => {
    expect(
      buildTerminalTurnSummaryInput(
        { id: "t1", input: "hi", output: null },
        "agy",
      ),
    ).toBeNull();
    expect(
      buildTerminalTurnSummaryInput(
        { id: "t2", input: "hi", output: { kind: "loading", activity: "Thinking" } },
        "agy",
      ),
    ).toBeNull();
    expect(
      buildTerminalTurnSummaryInput(
        { id: "t3", input: "", output: { kind: "startup", text: "Welcome" } },
        "agy",
      ),
    ).toBeNull();
    expect(
      buildTerminalTurnSummaryInput(
        { id: "t4", input: "ls", output: { kind: "output", format: "plain", text: "   " } },
        "shell",
      ),
    ).toBeNull();

    const mapped = buildTerminalTurnSummaryInput(
      {
        id: "t5",
        input: "run tests",
        output: { kind: "output", format: "markdown", text: "All tests passed." },
      },
      "agy",
    );
    expect(mapped).toMatchObject({
      mode: "agent",
      commandText: "run tests",
      segments: [{ stream: "agent", data: "All tests passed." }],
    });

    const fallbackMapped = buildTerminalTurnSummaryInput(
      {
        id: "t6",
        input: "status",
        output: { kind: "raw_fallback", text: "Timed out." },
      },
      "shell",
    );
    expect(fallbackMapped?.mode).toBe("shell");

    const speak = jest.fn(async () => undefined);
    const result = await speakCompletedTerminalTurn({
      turn: {
        id: "t5",
        input: "run tests",
        output: { kind: "output", format: "markdown", text: "All tests passed." },
      },
      provider: "agy",
      spokenReadback: true,
      speaker: { isMuted: false, speak },
    });
    expect(result?.text).toBe("All tests passed.");
    expect(speak).toHaveBeenCalledWith("All tests passed.");

    const bargeSpeak = jest.fn(async () => undefined);
    await speakCompletedTerminalTurn({
      turn: {
        id: "t7",
        input: "run tests",
        output: { kind: "output", format: "markdown", text: "Server is up." },
      },
      provider: "agy",
      spokenReadback: true,
      allowBargeIn: true,
      speaker: { isMuted: false, speak: bargeSpeak },
    });
    expect(bargeSpeak).toHaveBeenCalledWith("Server is up.", { allowBargeIn: true });
  });
});
