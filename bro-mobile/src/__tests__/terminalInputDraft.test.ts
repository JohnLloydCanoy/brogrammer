import {
  applyTerminalInputChunk,
  buildTerminalReplacementPayload,
} from "../services/session/terminalInputDraft";

describe("terminalInputDraft service", () => {
  test("tracks printable typing, backspaces, and mid-sentence @ mentions", () => {
    let draft = "";
    draft = applyTerminalInputChunk(draft, "/");
    draft = applyTerminalInputChunk(draft, "pl");
    expect(draft).toBe("/pl");

    draft = applyTerminalInputChunk(draft, "\x7f");
    expect(draft).toBe("/p");

    draft = applyTerminalInputChunk(draft, "\b");
    expect(draft).toBe("/");

    draft = applyTerminalInputChunk(draft, "explain @chat");
    expect(draft).toBe("/explain @chat");
  });

  test("clears tracked draft on submit, tab, cancel, erase-line, or ANSI escape sequences", () => {
    for (const control of ["\r", "\n", "\t", "\x03", "\x04", "\x15", "\x17", "\x1b", "\x1b[A"]) {
      expect(applyTerminalInputChunk("/plan", control)).toBe("");
    }
    expect(applyTerminalInputChunk("/pl", "an\r")).toBe("");
  });

  test("builds minimal paste-only PTY replacements without pressing Enter", () => {
    expect(buildTerminalReplacementPayload("/pl", "/plan ")).toBe("an ");
    expect(buildTerminalReplacementPayload("/gar", "/the-gardener:gardener-plan ")).toBe(
      "\x7f\x7f\x7fthe-gardener:gardener-plan ",
    );
    expect(
      buildTerminalReplacementPayload("explain @chat", "explain @src/ChatScreen.tsx "),
    ).toBe("\x7f\x7f\x7f\x7fsrc/ChatScreen.tsx ");
    expect(buildTerminalReplacementPayload("/plan ", "/plan ")).toBe("");
    expect(buildTerminalReplacementPayload("/a", "/agent ").includes("\r")).toBe(false);
  });
});
