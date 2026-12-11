import type { DoneMessage } from "../types/protocol";

export type InlineSpan =
  | { type: "text"; text: string }
  | { type: "bold"; text: string }
  | { type: "italic"; text: string }
  | { type: "code"; text: string; isFilePath: boolean }
  | { type: "link"; label: string; url: string };

export type CalloutVariant = "quote" | "note" | "tip" | "important" | "warning" | "caution";

export type PlanBlock =
  | { type: "heading"; level: 1 | 2 | 3 | 4; spans: InlineSpan[]; plainText: string }
  | { type: "paragraph"; spans: InlineSpan[] }
  | { type: "bullet_list"; items: Array<{ spans: InlineSpan[]; checked?: boolean }> }
  | { type: "numbered_list"; items: Array<{ number: number; spans: InlineSpan[] }> }
  | { type: "code_block"; language: string; code: string }
  | { type: "callout"; variant: CalloutVariant; spans: InlineSpan[] }
  | { type: "divider" };

export interface PlanPreview {
  title: string;
  summary: string;
  stepCount: number;
  sectionCount: number;
  fileChips: string[];
}

export interface PlanReaderState {
  open: boolean;
  title: string;
  blocks: PlanBlock[];
}

const FILE_EXT_RE = /\.(?:ts|tsx|js|mjs|py|json|md|yml|yaml|ps1|sh|css|html)$/i;
const INLINE_TOKEN_RE =
  /`([^`]+)`|\*\*([^*]+)\*\*|__([^_]+)__|\[([^\]]+)\]\(([^)]+)\)|\*([^*]+)\*/g;
const HEADING_RE = /^(#{1,4})\s+(.+)$/;
const DIVIDER_RE = /^(?:-{3,}|\*{3,}|_{3,})$/;
const CHECKBOX_RE = /^[-*+]\s+\[([ xX])\]\s+(.+)$/;
const BULLET_RE = /^[-*+]\s+(.+)$/;
const NUMBERED_RE = /^(\d+)\.\s+(.+)$/;
const CALLOUT_TAG_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/i;

export function isLikelyFilePath(token: string): boolean {
  const trimmed = token.trim();
  if (!trimmed || /\s/.test(trimmed)) {
    return false;
  }
  return trimmed.includes("/") || trimmed.includes("\\") || FILE_EXT_RE.test(trimmed);
}

export function parseInlineSpans(text: string): InlineSpan[] {
  const spans: InlineSpan[] = [];
  INLINE_TOKEN_RE.lastIndex = 0;
  let lastIndex = 0;
  let match: RegExpExecArray | null = INLINE_TOKEN_RE.exec(text);

  while (match !== null) {
    if (match.index > lastIndex) {
      spans.push({ type: "text", text: text.slice(lastIndex, match.index) });
    }
    if (match[1] !== undefined) {
      spans.push({ type: "code", text: match[1], isFilePath: isLikelyFilePath(match[1]) });
    } else if (match[2] !== undefined || match[3] !== undefined) {
      spans.push({ type: "bold", text: match[2] ?? match[3] });
    } else if (match[4] !== undefined && match[5] !== undefined) {
      spans.push({ type: "link", label: match[4], url: match[5] });
    } else if (match[6] !== undefined) {
      spans.push({ type: "italic", text: match[6] });
    }
    lastIndex = INLINE_TOKEN_RE.lastIndex;
    match = INLINE_TOKEN_RE.exec(text);
  }

  if (lastIndex < text.length) {
    spans.push({ type: "text", text: text.slice(lastIndex) });
  }
  return spans.length > 0 ? spans : [{ type: "text", text: "" }];
}

export function stripInlineMarkdown(text: string): string {
  return parseInlineSpans(text)
    .map((span) => (span.type === "link" ? span.label : span.text))
    .join("");
}

function isBlockStart(trimmed: string): boolean {
  return (
    trimmed.startsWith("```") ||
    HEADING_RE.test(trimmed) ||
    DIVIDER_RE.test(trimmed) ||
    trimmed.startsWith(">") ||
    CHECKBOX_RE.test(trimmed) ||
    BULLET_RE.test(trimmed) ||
    NUMBERED_RE.test(trimmed)
  );
}

