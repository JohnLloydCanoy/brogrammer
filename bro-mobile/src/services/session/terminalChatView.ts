import { TERMINAL_URL_MATCH_RE, normalizeTerminalUrl } from "./terminalUrls";
import type { TerminalProvider } from "../../types/protocol";

export type TabViewMode = "chat" | "terminal";

export function shouldAutoSwitchToTerminalOnAlternate(provider: TerminalProvider): boolean {
  return provider === "shell";
}

export const MAX_SNAPSHOT_LOGICAL_LINES = 400;

export interface TerminalScreenSnapshot {
  bufferType: "normal" | "alternate";
  baseLine: number;
  lines: string[];
  styledLines?: string[];
  totalLines: number;
}

export interface TerminalChatTurn {
  id: string;
  prompt: string;
  startLine: number;
  sentAt: number;
  frozenOutput?: string;
  frozenThoughtMeta?: string | null;
}

export interface DetectedMenuOption {
  label: string;
  sequences: string[];
  selected: boolean;
}

export interface DetectedQuickPrompt {
  kind: "yes_no" | "enter";
  promptLine: string;
}

const CURSOR_OPTION_RE = /^(\s*)([❯▸›●>])\s+(.+?)\s*$/;
const NUMBERED_OPTION_RE = /^\s*(\d+)[.)]\s+(.+?)\s*$/;
const ALPHA_OPTION_RE = /^\s*[a-zA-Z][.)]\s+\S/;
const BULLET_OPTION_RE = /^\s*[○◯◻☐☑✓·•\-*]\s+\S/;
const FOOTER_HINT_RE =
  /^\s*(?:esc\s+to\s+(?:go\s+back|cancel|exit)|use\s+arrow\s+keys|enter\s+to\s+(?:select|confirm)|↑\/↓|ctrl\+c\s+to\s+exit)\b/i;
const BARE_PROMPT_MARKERS_RE = /^[>$#%❯›](?:\s+[>$#%❯›])*$/;
const PS_PROMPT_RE = /^(?:\([^)\r\n]+\)\s+)?PS\s+[^<>\r\n]+>$/;
const WIN_PATH_PROMPT_RE = /^(?:\([^)\r\n]+\)\s+)?[A-Za-z]:\\[^<>\r\n]*>$/;
const TOKEN_PROMPT_RE = /^(?:\([^)\r\n]+\)\s+)?[^\s<>]*[^\s<>=-][>$#%❯]$/;
const YES_NO_PROMPT_RE =
  /\[[yY]\/[nN]\]|\([yY]\/[nN]\)|\b(?:yes\/no|y\/n)\b\s*[?:]?\s*$|continue\?\s*$/i;
const ENTER_PROMPT_RE = /press\s+(?:enter|return|any\s+key)|hit\s+enter/i;

export function isBarePromptLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) {
    return false;
  }
  return (
    BARE_PROMPT_MARKERS_RE.test(trimmed) ||
    PS_PROMPT_RE.test(trimmed) ||
    WIN_PATH_PROMPT_RE.test(trimmed) ||
    TOKEN_PROMPT_RE.test(trimmed)
  );
}

function isEchoedPromptLine(line: string, echoedPrompt: string): boolean {
  const trimmedLine = line.trim();
  const trimmedPrompt = echoedPrompt.trim();
  if (!trimmedLine || !trimmedPrompt) {
    return false;
  }
  if (trimmedLine === trimmedPrompt) {
    return true;
  }
  if (trimmedLine.endsWith(trimmedPrompt)) {
    const prefix = trimmedLine.slice(0, trimmedLine.length - trimmedPrompt.length);
    return /\s$/.test(prefix) && isBarePromptLine(prefix);
  }
  return false;
}

export function resolveNextTurnStartLine(
  snapshot: TerminalScreenSnapshot | undefined,
): number {
  if (!snapshot) {
    return 0;
  }
  let lastNonEmptyIdx = snapshot.lines.length - 1;
  while (lastNonEmptyIdx >= 0 && snapshot.lines[lastNonEmptyIdx].trim() === "") {
    lastNonEmptyIdx -= 1;
  }
  if (lastNonEmptyIdx < 0) {
    return snapshot.baseLine;
  }
  const lastAbsLine = snapshot.baseLine + lastNonEmptyIdx;
  return isBarePromptLine(snapshot.lines[lastNonEmptyIdx]) ? lastAbsLine : lastAbsLine + 1;
}

export function shouldForwardTerminalResize(
  hidden: boolean,
  measured: { cols: number; rows: number },
  activeCols: number | null,
  activeRows: number | null,
): boolean {
  if (hidden) {
    return activeCols !== measured.cols;
  }
  return activeCols !== measured.cols || activeRows !== measured.rows;
}

export function sliceTurnOutput(
  snapshot: TerminalScreenSnapshot,
  startAbsLine: number,
  endAbsLine: number,
  echoedPrompt?: string,
): string {
  const relStart = Math.max(0, Math.min(snapshot.lines.length, startAbsLine - snapshot.baseLine));
  const relEnd = Math.max(relStart, Math.min(snapshot.lines.length, endAbsLine - snapshot.baseLine));
  const slice = snapshot.lines.slice(relStart, relEnd);

  let start = 0;
  while (start < slice.length && slice[start].trim() === "") {
    start += 1;
  }
  let end = slice.length;
  while (end > start && slice[end - 1].trim() === "") {
    end -= 1;
  }
  if (start >= end) {
    return "";
  }

  let body = slice.slice(start, end);
  while (body.length > 0 && isBarePromptLine(body[0])) {
    body = body.slice(1);
    while (body.length > 0 && body[0].trim() === "") {
      body = body.slice(1);
    }
  }
  if (echoedPrompt && body.length > 0 && isEchoedPromptLine(body[0], echoedPrompt)) {
    body = body.slice(1);
    while (body.length > 0 && body[0].trim() === "") {
      body = body.slice(1);
    }
  }
  while (body.length > 0 && isBarePromptLine(body[body.length - 1])) {
    body = body.slice(0, -1);
    while (body.length > 0 && body[body.length - 1].trim() === "") {
      body = body.slice(0, -1);
    }
  }

  return body.join("\n");
}

