import { isBarePromptLine } from "./terminalChatView";
import type { TerminalProvider } from "../../types/protocol";

export interface ParsedTuiDialogOption {
  label: string;
  isCurrent: boolean;
  isHighlighted: boolean;
  sequences: string[];
}

export interface ParsedTuiControlField {
  id: string;
  label: string;
  value: string;
  focused: boolean;
  prevSequences: string[];
  nextSequences: string[];
}

export interface ParsedTuiDialog {
  kind: "model_picker" | "choice_dialog";
  title: string;
  options: ParsedTuiDialogOption[];
  controls: ParsedTuiControlField[];
  rawStartIndex: number;
  confirmSequence: string;
  dismissSequence: string;
}

const DIVIDER_LINE_RE = /^[_\-─━═╌╍┄┅┈┉·•]{6,}$/;
const SHORTCUT_FOOTER_RE = /^\?\s+for\s+shortcuts\b/i;
const STATUS_FOOTER_RE = /^(?:auto|safe|plan|normal)\s*[·•]\s+/i;
const ESC_DISMISS_RE = /^(?:[│|]\s*)?esc\s+to\s+dismiss\b/i;
const KEYBOARD_HINT_RE = /^Keyboard:\s*↑\/↓/i;
const AUTO_MODE_LINE_RE = /^[>❯›]\s+Auto mode:/i;
const AUTO_APPROVE_WRAP_RE = /^auto-approve\.\.\.$/i;

const SWITCH_MODEL_HEADING_RE = /^Switch Model$/i;
const SEARCH_LINE_RE = /^Search:/i;
const OPTION_CURSOR_RE = /^\s*([❯▸›●>])\s+(.+?)\s*$/;
const CURRENT_TAG_RE = /\s*\(current\)\s*$/i;
const NUMBERED_OPTION_RE = /^\s*(\d+)[.)]\s+(.+?)\s*$/;
const ALPHA_OPTION_RE = /^\s*[a-zA-Z][.)]\s+\S/;
const BULLET_OPTION_RE = /^\s*[○◯◻☐☑✓·•\-*]\s+\S/;
const AGY_DIALOG_FOOTER_RE = /\besc\s+Go\s+Back\b|\benter\s+Select\b/i;
const GENERIC_DIALOG_FOOTER_RE =
  /\benter\b.*\besc\b|\besc\b.*\benter\b|\besc\s+to\s+(?:go\s+back|cancel|exit)\b/i;
const AGY_CONTROL_ROW_RE =
  /^\s*([▸▹❯›>])?\s*(Planner|Executor)\s+(?:[◂◄<]\s*)?(\[[^\]]+\]|[^\t\r\n]+?)(?:\s*[▸►>])?\s+(?:[◂◄<]\s*)?(\[(?:none|low|medium|high|xhigh|max)\]|none|low|medium|high|xhigh|max)(?:\s*[▸►>])?\s*$/i;

const AGY_SCAN_WINDOW = 45;
const MIN_AGY_OPTIONS = 2;
const MAX_AGY_OPTIONS = 15;
const MIN_GENERIC_OPTIONS = 2;
const MAX_GENERIC_OPTIONS = 12;

function isDividerLine(line: string): boolean {
  return DIVIDER_LINE_RE.test(line.trim());
}

function isTuiChromeLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) {
    return false;
  }
  return (
    isDividerLine(trimmed) ||
    SHORTCUT_FOOTER_RE.test(trimmed) ||
    STATUS_FOOTER_RE.test(trimmed) ||
    ESC_DISMISS_RE.test(trimmed) ||
    KEYBOARD_HINT_RE.test(trimmed) ||
    AUTO_MODE_LINE_RE.test(trimmed) ||
    AUTO_APPROVE_WRAP_RE.test(trimmed) ||
    isBarePromptLine(trimmed)
  );
}

