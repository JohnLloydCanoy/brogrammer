import {
  isBarePromptLine,
  type TerminalChatTurn,
  type TerminalScreenSnapshot,
} from "./terminalChatView";
import type { TerminalProvider } from "../../types/protocol";

export interface ExtractedAiTurn {
  turn: TerminalChatTurn;
  markdown: string;
  thoughtMeta: string | null;
  activityStatus: string | null;
  isLoading: boolean;
  isStartupCard: boolean;
  isPreLaunchShell: boolean;
  matchedInSnapshot: boolean;
}

export interface ExtractedAiTranscript {
  leadingStartupText: string;
  turns: ExtractedAiTurn[];
}

const DIVIDER_LINE_RE = /^[_\-─━═╌╍┄┅┈┉·•]{6,}$/;
const SHORTCUT_FOOTER_RE = /^\?\s+for\s+shortcuts\b/i;
const STATUS_FOOTER_RE = /^(?:auto|safe|plan|normal)\s*[·•]\s+/i;
const ESC_DISMISS_RE = /^(?:[│|]\s*)?esc\s+to\s+dismiss\b/i;
const ESC_CANCEL_RE = /\besc\s+to\s+cancel\b/i;
const TIP_LINE_RE = /^Tip:\s+/i;
const SINGLE_EFFORT_WORD_RE = /^(?:none|low|medium|high|xhigh|max)$/i;
const BRAILLE_SPINNER_RE = /^[\u2800-\u28ff]+\s*(.+)$/;
const TOOL_ACTIVITY_RE =
  /^[○◯●•✓▸▹]?\s*(?:Explored|Exploring|Running|Ran|Reading|Read|Searching|Searched|Editing|Edited|Writing|Wrote|Listing|Listed|Checking|Checked)\b(?:\s+\d+\s+files?|\s*\(|\s+command|\s+files?|\s+project|\s+directory)/i;
const CTRL_O_EXPAND_RE = /\(ctrl\+o\s+to\s+expand\)/i;
const ACTIVE_VERB_RE =
  /^(?:Running|Exploring|Reading|Searching|Editing|Writing|Listing|Checking)\b/i;
const KEYBOARD_HINT_RE = /^Keyboard:\s*↑\/↓/i;
const AGY_DIALOG_FOOTER_RE = /\besc\s+Go\s+Back\b|\benter\s+Select\b/i;
const CTRL_C_EXIT_RE = /^ctrl\+c\s+to\s+exit\b/i;
const AUTO_MODE_LINE_RE = /^[>❯›]\s+Auto mode:/i;
const AUTO_APPROVE_WRAP_RE = /^auto-approve\.\.\.$/i;
const CLEAR_SEARCH_RE = /^Clear search$/i;
const EFFORT_SCALE_RE =
  /^(?:none|low|medium|high|xhigh|max)(?:\s+(?:none|low|medium|high|xhigh|max)){2,}$/i;
const THOUGHT_LINE_RE = /^[▸▹▾•*]?\s*(Thought for [^\r\n]+)$/i;
const PROMPT_MARKER_LINE_RE = /^[>❯›]\s+(.+)$/;
const GLUED_TRAILING_DIVIDER_RE = /[_\-─━═]{4,}$/;
const BARE_TRIANGLE_RE = /^[▸▹▾►◄◂]+$/;
const BLOCK_ART_CHAR_RE = /[▀▄█▌▐░▒▓■□▪▫]/g;
const SLASH_REPLY_PREFIX_RE = /^(\s*)└\s+/;
const UNICODE_BULLET_RE = /^(\s*)[•◦]\s+/;
const SOLID_BULLET_RE = /^(\s*)●\s+/;
const CODE_FENCE_RE = /^```/;
const HEADING_RE = /^#{1,6}\s+/;
const TABLE_ROW_RE = /^\|.*\|$/;
const BLOCKQUOTE_RE = /^>\s?/;
const LIST_ITEM_START_RE = /^(?:[-*+]\s+|\d+[.)]\s+)/;
const MIN_PREFIX_MATCH_LEN = 16;
const FOOTER_SCAN_LIMIT = 14;

function stripInlineEmphasis(line: string): string {
  return line.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\*([^*]+)\*/g, "$1");
}

function normalizePromptText(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

function isDividerLine(trimmed: string): boolean {
  return DIVIDER_LINE_RE.test(trimmed);
}

function isBlockArtLine(trimmed: string): boolean {
  if (/[A-Za-z0-9]/.test(trimmed)) {
    return false;
  }
  const hits = trimmed.match(BLOCK_ART_CHAR_RE);
  return Boolean(hits && hits.length >= 4);
}

function isDefiniteFooterSignal(trimmed: string): boolean {
  return (
    SHORTCUT_FOOTER_RE.test(trimmed) ||
    STATUS_FOOTER_RE.test(trimmed) ||
    AUTO_MODE_LINE_RE.test(trimmed) ||
    KEYBOARD_HINT_RE.test(trimmed) ||
    AGY_DIALOG_FOOTER_RE.test(trimmed) ||
    CTRL_C_EXIT_RE.test(trimmed) ||
    ESC_CANCEL_RE.test(trimmed)
  );
}

function isFooterCandidateLine(trimmed: string): boolean {
  return (
    !trimmed ||
    isDividerLine(trimmed) ||
    isDefiniteFooterSignal(trimmed) ||
    AUTO_APPROVE_WRAP_RE.test(trimmed) ||
    ESC_DISMISS_RE.test(trimmed) ||
    TIP_LINE_RE.test(trimmed) ||
    SINGLE_EFFORT_WORD_RE.test(trimmed) ||
    isBarePromptLine(trimmed)
  );
}

function countParenDelta(text: string): number {
  let delta = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "(") {
      delta += 1;
    } else if (text[i] === ")") {
      delta -= 1;
    }
  }
  return delta;
}

function normalizeActivityLabel(raw: string): string {
  return raw
    .replace(/^[○◯●•✓▸▹]\s*/, "")
    .replace(/\s*\(ctrl\+o\s+to\s+expand\)/gi, "")
    .replace(/\s+Tip:\s.*$/i, "")
    .replace(/\s+esc\s+to\s+cancel\b.*$/i, "")
    .replace(/\s+\d+s$/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function isNoiseLine(trimmed: string): boolean {
  return (
    isDividerLine(trimmed) ||
    SHORTCUT_FOOTER_RE.test(trimmed) ||
    STATUS_FOOTER_RE.test(trimmed) ||
    ESC_DISMISS_RE.test(trimmed) ||
    KEYBOARD_HINT_RE.test(trimmed) ||
    AGY_DIALOG_FOOTER_RE.test(trimmed) ||
    CTRL_C_EXIT_RE.test(trimmed) ||
    AUTO_MODE_LINE_RE.test(trimmed) ||
    AUTO_APPROVE_WRAP_RE.test(trimmed) ||
    CLEAR_SEARCH_RE.test(trimmed) ||
    EFFORT_SCALE_RE.test(trimmed) ||
    BARE_TRIANGLE_RE.test(trimmed) ||
    isBarePromptLine(trimmed) ||
    isBlockArtLine(trimmed)
  );
}

function collapseBlankLines(lines: readonly string[]): string[] {
  const out: string[] = [];
  for (const line of lines) {
    if (line.trim() === "") {
      if (out.length > 0 && out[out.length - 1] !== "") {
        out.push("");
      }
      continue;
    }
    out.push(line);
  }
  while (out.length > 0 && out[out.length - 1] === "") {
    out.pop();
  }
  return out;
}

function dedentOutsideCodeFences(lines: readonly string[]): string[] {
  let minIndent = Number.POSITIVE_INFINITY;
  let inFence = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (CODE_FENCE_RE.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence || !trimmed) {
      continue;
    }
    const lead = line.length - line.trimStart().length;
    if (lead < minIndent) {
      minIndent = lead;
    }
  }
  if (!Number.isFinite(minIndent) || minIndent <= 0) {
    return [...lines];
  }
  inFence = false;
  return lines.map((line) => {
    const trimmed = line.trim();
    if (CODE_FENCE_RE.test(trimmed)) {
      inFence = !inFence;
      return trimmed;
    }
    if (inFence || !trimmed) {
      return line;
    }
    return line.slice(minIndent);
  });
}

function isStructuralMarkdownLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) {
    return true;
  }
  const lead = line.length - line.trimStart().length;
  return (
    lead >= 4 ||
    HEADING_RE.test(trimmed) ||
    DIVIDER_LINE_RE.test(trimmed) ||
    TABLE_ROW_RE.test(trimmed) ||
    BLOCKQUOTE_RE.test(trimmed) ||
    CODE_FENCE_RE.test(trimmed)
  );
}

function unwrapProseParagraphs(lines: readonly string[]): string[] {
  const out: string[] = [];
  let inFence = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (CODE_FENCE_RE.test(trimmed)) {
      inFence = !inFence;
      out.push(trimmed);
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }
    if (!trimmed) {
      out.push("");
      continue;
    }
    if (out.length === 0 || out[out.length - 1] === "") {
      out.push(line);
      continue;
    }
    const prev = out[out.length - 1];
    if (
      isStructuralMarkdownLine(prev) ||
      isStructuralMarkdownLine(line) ||
      LIST_ITEM_START_RE.test(trimmed)
    ) {
      out.push(line);
      continue;
    }
    out[out.length - 1] = `${prev.trimEnd()} ${trimmed}`;
  }

  return out;
}

/** True when a submitted command launches the active AI CLI inside a shell tab. */
export function isCliLaunchPrompt(prompt: string, provider: TerminalProvider): boolean {
  if (provider === "shell") {
    return false;
  }
  const firstToken = prompt.trim().split(/\s+/, 1)[0]?.toLowerCase() ?? "";
  if (!firstToken) {
    return false;
  }
  if (firstToken === provider) {
    return true;
  }
  return provider === "agy" && firstToken === "antigravity";
}

/** Find the exclusive end index of the live TUI conversation area above the bottom footer. */
export function findTuiTranscriptEnd(
  lines: readonly string[],
  provider: TerminalProvider,
  activeDialogStart?: number,
): number {
  const limit =
    activeDialogStart !== undefined
      ? Math.max(0, Math.min(lines.length, activeDialogStart))
      : lines.length;
  if (provider === "shell" || limit === 0) {
    return limit;
  }

  let cursor = limit;
  let scanned = 0;
  let sawDefiniteSignal = false;
  let sawDivider = false;
  let sawPromptOrStatus = false;

  while (cursor > 0 && scanned < FOOTER_SCAN_LIMIT) {
    const trimmed = lines[cursor - 1].trim();
    if (!isFooterCandidateLine(trimmed)) {
      break;
    }
    if (isDefiniteFooterSignal(trimmed)) {
      sawDefiniteSignal = true;
      sawPromptOrStatus = true;
    } else if (isDividerLine(trimmed)) {
      sawDivider = true;
    } else if (isBarePromptLine(trimmed)) {
      sawPromptOrStatus = true;
    }
    cursor -= 1;
    scanned += 1;
  }

  if (sawDefiniteSignal || (sawDivider && sawPromptOrStatus)) {
    return cursor;
  }
  return limit;
}

/** Clean startup banner lines so version/model/workspace stay compact without TUI chrome. */
export function cleanStartupBanner(rawLines: readonly string[]): string {
  const kept: string[] = [];
  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) {
      kept.push("");
      continue;
    }
    if (
      isDividerLine(trimmed) ||
      ESC_DISMISS_RE.test(trimmed) ||
      AUTO_MODE_LINE_RE.test(trimmed) ||
      AUTO_APPROVE_WRAP_RE.test(trimmed) ||
      SHORTCUT_FOOTER_RE.test(trimmed) ||
      STATUS_FOOTER_RE.test(trimmed) ||
      KEYBOARD_HINT_RE.test(trimmed) ||
      isBarePromptLine(trimmed)
    ) {
      continue;
    }
    kept.push(line.replace(/[ \t]+$/, ""));
  }
  return collapseBlankLines(kept).join("\n");
}

/** Clean an AI CLI reply slice into formatted Markdown while extracting thought and live activity metadata. */
export function cleanAiReplyMarkdown(
  rawLines: readonly string[],
  provider: TerminalProvider,
): {
  markdown: string;
  thoughtMeta: string | null;
  activityStatus: string | null;
  isWorking: boolean;
} {
  if (provider === "shell") {
    return {
      markdown: rawLines.join("\n").trim(),
      thoughtMeta: null,
      activityStatus: null,
      isWorking: false,
    };
  }

  let thoughtMeta: string | null = null;
  let activityStatus: string | null = null;
  let isWorking = false;
  let activityParenDepth = 0;
  let skipTipContinuation = false;
  let skipEffortContinuation = false;
  let inFence = false;
  const kept: string[] = [];

  for (const rawLine of rawLines) {
    const plainTrimmed = stripInlineEmphasis(rawLine).trim();
    if (CODE_FENCE_RE.test(plainTrimmed)) {
      activityParenDepth = 0;
      skipTipContinuation = false;
      skipEffortContinuation = false;
      inFence = !inFence;
      kept.push(plainTrimmed);
      continue;
    }
    if (inFence) {
      kept.push(rawLine);
      continue;
    }
    if (!plainTrimmed) {
      activityParenDepth = 0;
      skipTipContinuation = false;
      kept.push("");
      continue;
    }

    if (ESC_CANCEL_RE.test(plainTrimmed)) {
      isWorking = true;
      activityParenDepth = 0;
      skipTipContinuation = false;
      skipEffortContinuation = true;
      continue;
    }
    if (skipEffortContinuation) {
      skipEffortContinuation = false;
      if (SINGLE_EFFORT_WORD_RE.test(plainTrimmed)) {
        continue;
      }
    }

    if (TIP_LINE_RE.test(plainTrimmed)) {
      activityParenDepth = 0;
      skipTipContinuation = true;
      continue;
    }

    const spinnerMatch = plainTrimmed.match(BRAILLE_SPINNER_RE);
    if (spinnerMatch) {
      isWorking = true;
      activityParenDepth = 0;
      skipTipContinuation = false;
      const label = normalizeActivityLabel(spinnerMatch[1]);
      if (label) {
        activityStatus = label;
      }
      continue;
    }

    const thoughtMatch = plainTrimmed.match(THOUGHT_LINE_RE);
    if (thoughtMatch) {
      activityParenDepth = 0;
      skipTipContinuation = false;
      thoughtMeta = thoughtMatch[1].trim();
      continue;
    }

    if (isNoiseLine(plainTrimmed)) {
      activityParenDepth = 0;
      skipTipContinuation = false;
      continue;
    }

    if (activityParenDepth > 0) {
      activityParenDepth = Math.max(0, activityParenDepth + countParenDelta(plainTrimmed));
      if (CTRL_O_EXPAND_RE.test(plainTrimmed)) {
        activityParenDepth = 0;
      }
      continue;
    }

    if (TOOL_ACTIVITY_RE.test(plainTrimmed) || CTRL_O_EXPAND_RE.test(plainTrimmed)) {
      skipTipContinuation = false;
      const cleanedLabel = normalizeActivityLabel(plainTrimmed);
      if (cleanedLabel) {
        activityStatus = cleanedLabel;
        if (ACTIVE_VERB_RE.test(cleanedLabel)) {
          isWorking = true;
        }
      }
      const delta = countParenDelta(plainTrimmed);
      activityParenDepth = delta > 0 ? delta : 0;
      continue;
    }

    if (skipTipContinuation) {
      skipTipContinuation = false;
      continue;
    }

    let cleaned = rawLine.replace(/[ \t]+$/, "");
    cleaned = cleaned.replace(SLASH_REPLY_PREFIX_RE, "$1");
    cleaned = cleaned.replace(UNICODE_BULLET_RE, "$1- ");
    cleaned = cleaned.replace(SOLID_BULLET_RE, "$1");
    kept.push(cleaned);
  }

  const dedented = dedentOutsideCodeFences(kept);
  const collapsed = collapseBlankLines(dedented);
  const unwrapped = unwrapProseParagraphs(collapsed);
  return {
    markdown: collapseBlankLines(unwrapped).join("\n"),
    thoughtMeta,
    activityStatus,
    isWorking,
  };
}

function matchesAiPromptLine(rawLine: string, prompt: string): boolean {
  const match = rawLine.trim().match(PROMPT_MARKER_LINE_RE);
  if (!match) {
    return false;
  }
  const candidate = normalizePromptText(match[1].replace(GLUED_TRAILING_DIVIDER_RE, ""));
  const expected = normalizePromptText(prompt);
  if (!candidate || !expected) {
    return false;
  }
  if (candidate === expected) {
    return true;
  }
  if (expected.length > candidate.length && candidate.length >= MIN_PREFIX_MATCH_LEN) {
    return expected.startsWith(candidate);
  }
  if (candidate.length > expected.length && expected.length >= MIN_PREFIX_MATCH_LEN) {
    return candidate.startsWith(expected);
  }
  return false;
}

/** Match AI CLI turns by prompt content (not line numbers) and preserve scrolled-off history. */
export function extractAiCliTranscript(
  snapshot: TerminalScreenSnapshot,
  turns: readonly TerminalChatTurn[],
  provider: TerminalProvider,
  activeDialogStart?: number,
): ExtractedAiTranscript {
  const transcriptEnd = findTuiTranscriptEnd(snapshot.lines, provider, activeDialogStart);
  const styled =
    snapshot.styledLines && snapshot.styledLines.length === snapshot.lines.length
      ? snapshot.styledLines
      : snapshot.lines;

  let launchIdx = -1;
  for (let i = 0; i < turns.length; i += 1) {
    if (isCliLaunchPrompt(turns[i].prompt, provider)) {
      launchIdx = i;
    }
  }

  const matchByTurnIdx = new Map<number, number>();
  let searchFrom = 0;
  let firstMatchedAiLine: number | null = null;

  for (let i = launchIdx + 1; i < turns.length; i += 1) {
    for (let lineIdx = searchFrom; lineIdx < transcriptEnd; lineIdx += 1) {
      if (matchesAiPromptLine(snapshot.lines[lineIdx], turns[i].prompt)) {
        matchByTurnIdx.set(i, lineIdx);
        if (firstMatchedAiLine === null) {
          firstMatchedAiLine = lineIdx;
        }
        searchFrom = lineIdx + 1;
        break;
      }
    }
  }

  const startupEnd = firstMatchedAiLine ?? transcriptEnd;
  const cleanedStartup = cleanStartupBanner(snapshot.lines.slice(0, startupEnd));
  const extractedTurns: ExtractedAiTurn[] = [];

  for (let i = 0; i < turns.length; i += 1) {
    const turn = turns[i];
    if (i < launchIdx) {
      extractedTurns.push({
        turn,
        markdown: turn.frozenOutput ?? "",
        thoughtMeta: null,
        activityStatus: null,
        isLoading: false,
        isStartupCard: false,
        isPreLaunchShell: true,
        matchedInSnapshot: false,
      });
      continue;
    }

    if (i === launchIdx) {
      const hasLiveStartup = cleanedStartup.length > 0;
      extractedTurns.push({
        turn,
        markdown: hasLiveStartup ? cleanedStartup : (turn.frozenOutput ?? ""),
        thoughtMeta: null,
        activityStatus: null,
        isLoading: false,
        isStartupCard: true,
        isPreLaunchShell: false,
        matchedInSnapshot: hasLiveStartup,
      });
      continue;
    }

    const matchIdx = matchByTurnIdx.get(i);
    if (matchIdx === undefined) {
      extractedTurns.push({
        turn,
        markdown: turn.frozenOutput ?? "",
        thoughtMeta: turn.frozenThoughtMeta ?? null,
        activityStatus: null,
        isLoading: false,
        isStartupCard: false,
        isPreLaunchShell: false,
        matchedInSnapshot: false,
      });
      continue;
    }

    let nextBoundary = transcriptEnd;
    for (let j = i + 1; j < turns.length; j += 1) {
      const nextMatch = matchByTurnIdx.get(j);
      if (nextMatch !== undefined) {
        nextBoundary = nextMatch;
        break;
      }
    }

    const cleaned = cleanAiReplyMarkdown(styled.slice(matchIdx + 1, nextBoundary), provider);
    extractedTurns.push({
      turn,
      markdown: cleaned.markdown,
      thoughtMeta: cleaned.thoughtMeta,
      activityStatus: cleaned.activityStatus,
      isLoading:
        cleaned.markdown.length === 0 &&
        (cleaned.isWorking || cleaned.activityStatus !== null),
      isStartupCard: false,
      isPreLaunchShell: false,
      matchedInSnapshot: true,
    });
  }

  return {
    leadingStartupText: launchIdx >= 0 ? "" : cleanedStartup,
    turns: extractedTurns,
  };
}