function parseCodeBlock(lines: readonly string[], start: number): { block: PlanBlock; next: number } {
  const language = lines[start].trim().slice(3).trim();
  const codeLines: string[] = [];
  let idx = start + 1;
  while (idx < lines.length && !lines[idx].trim().startsWith("```")) {
    codeLines.push(lines[idx]);
    idx += 1;
  }
  return {
    block: { type: "code_block", language, code: codeLines.join("\n") },
    next: idx < lines.length ? idx + 1 : idx,
  };
}

function parseCalloutBlock(
  lines: readonly string[],
  start: number,
): { block: PlanBlock; next: number } {
  const quoteLines: string[] = [];
  let idx = start;
  while (idx < lines.length && lines[idx].trim().startsWith(">")) {
    quoteLines.push(lines[idx].trim().replace(/^>\s?/, ""));
    idx += 1;
  }
  let variant: CalloutVariant = "quote";
  if (quoteLines.length > 0) {
    const tagMatch = quoteLines[0].match(CALLOUT_TAG_RE);
    if (tagMatch) {
      variant = tagMatch[1].toLowerCase() as CalloutVariant;
      quoteLines[0] = quoteLines[0].slice(tagMatch[0].length);
    }
  }
  const joined = quoteLines.filter((line) => line.length > 0).join(" ");
  return {
    block: { type: "callout", variant, spans: parseInlineSpans(joined) },
    next: idx,
  };
}

function parseBulletList(
  lines: readonly string[],
  start: number,
): { block: PlanBlock; next: number } {
  const items: Array<{ spans: InlineSpan[]; checked?: boolean }> = [];
  let idx = start;
  while (idx < lines.length) {
    const trimmed = lines[idx].trim();
    const checkMatch = trimmed.match(CHECKBOX_RE);
    if (checkMatch) {
      items.push({
        checked: checkMatch[1].toLowerCase() === "x",
        spans: parseInlineSpans(checkMatch[2]),
      });
      idx += 1;
      continue;
    }
    const bulletMatch = trimmed.match(BULLET_RE);
    if (bulletMatch) {
      items.push({ spans: parseInlineSpans(bulletMatch[1]) });
      idx += 1;
      continue;
    }
    break;
  }
  return { block: { type: "bullet_list", items }, next: idx };
}

function parseNumberedList(
  lines: readonly string[],
  start: number,
): { block: PlanBlock; next: number } {
  const items: Array<{ number: number; spans: InlineSpan[] }> = [];
  let idx = start;
  while (idx < lines.length) {
    const match = lines[idx].trim().match(NUMBERED_RE);
    if (!match) {
      break;
    }
    items.push({ number: Number(match[1]), spans: parseInlineSpans(match[2]) });
    idx += 1;
  }
  return { block: { type: "numbered_list", items }, next: idx };
}

export function parsePlanMarkdown(markdown: string): PlanBlock[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: PlanBlock[] = [];
  let idx = 0;

  while (idx < lines.length) {
    const trimmed = lines[idx].trim();
    if (!trimmed) {
      idx += 1;
      continue;
    }
    if (trimmed.startsWith("```")) {
      const res = parseCodeBlock(lines, idx);
      blocks.push(res.block);
      idx = res.next;
      continue;
    }
    const heading = trimmed.match(HEADING_RE);
    if (heading) {
      const level = heading[1].length as 1 | 2 | 3 | 4;
      blocks.push({
        type: "heading",
        level,
        spans: parseInlineSpans(heading[2]),
        plainText: stripInlineMarkdown(heading[2]),
      });
      idx += 1;
      continue;
    }
    if (DIVIDER_RE.test(trimmed)) {
      blocks.push({ type: "divider" });
      idx += 1;
      continue;
    }
    if (trimmed.startsWith(">")) {
      const res = parseCalloutBlock(lines, idx);
      blocks.push(res.block);
      idx = res.next;
      continue;
    }
    if (CHECKBOX_RE.test(trimmed) || BULLET_RE.test(trimmed)) {
      const res = parseBulletList(lines, idx);
      blocks.push(res.block);
      idx = res.next;
      continue;
    }
    if (NUMBERED_RE.test(trimmed)) {
      const res = parseNumberedList(lines, idx);
      blocks.push(res.block);
      idx = res.next;
      continue;
    }

    const paraLines: string[] = [trimmed];
    idx += 1;
    while (idx < lines.length) {
      const nextTrimmed = lines[idx].trim();
      if (!nextTrimmed || isBlockStart(nextTrimmed)) {
        break;
      }
      paraLines.push(nextTrimmed);
      idx += 1;
    }
    blocks.push({ type: "paragraph", spans: parseInlineSpans(paraLines.join(" ")) });
  }

  return blocks;
}

