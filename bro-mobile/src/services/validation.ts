import type { CommandMode } from "../types/protocol";

export const MAX_SHELL_COMMAND_CHARS = 500;
export const MAX_AGENT_COMMAND_CHARS = 4000;

export function getMaxCommandChars(mode: CommandMode): number {
  return mode === "agent" ? MAX_AGENT_COMMAND_CHARS : MAX_SHELL_COMMAND_CHARS;
}

const CONTROL_CHAR_RE = /[\x00-\x08\x0b-\x1f\x7f]/g;

export interface ValidationResult {
  valid: boolean;
  cleaned: string;
  error?: string;
}

export function sanitizeAgentInput(raw: string): string {
  return raw.replace(CONTROL_CHAR_RE, "");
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

  if (CONTROL_CHAR_RE.test(raw)) {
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

export function suggestContextFiles(
  draft: string,
  files: readonly string[],
  limit = 5,
): string[] {
  const match = draft.match(/([^\s'"]+)$/);
  const token = match?.[1]?.toLowerCase() ?? "";
  if (token.length < 2 || files.length === 0) {
    return [];
  }
  const results: string[] = [];
  for (const file of files) {
    const lower = file.toLowerCase();
    if (lower.includes(token) && lower !== token) {
      results.push(file);
      if (results.length >= limit) {
        break;
      }
    }
  }
  return results;
}

export function replaceTrailingToken(draft: string, replacement: string): string {
  return draft.replace(/([^\s'"]+)$/, replacement);
}
