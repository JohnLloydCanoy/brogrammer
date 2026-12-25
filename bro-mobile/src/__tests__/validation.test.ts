import {
  MAX_AGENT_COMMAND_CHARS,
  MAX_SHELL_COMMAND_CHARS,
  applyFileMentionToDraft,
  extractTrailingMentionQuery,
  filterMentionFiles,
  getMaxCommandChars,
  hasBalancedQuotes,
  hasEmptyPipeChain,
  sanitizeAgentInput,
  stripTrailingMentionToken,
  validateCommand,
  validateTerminalInput,
} from "../services/ui/validation";

describe("mode-aware command validation", () => {
  it("enforces non-empty and mode-specific limits (16000 shell / 16000 agent)", () => {
    expect(getMaxCommandChars("shell")).toBe(MAX_SHELL_COMMAND_CHARS);
    expect(getMaxCommandChars("agent")).toBe(MAX_AGENT_COMMAND_CHARS);
    expect(MAX_SHELL_COMMAND_CHARS).toBe(16000);
    expect(MAX_AGENT_COMMAND_CHARS).toBe(16000);

    expect(validateCommand("   ", "shell").valid).toBe(false);
    expect(validateCommand("   ", "agent").valid).toBe(false);

    const exact16000 = "a".repeat(MAX_SHELL_COMMAND_CHARS);
    const over16000 = "a".repeat(MAX_SHELL_COMMAND_CHARS + 1);

    expect(validateCommand(exact16000, "shell").valid).toBe(true);
    expect(validateCommand(over16000, "shell").valid).toBe(false);
    expect(validateCommand(exact16000, "agent").valid).toBe(true);
    expect(validateCommand(over16000, "agent").valid).toBe(false);
  });

  it("checks control chars without stateful /g regex bugs and allows freeform terminal prompts", () => {
    // Calling repeatedly must return consistent results (no stateful lastIndex leak).
    expect(validateCommand("git status\x00", "shell").valid).toBe(false);
    expect(validateCommand("git status\x00", "shell").valid).toBe(false);
    expect(validateTerminalInput("bad\x07input").valid).toBe(false);
    expect(validateTerminalInput("bad\x07input").valid).toBe(false);

    expect(validateTerminalInput("   ").valid).toBe(false);
    expect(validateTerminalInput("a".repeat(MAX_SHELL_COMMAND_CHARS + 1)).valid).toBe(false);
    expect(validateTerminalInput("don't refactor auth.py | explain first")).toEqual({
      valid: true,
      cleaned: "don't refactor auth.py | explain first",
    });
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

  it("extracts, filters, and applies @ file mention queries", () => {
    const files = [
      "bro-cli/src/auth/utils.py",
      "bro-cli/src/bro_cli/auth.py",
      "bro-cli/src/bro_cli/server.py",
      "README.md",
    ];
    expect(extractTrailingMentionQuery("@")).toBe("");
    expect(extractTrailingMentionQuery("@auth")).toBe("auth");
    expect(extractTrailingMentionQuery("check @auth")).toBe("auth");
    expect(extractTrailingMentionQuery("user@example.com")).toBeNull();
    expect(extractTrailingMentionQuery("@auth ")).toBeNull();
    expect(extractTrailingMentionQuery("plain")).toBeNull();

    expect(filterMentionFiles("", files, 2)).toEqual([
      "bro-cli/src/auth/utils.py",
      "bro-cli/src/bro_cli/auth.py",
    ]);
    expect(filterMentionFiles("auth", files)).toEqual([
      "bro-cli/src/bro_cli/auth.py",
      "bro-cli/src/auth/utils.py",
    ]);
    expect(applyFileMentionToDraft("open @auth", "bro-cli/src/bro_cli/auth.py")).toBe(
      "open @bro-cli/src/bro_cli/auth.py ",
    );
    expect(applyFileMentionToDraft("@rea", "README.md")).toBe("@README.md ");
    expect(stripTrailingMentionToken("@")).toBe("");
    expect(stripTrailingMentionToken("check @au")).toBe("check");
    expect(stripTrailingMentionToken("@auth")).toBe("");
    expect(stripTrailingMentionToken("plain text")).toBe("plain text");
  });
});