/** Strip persistent TUI chrome (dividers, status bars, composer hints) for Chat-mode rendering. */
export function cleanTuiOutput(text: string, provider: TerminalProvider): string {
  if (provider === "shell" || !text) {
    return text;
  }
  const filtered: string[] = [];
  for (const line of text.split("\n")) {
    if (isTuiChromeLine(line)) {
      continue;
    }
    if (line.trim() === "") {
      if (filtered.length > 0 && filtered[filtered.length - 1] !== "") {
        filtered.push("");
      }
      continue;
    }
    filtered.push(line);
  }
  while (filtered.length > 0 && filtered[filtered.length - 1] === "") {
    filtered.pop();
  }
  return filtered.join("\n");
}

function walkUpPastChrome(lines: readonly string[], headingIdx: number): number {
  let startIdx = headingIdx;
  while (startIdx > 0) {
    const prev = lines[startIdx - 1].trim();
    if (!prev || isDividerLine(prev) || isBarePromptLine(prev)) {
      startIdx -= 1;
      continue;
    }
    break;
  }
  return startIdx;
}

function unwrapBracketed(raw: string): { value: string; focused: boolean } {
  const trimmed = raw.trim();
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    return { value: trimmed.slice(1, -1).trim(), focused: true };
  }
  return { value: trimmed, focused: false };
}

function parseAgySwitchModelDialog(lines: readonly string[]): ParsedTuiDialog | null {
  const scanStart = Math.max(0, lines.length - AGY_SCAN_WINDOW);
  let headingIdx = -1;
  for (let i = lines.length - 1; i >= scanStart; i -= 1) {
    if (SWITCH_MODEL_HEADING_RE.test(lines[i].trim())) {
      headingIdx = i;
      break;
    }
  }
  if (headingIdx < 0) {
    return null;
  }

  let hasDialogMarker = false;
  let keyboardHintLine = "";
  for (let i = headingIdx + 1; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      continue;
    }
    if (KEYBOARD_HINT_RE.test(trimmed)) {
      hasDialogMarker = true;
      keyboardHintLine = trimmed;
      continue;
    }
    if (SEARCH_LINE_RE.test(trimmed) || AGY_DIALOG_FOOTER_RE.test(trimmed)) {
      hasDialogMarker = true;
    }
  }
  if (!hasDialogMarker) {
    return null;
  }

  const rawOptions: Array<{ label: string; isCurrent: boolean; isHighlighted: boolean }> = [];
  const rawControls: Array<{
    id: string;
    label: string;
    value: string;
    focused: boolean;
  }> = [];
  let inControls = false;

  for (let i = headingIdx + 1; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (!trimmed || isDividerLine(trimmed) || SEARCH_LINE_RE.test(trimmed)) {
      continue;
    }
    if (
      KEYBOARD_HINT_RE.test(trimmed) ||
      AGY_DIALOG_FOOTER_RE.test(trimmed) ||
      STATUS_FOOTER_RE.test(trimmed)
    ) {
      break;
    }

    const controlMatch = rawLine.match(AGY_CONTROL_ROW_RE);
    if (controlMatch) {
      inControls = true;
      const role = controlMatch[2];
      const model = unwrapBracketed(controlMatch[3]);
      const effort = unwrapBracketed(controlMatch[4]);
      const roleKey = role.toLowerCase();
      rawControls.push({
        id: `${roleKey}-model`,
        label: role,
        value: model.value,
        focused: model.focused,
      });
      rawControls.push({
        id: `${roleKey}-effort`,
        label: `${role} Effort`,
        value: effort.value,
        focused: effort.focused,
      });
      continue;
    }

    if (inControls) {
      continue;
    }

    const cursorMatch = rawLine.match(OPTION_CURSOR_RE);
    const isHighlighted = Boolean(cursorMatch);
    let label = (cursorMatch ? cursorMatch[2] : trimmed).trim();
    const isCurrent = CURRENT_TAG_RE.test(label);
    if (isCurrent) {
      label = label.replace(CURRENT_TAG_RE, "").trim();
    }
    if (!label) {
      continue;
    }
    rawOptions.push({ label, isCurrent, isHighlighted });
  }

  if (rawOptions.length < MIN_AGY_OPTIONS || rawOptions.length > MAX_AGY_OPTIONS) {
    return null;
  }

  const foundHighlight = rawOptions.findIndex((opt) => opt.isHighlighted);
  const highlightedIdx = foundHighlight >= 0 ? foundHighlight : 0;
  const options: ParsedTuiDialogOption[] = rawOptions.map((opt, idx) => {
    const delta = idx - highlightedIdx;
    const sequences =
      delta === 0
        ? ["\r"]
        : [...Array<string>(Math.abs(delta)).fill(delta > 0 ? "\x1b[B" : "\x1b[A"), "\r"];
    return {
      label: opt.label,
      isCurrent: opt.isCurrent,
      isHighlighted: idx === highlightedIdx,
      sequences,
    };
  });

  let focusedIdx = rawControls.findIndex((field) => field.focused);
  if (focusedIdx < 0 && keyboardHintLine) {
    if (/←\/→\s+Planner\b/i.test(keyboardHintLine)) {
      focusedIdx = rawControls.findIndex((field) => field.id === "planner-model");
    } else if (/←\/→\s+Executor\b/i.test(keyboardHintLine)) {
      focusedIdx = rawControls.findIndex((field) => field.id === "executor-model");
    }
  }

  const controls: ParsedTuiControlField[] = rawControls.map((field, idx) => {
    if (focusedIdx < 0 || idx === focusedIdx) {
      return {
        ...field,
        prevSequences: ["\x1b[D"],
        nextSequences: ["\x1b[C"],
      };
    }
    const tabSteps = (idx - focusedIdx + rawControls.length) % rawControls.length;
    const tabs = Array<string>(tabSteps).fill("\t");
    return {
      ...field,
      prevSequences: [...tabs, "\x1b[D"],
      nextSequences: [...tabs, "\x1b[C"],
    };
  });

  return {
    kind: "model_picker",
    title: "Switch Model",
    options,
    controls,
    rawStartIndex: walkUpPastChrome(lines, headingIdx),
    confirmSequence: "\r",
    dismissSequence: "\x1b",
  };
}