function spansToPlain(spans: readonly InlineSpan[]): string {
  return spans.map((span) => (span.type === "link" ? span.label : span.text)).join("");
}

function collectFileChips(blocks: readonly PlanBlock[], limit = 4): string[] {
  const chips: string[] = [];
  const seen = new Set<string>();
  const visitSpans = (spans: readonly InlineSpan[]) => {
    for (const span of spans) {
      if (span.type === "code" && span.isFilePath && !seen.has(span.text)) {
        seen.add(span.text);
        chips.push(span.text);
        if (chips.length >= limit) {
          return true;
        }
      }
    }
    return false;
  };

  for (const block of blocks) {
    if (block.type === "heading" || block.type === "paragraph" || block.type === "callout") {
      if (visitSpans(block.spans)) break;
    } else if (block.type === "bullet_list" || block.type === "numbered_list") {
      let full = false;
      for (const item of block.items) {
        if (visitSpans(item.spans)) {
          full = true;
          break;
        }
      }
      if (full) break;
    }
  }
  return chips;
}

function truncateSummary(text: string, maxLen = 140): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length <= maxLen ? clean : `${clean.slice(0, maxLen - 3)}...`;
}

export function buildPlanPreview(markdown: string): PlanPreview {
  const blocks = parsePlanMarkdown(markdown);
  let title = "Implementation Plan";
  let titleBlockIndex = -1;
  let summary = "";
  let stepCount = 0;
  let sectionCount = 0;

  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    if (block.type === "heading") {
      if (titleBlockIndex === -1) {
        title = block.plainText || title;
        titleBlockIndex = i;
        if (block.level > 1) {
          sectionCount += 1;
        }
      } else {
        sectionCount += 1;
      }
    } else if (block.type === "bullet_list" || block.type === "numbered_list") {
      stepCount += block.items.length;
      if (!summary && block.items.length > 0) {
        summary = spansToPlain(block.items[0].spans);
      }
    } else if (!summary && (block.type === "paragraph" || block.type === "callout")) {
      summary = spansToPlain(block.spans);
    }
  }

  return {
    title,
    summary: truncateSummary(summary || "Tap to view the full implementation plan."),
    stepCount,
    sectionCount,
    fileChips: collectFileChips(blocks, 4),
  };
}

export function createPlanReaderState(): PlanReaderState {
  return { open: false, title: "", blocks: [] };
}

export function openPlanReader(markdown: string): PlanReaderState {
  const blocks = parsePlanMarkdown(markdown);
  const preview = buildPlanPreview(markdown);
  return {
    open: true,
    title: preview.title,
    blocks,
  };
}

export function closePlanReader(): PlanReaderState {
  return createPlanReaderState();
}

export function applyDoneToFeedEntries<
  T extends { taskId: string; exitCode?: number; running: boolean; planDocument?: string },
>(entries: readonly T[], msg: DoneMessage): T[] {
  const hasPlan = typeof msg.plan_document === "string" && msg.plan_document.trim().length > 0;
  return entries.map((entry) => {
    if (entry.taskId !== msg.task_id) {
      return entry;
    }
    return {
      ...entry,
      exitCode: msg.exit_code,
      running: false,
      ...(hasPlan ? { planDocument: msg.plan_document } : {}),
    };
  });
}
