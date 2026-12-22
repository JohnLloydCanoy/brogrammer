import {
  canRetryEntry,
  formatEmptyFeedGreeting,
  formatThinkingElapsed,
  isNearBottom,
  shouldShowExitCode,
} from "../services/ui/feedHelpers";

describe("feedHelpers", () => {
  it("formats Gemini-style empty feed greeting with or without displayName", () => {
    expect(formatEmptyFeedGreeting("Alex")).toBe("Ask away, Alex!");
    expect(formatEmptyFeedGreeting("  Sam  ")).toBe("Ask away, Sam!");
    expect(formatEmptyFeedGreeting("   ")).toBe("Ask away!");
    expect(formatEmptyFeedGreeting()).toBe("Ask away!");
  });

  it("hides exitCode=0 noise on Agent turns while keeping Shell and failures visible", () => {
    expect(shouldShowExitCode({ mode: "agent", exitCode: 0 })).toBe(false);
    expect(shouldShowExitCode({ mode: "agent", exitCode: 1 })).toBe(true);
    expect(shouldShowExitCode({ mode: "agent" })).toBe(false);
    expect(shouldShowExitCode({ mode: "shell", exitCode: 0 })).toBe(false);
    expect(shouldShowExitCode({ mode: "shell", exitCode: 127 })).toBe(true);
    expect(shouldShowExitCode({ mode: "agent", exitCode: 1, localSystem: true })).toBe(false);
  });

  it("detects near-bottom scroll position within threshold", () => {
    expect(isNearBottom({ contentOffsetY: 0, layoutHeight: 600, contentHeight: 400 })).toBe(true);
    expect(isNearBottom({ contentOffsetY: 550, layoutHeight: 600, contentHeight: 1200 })).toBe(true);
    expect(isNearBottom({ contentOffsetY: 300, layoutHeight: 600, contentHeight: 1200 })).toBe(false);
  });

  it("enables Retry only for completed non-system failed entries when idle", () => {
    expect(canRetryEntry({ running: false, error: "timed out" }, false)).toBe(true);
    expect(canRetryEntry({ running: false, exitCode: 1 }, false)).toBe(true);
    expect(canRetryEntry({ running: false, exitCode: 0 }, false)).toBe(false);
    expect(canRetryEntry({ running: true, error: "x" }, false)).toBe(false);
    expect(canRetryEntry({ running: false, error: "x" }, true)).toBe(false);
    expect(canRetryEntry({ running: false, error: "x", localSystem: true }, false)).toBe(false);
  });

  it("formats live thinking elapsed seconds cleanly", () => {
    expect(formatThinkingElapsed(1000, 1400)).toBe("Thinking...");
    expect(formatThinkingElapsed(1000, 2000)).toBe("Thinking... 1s");
    expect(formatThinkingElapsed(1000, 13_500)).toBe("Thinking... 12s");
    expect(formatThinkingElapsed(1000, 1400, "read_file")).toBe("Thinking... · read_file");
    expect(formatThinkingElapsed(1000, 6000, "read_file")).toBe("Thinking... 5s · read_file");
  });
});
