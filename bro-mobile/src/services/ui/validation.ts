import type { CommandMode } from "../../types/protocol";

export const MAX_SHELL_COMMAND_CHARS = 16000;
export const MAX_AGENT_COMMAND_CHARS = 16000;

export function getMaxCommandChars(mode: CommandMode): number {
  return mode === "agent" ? MAX_AGENT_COMMAND_CHARS : MAX_SHELL_COMMAND_CHARS;
}

const CONTROL_CHAR_TEST_RE = /[\x00-\x08\x0b-\x1f\x7f]/;
const CONTROL_CHAR_STRIP_RE = /[\x00-\x08\x0b-\x1f\x7f]/g;

export interface ValidationResult {
  valid: boolean;
  cleaned: string;
  error?: string;
}

export function sanitizeAgentInput(raw: string): string {
  return raw.replace(CONTROL_CHAR_STRIP_RE, "");
}

/** Validate freeform terminal/PTY prompt input without shell quote or pipe restrictions. */
export function validateTerminalInput(raw: string): ValidationResult {
  if (CONTROL_CHAR_TEST_RE.test(raw)) {
    return {
      valid: false,
      cleaned: raw.trim(),
      error: "Input contains invalid control characters.",
    };
  }
  const cleaned = raw.trim();
  if (!cleaned) {
    return { valid: false, cleaned: "", error: "Enter or speak a command first." };
  }
  if (cleaned.length > MAX_SHELL_COMMAND_CHARS) {
    return {
      valid: false,
      cleaned,
      error: `Command exceeds ${MAX_SHELL_COMMAND_CHARS}-character limit (${cleaned.length}/${MAX_SHELL_COMMAND_CHARS}).`,
    };
  }
  return { valid: true, cleaned };
}

export function hasBalancedQuotes(command: string): boolean {
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (ch === "\\" && quote !== "'") {
      i += 1;
      continue;
    }
    if (quote === null) {
      if (ch === "'" || ch === '"') {
        quote = ch;
      }
    } else if (ch === quote) {
      quote = null;
    }
  }
  return quote === null;
}

export function hasEmptyPipeChain(command: string): boolean {
  let quote: "'" | '"' | null = null;
  let segment = "";
  let sawPipe = false;

  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (ch === "\\" && quote !== "'") {
      segment += ch + (command[i + 1] ?? "");
      i += 1;
      continue;
    }
    if (quote !== null) {
      if (ch === quote) quote = null;
      segment += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      segment += ch;
      continue;
    }
    if (ch === "|") {
      // Allow logical OR (`||`) while still requiring non-empty sides.
      if (command[i + 1] === "|") {
        if (!segment.trim()) return true;
        segment = "";
        sawPipe = true;
        i += 1;
        continue;
      }
      if (!segment.trim()) return true;
      segment = "";
      sawPipe = true;
      continue;
    }
    segment += ch;
  }

  return sawPipe && !segment.trim();
}

export function validateCommand(raw: string, mode: CommandMode): ValidationResult {
  if (mode === "agent") {
    const cleaned = sanitizeAgentInput(raw).trim();
    if (!cleaned) {
      return { valid: false, cleaned: "", error: "Enter or speak a prompt first." };
    }
    if (cleaned.length > MAX_AGENT_COMMAND_CHARS) {
      return {
        valid: false,
        cleaned,
        error: `Prompt exceeds ${MAX_AGENT_COMMAND_CHARS}-character limit (${cleaned.length}/${MAX_AGENT_COMMAND_CHARS}).`,
      };
    }
    return { valid: true, cleaned };
  }

  if (CONTROL_CHAR_TEST_RE.test(raw)) {
    return {
      valid: false,
      cleaned: raw.trim(),
      error: "Shell command contains invalid control characters.",
    };
  }
  const cleaned = raw.trim();
  if (!cleaned) {
    return { valid: false, cleaned: "", error: "Enter or speak a command first." };
  }
  if (cleaned.length > MAX_SHELL_COMMAND_CHARS) {
    return {
      valid: false,
      cleaned,
      error: `Command exceeds ${MAX_SHELL_COMMAND_CHARS}-character limit (${cleaned.length}/${MAX_SHELL_COMMAND_CHARS}).`,
    };
  }
  if (!hasBalancedQuotes(cleaned)) {
    return { valid: false, cleaned, error: "Unclosed quote in shell command." };
  }
  if (hasEmptyPipeChain(cleaned)) {
    return { valid: false, cleaned, error: "Empty pipe segment in shell command." };
  }
  return { valid: true, cleaned };
}

export const MENTION_SUGGESTION_LIMIT = 20;

export function extractTrailingMentionQuery(draft: string): string | null {
  const match = draft.match(/(?:^|\s)@([^\s'"]*)$/);
  return match ? match[1] : null;
}

export function filterMentionFiles(
  query: string,
  files: readonly string[],
  limit: number = MENTION_SUGGESTION_LIMIT,
): string[] {
  if (files.length === 0 || limit <= 0) {
    return [];
  }
  const lowerQuery = query.toLowerCase();
  if (!lowerQuery) {
    return files.slice(0, limit);
  }
  const basenameMatches: string[] = [];
  const pathMatches: string[] = [];
  for (const file of files) {
    const slashIdx = Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\"));
    const basename = slashIdx >= 0 ? file.slice(slashIdx + 1) : file;
    if (basename.toLowerCase().includes(lowerQuery)) {
      basenameMatches.push(file);
    } else if (file.toLowerCase().includes(lowerQuery)) {
      pathMatches.push(file);
    }
  }
  return [...basenameMatches, ...pathMatches].slice(0, limit);
}

export function applyFileMentionToDraft(
  draft: string,
  filePath: string,
  prefix = "@",
): string {
  return draft.replace(/(^|\s)@([^\s'"]*)$/, `$1${prefix}${filePath} `);
}

export function stripTrailingMentionToken(draft: string): string {
  return draft.replace(/(?:^|\s)@([^\s'"]*)$/, "").trimEnd();
}