function isSiblingOptionRow(line: string, textIndent: number): boolean {
  if (!line.trim()) {
    return false;
  }
  if (
    CURSOR_OPTION_RE.test(line) ||
    NUMBERED_OPTION_RE.test(line) ||
    ALPHA_OPTION_RE.test(line) ||
    BULLET_OPTION_RE.test(line)
  ) {
    return true;
  }
  const lead = line.length - line.trimStart().length;
  return lead >= Math.max(2, textIndent);
}

function stripOptionLabel(line: string): string {
  const cursorMatch = line.match(CURSOR_OPTION_RE);
  if (cursorMatch) {
    return cursorMatch[3].trim();
  }
  const numMatch = line.match(NUMBERED_OPTION_RE);
  if (numMatch) {
    return `${numMatch[1]}. ${numMatch[2].trim()}`;
  }
  return line.trim();
}

export function extractInteractiveMenuOptions(
  lines: readonly string[],
  lastSubmittedPrompt?: string,
): DetectedMenuOption[] {
  let endIdx = lines.length - 1;
  while (endIdx >= 0 && (lines[endIdx].trim() === "" || FOOTER_HINT_RE.test(lines[endIdx]))) {
    endIdx -= 1;
  }
  if (endIdx < 0 || isBarePromptLine(lines[endIdx])) {
    return [];
  }

  let blockStart = endIdx;
  while (blockStart > 0 && lines[blockStart - 1].trim() !== "") {
    blockStart -= 1;
  }

  const block = lines.slice(blockStart, endIdx + 1);
  if (block.length < 2) {
    return [];
  }

  const cursorHits: Array<{ idx: number; textIndent: number }> = [];
  for (let i = 0; i < block.length; i += 1) {
    const match = block[i].match(CURSOR_OPTION_RE);
    if (match) {
      const markerEnd = block[i].indexOf(match[2], match[1].length) + 1;
      const rest = block[i].slice(markerEnd);
      const gap = rest.length - rest.trimStart().length;
      cursorHits.push({ idx: i, textIndent: markerEnd + gap });
    }
  }

  if (cursorHits.length === 1) {
    const cursor = cursorHits[0];
    if (lastSubmittedPrompt && isEchoedPromptLine(block[cursor.idx], lastSubmittedPrompt)) {
      return [];
    }
    let menuStart = cursor.idx;
    while (menuStart > 0 && isSiblingOptionRow(block[menuStart - 1], cursor.textIndent)) {
      menuStart -= 1;
    }
    let menuEnd = cursor.idx;
    while (
      menuEnd < block.length - 1 &&
      isSiblingOptionRow(block[menuEnd + 1], cursor.textIndent)
    ) {
      menuEnd += 1;
    }
    const count = menuEnd - menuStart + 1;
    if (count >= 2 && count <= 8 && menuEnd === block.length - 1) {
      const options: DetectedMenuOption[] = [];
      for (let i = menuStart; i <= menuEnd; i += 1) {
        const delta = i - cursor.idx;
        const sequences =
          delta === 0
            ? ["\r"]
            : [...Array<string>(Math.abs(delta)).fill(delta > 0 ? "\x1b[B" : "\x1b[A"), "\r"];
        options.push({
          label: stripOptionLabel(block[i]),
          sequences,
          selected: delta === 0,
        });
      }
      return options;
    }
  }

  let listEnd = block.length - 1;
  while (listEnd >= 0 && !NUMBERED_OPTION_RE.test(block[listEnd])) {
    listEnd -= 1;
  }
  if (listEnd >= 1 && listEnd === block.length - 1) {
    let listStart = listEnd;
    while (listStart > 0 && NUMBERED_OPTION_RE.test(block[listStart - 1])) {
      listStart -= 1;
    }
    const count = listEnd - listStart + 1;
    if (count >= 2 && count <= 8) {
      const options: DetectedMenuOption[] = [];
      for (let i = listStart; i <= listEnd; i += 1) {
        const match = block[i].match(NUMBERED_OPTION_RE);
        if (match) {
          options.push({
            label: `${match[1]}. ${match[2].trim()}`,
            sequences: [`${match[1]}\r`],
            selected: false,
          });
        }
      }
      return options;
    }
  }

  return [];
}

export function detectQuickPrompt(
  lines: readonly string[],
  lastSubmittedPrompt?: string,
): DetectedQuickPrompt | null {
  if (extractInteractiveMenuOptions(lines, lastSubmittedPrompt).length > 0) {
    return null;
  }
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      continue;
    }
    if (YES_NO_PROMPT_RE.test(trimmed)) {
      return { kind: "yes_no", promptLine: trimmed };
    }
    if (ENTER_PROMPT_RE.test(trimmed)) {
      return { kind: "enter", promptLine: trimmed };
    }
    return null;
  }
  return null;
}

export function extractUrlsFromText(text: string): string[] {
  if (!text) {
    return [];
  }
  const matcher = new RegExp(TERMINAL_URL_MATCH_RE.source, "gi");
  const seen = new Set<string>();
  const results: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = matcher.exec(text)) !== null) {
    const normalized = normalizeTerminalUrl(match[0]);
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    results.push(normalized);
    if (results.length >= 6) {
      break;
    }
  }
  return results;
}
