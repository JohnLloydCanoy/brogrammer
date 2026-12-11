import {
  MAX_AGENT_COMMAND_CHARS,
  MAX_SHELL_COMMAND_CHARS,
  getMaxCommandChars,
  hasBalancedQuotes,
  hasEmptyPipeChain,
  replaceTrailingToken,
  sanitizeAgentInput,
  suggestContextFiles,
  validateCommand,
} from "../services/validation";

describe("mode-aware command validation", () => {
  it("enforces non-empty and mode-specific limits (500 shell / 4000 agent)", () => {
    expect(getMaxCommandChars("shell")).toBe(MAX_SHELL_COMMAND_CHARS);
    expect(getMaxCommandChars("agent")).toBe(MAX_AGENT_COMMAND_CHARS);
    expect(MAX_SHELL_COMMAND_CHARS).toBe(500);
    expect(MAX_AGENT_COMMAND_CHARS).toBe(4000);

    expect(validateCommand("   ", "shell").valid).toBe(false);
    expect(validateCommand("   ", "agent").valid).toBe(false);

    const exact500 = "a".repeat(MAX_SHELL_COMMAND_CHARS);
    const over500 = "a".repeat(MAX_SHELL_COMMAND_CHARS + 1);
    const exact4000 = "a".repeat(MAX_AGENT_COMMAND_CHARS);
    const over4000 = "a".repeat(MAX_AGENT_COMMAND_CHARS + 1);

    expect(validateCommand(exact500, "shell").valid).toBe(true);
    expect(validateCommand(over500, "shell").valid).toBe(false);
    expect(validateCommand(over500, "agent").valid).toBe(true);
    expect(validateCommand(exact4000, "agent").valid).toBe(true);
    expect(validateCommand(over4000, "agent").valid).toBe(false);
  });

  it("checks balanced quotes and empty pipe chains in Shell Mode", () => {
    expect(hasBalancedQuotes('echo "hello world"')).toBe(true);
    expect(hasBalancedQuotes('echo "escaped \\"quote\\""')).toBe(true);
    expect(hasBalancedQuotes("echo 'unclosed")).toBe(false);
    expect(hasBalancedQuotes('echo "unclosed')).toBe(false);

    expect(hasEmptyPipeChain("git log | head -n 5")).toBe(false);
    expect(hasEmptyPipeChain("pytest || echo failed")).toBe(false);
    expect(hasEmptyPipeChain("| ls")).toBe(true);
    expect(hasEmptyPipeChain("ls |")).toBe(true);
    expect(hasEmptyPipeChain("ls |  | grep foo")).toBe(true);

    expect(validateCommand("echo 'unclosed", "shell").valid).toBe(false);
    expect(validateCommand("ls | ", "shell").valid).toBe(false);
    expect(validateCommand("git status\x00", "shell").valid).toBe(false);
    expect(validateCommand("git status", "shell")).toEqual({
      valid: true,
      cleaned: "git status",
    });
  });

  it("allows natural language apostrophes and strips control chars in Agent Mode", () => {
    const res = validateCommand("don't touch auth.py\x00\x07 please", "agent");
    expect(res).toEqual({
      valid: true,
      cleaned: "don't touch auth.py please",
    });
    expect(sanitizeAgentInput("a\x01b\nc")).toBe("ab\nc");
  });

  it("suggests and replaces matching context-map filenames", () => {
    const files = ["bro-cli/src/bro_cli/auth.py", "bro-cli/src/bro_cli/server.py", "README.md"];
    expect(suggestContextFiles("open auth", files)).toEqual(["bro-cli/src/bro_cli/auth.py"]);
    expect(suggestContextFiles("open a", files)).toEqual([]);
    expect(replaceTrailingToken("open auth", "bro-cli/src/bro_cli/auth.py")).toBe(
      "open bro-cli/src/bro_cli/auth.py",
    );
  });
});
