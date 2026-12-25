/**
 * Lightweight client-side tracker for the active single-line input typed into
 * XtermView, enabling scrollable mobile autocomplete suggestions in Term Mode
 * without modifying the underlying PTY protocol.
 */

const CLEAR_DRAFT_CHARS = new Set([
  "\r",
  "\n",
  "\t",
  "\x03", // Ctrl+C
  "\x04", // Ctrl+D
  "\x15", // Ctrl+U
  "\x17", // Ctrl+W
  "\x1b", // Esc / ANSI arrow or control sequences
]);

/** Update tracked terminal input draft from a raw keystroke chunk sent to the PTY. */
export function applyTerminalInputChunk(currentDraft: string, data: string): string {
  if (!data) {
    return currentDraft;
  }
  let next = currentDraft;
  for (let i = 0; i < data.length; i += 1) {
    const ch = data[i];
    if (CLEAR_DRAFT_CHARS.has(ch)) {
      return "";
    }
    if (ch === "\x7f" || ch === "\b") {
      next = next.slice(0, -1);
      continue;
    }
    const code = ch.charCodeAt(0);
    if (code >= 0x20) {
      next += ch;
    }
  }
  return next;
}

/**
 * Compute minimal PTY input (backspaces + replacement text) to turn
 * `currentDraft` into `nextDraft` inside the live terminal prompt without
 * pressing Enter.
 */
export function buildTerminalReplacementPayload(
  currentDraft: string,
  nextDraft: string,
): string {
  const maxPrefix = Math.min(currentDraft.length, nextDraft.length);
  let prefixLen = 0;
  while (prefixLen < maxPrefix && currentDraft[prefixLen] === nextDraft[prefixLen]) {
    prefixLen += 1;
  }
  const eraseCount = currentDraft.length - prefixLen;
  const backspaces = eraseCount > 0 ? "\x7f".repeat(eraseCount) : "";
  return `${backspaces}${nextDraft.slice(prefixLen)}`;
}