function isGenericOptionLine(line: string, textIndent: number): boolean {
  if (!line.trim()) {
    return false;
  }
  if (
    OPTION_CURSOR_RE.test(line) ||
    NUMBERED_OPTION_RE.test(line) ||
    ALPHA_OPTION_RE.test(line) ||
    BULLET_OPTION_RE.test(line)
  ) {
    return true;
  }
  const lead = line.length - line.trimStart().length;
  return lead >= Math.max(2, textIndent);
}

function parseGenericCliPickerDialog(lines: readonly string[]): ParsedTuiDialog | null {
  let footerIdx = -1;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      continue;
    }
    if (STATUS_FOOTER_RE.test(trimmed) || isDividerLine(trimmed)) {
      continue;
    }
    if (GENERIC_DIALOG_FOOTER_RE.test(trimmed)) {
      footerIdx = i;
      break;
    }
    break;
  }
  if (footerIdx <= 0) {
    return null;
  }

  let endIdx = footerIdx - 1;
  while (endIdx >= 0 && (!lines[endIdx].trim() || isDividerLine(lines[endIdx]))) {
    endIdx -= 1;
  }
  if (endIdx < 1) {
    return null;
  }

  let blockStart = endIdx;
  while (
    blockStart > 0 &&
    lines[blockStart - 1].trim() !== "" &&
    !isDividerLine(lines[blockStart - 1])
  ) {
    blockStart -= 1;
  }

  const block = lines.slice(blockStart, endIdx + 1);
  if (block.length < MIN_GENERIC_OPTIONS) {
    return null;
  }

  const cursorHits: Array<{ idx: number; textIndent: number }> = [];
  for (let i = 0; i < block.length; i += 1) {
    const match = block[i].match(OPTION_CURSOR_RE);
    if (match) {
      const markerEnd = block[i].indexOf(match[1]) + 1;
      const rest = block[i].slice(markerEnd);
      const gap = rest.length - rest.trimStart().length;
      cursorHits.push({ idx: i, textIndent: markerEnd + gap });
    }
  }

  let optStart = -1;
  let optEnd = -1;
  let highlightedIdx = 0;
  let numberedMode = false;

  if (cursorHits.length === 1) {
    const cursor = cursorHits[0];
    optStart = cursor.idx;
    while (optStart > 0 && isGenericOptionLine(block[optStart - 1], cursor.textIndent)) {
      optStart -= 1;
    }
    optEnd = cursor.idx;
    while (optEnd < block.length - 1 && isGenericOptionLine(block[optEnd + 1], cursor.textIndent)) {
      optEnd += 1;
    }
    if (optEnd !== block.length - 1) {
      return null;
    }
    highlightedIdx = cursor.idx - optStart;
  } else {
    let listEnd = block.length - 1;
    while (listEnd >= 0 && !NUMBERED_OPTION_RE.test(block[listEnd])) {
      listEnd -= 1;
    }
    if (listEnd === block.length - 1) {
      let listStart = listEnd;
      while (listStart > 0 && NUMBERED_OPTION_RE.test(block[listStart - 1])) {
        listStart -= 1;
      }
      optStart = listStart;
      optEnd = listEnd;
      numberedMode = true;
    }
  }

  const count = optEnd - optStart + 1;
  if (optStart < 0 || count < MIN_GENERIC_OPTIONS || count > MAX_GENERIC_OPTIONS) {
    return null;
  }

  let headingIdx = -1;
  if (optStart > 0) {
    headingIdx = blockStart + optStart - 1;
  } else {
    for (let i = blockStart - 1; i >= 0; i -= 1) {
      const trimmed = lines[i].trim();
      if (!trimmed || isDividerLine(trimmed)) {
        continue;
      }
      if (trimmed.length <= 60) {
        headingIdx = i;
      }
      break;
    }
  }
  if (headingIdx < 0) {
    return null;
  }
  const title = lines[headingIdx].trim();
  if (!title) {
    return null;
  }

  const options: ParsedTuiDialogOption[] = [];
  for (let i = optStart; i <= optEnd; i += 1) {
    const rawLine = block[i];
    const cursorMatch = rawLine.match(OPTION_CURSOR_RE);
    const numMatch = rawLine.match(NUMBERED_OPTION_RE);
    let label = cursorMatch ? cursorMatch[2].trim() : rawLine.trim();
    const isCurrent = CURRENT_TAG_RE.test(label);
    if (isCurrent) {
      label = label.replace(CURRENT_TAG_RE, "").trim();
    }
    const relIdx = i - optStart;
    let sequences: string[];
    if (numberedMode && numMatch) {
      sequences = [`${numMatch[1]}\r`];
    } else {
      const delta = relIdx - highlightedIdx;
      sequences =
        delta === 0
          ? ["\r"]
          : [...Array<string>(Math.abs(delta)).fill(delta > 0 ? "\x1b[B" : "\x1b[A"), "\r"];
    }
    options.push({
      label,
      isCurrent,
      isHighlighted: !numberedMode && relIdx === highlightedIdx,
      sequences,
    });
  }

  return {
    kind: /model/i.test(title) ? "model_picker" : "choice_dialog",
    title,
    options,
    controls: [],
    rawStartIndex: walkUpPastChrome(lines, headingIdx),
    confirmSequence: "\r",
    dismissSequence: "\x1b",
  };
}

/** Detect an active structured CLI dialog (e.g., agy Switch Model) from terminal screen lines. */
export function parseActiveTuiDialog(
  lines: readonly string[],
  provider: TerminalProvider,
): ParsedTuiDialog | null {
  if (provider === "shell" || lines.length === 0) {
    return null;
  }
  if (provider === "agy") {
    const agyDialog = parseAgySwitchModelDialog(lines);
    if (agyDialog) {
      return agyDialog;
    }
  }
  return parseGenericCliPickerDialog(lines);
}
