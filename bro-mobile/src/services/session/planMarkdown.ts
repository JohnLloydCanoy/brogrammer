import type { DoneMessage } from "../../types/protocol";

export type InlineSpan =
  | { type: "text"; text: string }
  | { type: "bold"; text: string }
  | { type: "italic"; text: string }
  | { type: "code"; text: string; isFilePath: boolean }
  | { type: "link"; label: string; url: string };

export type CalloutVariant = "quote" | "note" | "tip" | "important" | "warning" | "caution";

export type PlanBlock =
  | { type: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; spans: InlineSpan[]; plainText: string }
  | { type: "paragraph"; spans: InlineSpan[] }
  | { type: "bullet_list"; items: Array<{ spans: InlineSpan[]; checked?: boolean }> }
  | { type: "numbered_list"; items: Array<{ number: number; spans: InlineSpan[] }> }
  | { type: "table"; headers: InlineSpan[][]; rows: InlineSpan[][][] }
  | { type: "code_block"; language: string; code: string }
  | { type: "callout"; variant: CalloutVariant; spans: InlineSpan[] }
  | { type: "divider" };

export interface AgentToolActivity {
  cleanMarkdown: string;
  tools: string[];
  summaryLine: string | null;
}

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
  /`([^`]+)`|\*\*([^*]+)\*\*|(?<![A-Za-z0-9_])__([^_]+)__(?![A-Za-z0-9_])|\[([^\]]+)\]\(([^)]+)\)|(file:\/\/\/[^\s)\]>]+)|\*([^*]+)\*|(?<![A-Za-z0-9_])_([^_\n]+)_(?![A-Za-z0-9_])/g;
const HEADING_RE = /^(#{1,6})\s+(.+)$/;
const DIVIDER_RE = /^(?:-{3,}|\*{3,}|_{3,})$/;
const CHECKBOX_RE = /^[-*+]\s+\[([ xX])\]\s+(.+)$/;
const BULLET_RE = /^[-*+]\s+(.+)$/;
const NUMBERED_RE = /^(\d+)\.\s+(.+)$/;
const CALLOUT_TAG_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/i;
const TABLE_PIPE_CHAR_RE = /[|│┃]/;
const TABLE_SEP_CELL_RE = /^:?[-─━═]{2,}:?$/;
const TABLE_SEP_SPLIT_RE = /[|│┃┼╋╬+]/;
const TREE_LINE_RE = /^(?:[│┃]\s*)*[├└┣┗][─━]{1,3}\s+\S/;
const TREE_ROOT_RE = /^[^\s│┃├└]+\/$/;
const TOOL_LINE_RE = /[ \t]*\[tool\][ \t]+([^\r\n]+?)[ \t]*(?:\r?\n|$)/g;

const TOOL_ACTION_LABELS: Record<string, string> = {
  read_file: "reading files",
  view_file: "reading files",
  view_file_outline: "reading files",
  view_code_item: "reading files",
  edit_file: "editing files",
  write_file: "editing files",
  write_to_file: "editing files",
  replace_file_content: "editing files",
  multi_replace_file_content: "editing files",
  run_command: "running commands",
  command_status: "running commands",
  grep_search: "searching files",
  find_by_name: "searching files",
  list_dir: "listing directories",
  search_web: "searching the web",
  read_url_content: "reading web pages",
};

function extractFileUriBasename(uri: string): string {
  const withoutFragment = uri.split(/[?#]/, 1)[0];
  const parts = withoutFragment.split(/[\\/]/).filter(Boolean);
  const tail = parts[parts.length - 1] || uri;
  return tail.replace(/%([0-9A-Fa-f]{2})/g, (_, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );
}

function cleanLinkLabel(rawLabel: string): string {
  return rawLabel.replace(
    /^\*\*([^*]+)\*\*$|^__([^_]+)__$|^`([^`]+)`$|^\*([^*]+)\*$|^_([^_]+)_$/,
    "$1$2$3$4$5",
  );
}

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
      spans.push({ type: "link", label: cleanLinkLabel(match[4]), url: match[5] });
    } else if (match[6] !== undefined) {
      spans.push({ type: "text", text: extractFileUriBasename(match[6]) });
    } else if (match[7] !== undefined || match[8] !== undefined) {
      spans.push({ type: "italic", text: match[7] ?? match[8] });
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

function splitTableRow(line: string): string[] {
  const trimmed = line.trim();
  const stripped = trimmed.replace(/^[|│┃]/, "").replace(/[|│┃]$/, "");
  return stripped.split(/[|│┃]/).map((cell) => cell.trim());
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) {
    return false;
  }
  if (!TABLE_SEP_SPLIT_RE.test(trimmed)) {
    return TABLE_SEP_CELL_RE.test(trimmed);
  }
  const stripped = trimmed.replace(/^[|│┃├┤+]/, "").replace(/[|│┃├┤+]$/, "");
  const cells = stripped.split(TABLE_SEP_SPLIT_RE).map((cell) => cell.trim());
  return cells.length > 0 && cells.every((cell) => TABLE_SEP_CELL_RE.test(cell));
}

function isTableStart(lines: readonly string[], start: number): boolean {
  if (start + 1 >= lines.length) {
    return false;
  }
  const header = lines[start].trim();
  const separator = lines[start + 1].trim();
  if (!TABLE_PIPE_CHAR_RE.test(header) || !isTableSeparatorLine(separator)) {
    return false;
  }
  return splitTableRow(header).length > 0;
}

function parseTableBlock(
  lines: readonly string[],
  start: number,
): { block: PlanBlock; next: number } {
  const headers = splitTableRow(lines[start]).map((cell) => parseInlineSpans(cell));
  const rows: InlineSpan[][][] = [];
  let idx = start + 2;
  while (idx < lines.length) {
    const trimmed = lines[idx].trim();
    if (!trimmed) {
      break;
    }
    if (isTableSeparatorLine(trimmed)) {
      idx += 1;
      continue;
    }
    if (!TABLE_PIPE_CHAR_RE.test(trimmed)) {
      break;
    }
    const rawCells = splitTableRow(trimmed);
    const normalized: InlineSpan[][] = headers.map((_, colIdx) =>
      parseInlineSpans(rawCells[colIdx] ?? ""),
    );
    rows.push(normalized);
    idx += 1;
  }
  return { block: { type: "table", headers, rows }, next: idx };
}

function isTreeBlockStart(lines: readonly string[], idx: number): boolean {
  const trimmed = lines[idx].trim();
  if (TREE_LINE_RE.test(trimmed)) {
    return true;
  }
  return (
    TREE_ROOT_RE.test(trimmed) &&
    idx + 1 < lines.length &&
    TREE_LINE_RE.test(lines[idx + 1].trim())
  );
}

function parseTreeBlock(
  lines: readonly string[],
  start: number,
): { block: PlanBlock; next: number } {
  const treeLines: string[] = [];
  let idx = start;
  if (TREE_ROOT_RE.test(lines[idx].trim())) {
    treeLines.push(lines[idx].trimEnd());
    idx += 1;
  }
  while (idx < lines.length) {
    const trimmed = lines[idx].trim();
    if (TREE_LINE_RE.test(trimmed)) {
      treeLines.push(lines[idx].trimEnd());
      idx += 1;
      continue;
    }
    if (!trimmed) {
      let peek = idx + 1;
      while (peek < lines.length && !lines[peek].trim()) {
        peek += 1;
      }
      if (peek < lines.length && TREE_LINE_RE.test(lines[peek].trim())) {
        idx = peek;
        continue;
      }
    }
    break;
  }
  return {
    block: { type: "code_block", language: "text", code: treeLines.join("\n") },
    next: idx,
  };
}

function isBlockStart(lines: readonly string[], idx: number): boolean {
  const trimmed = lines[idx].trim();
  return (
    trimmed.startsWith("```") ||
    HEADING_RE.test(trimmed) ||
    DIVIDER_RE.test(trimmed) ||
    trimmed.startsWith(">") ||
    CHECKBOX_RE.test(trimmed) ||
    BULLET_RE.test(trimmed) ||
    NUMBERED_RE.test(trimmed) ||
    isTableStart(lines, idx) ||
    isTreeBlockStart(lines, idx)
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
      const level = heading[1].length as 1 | 2 | 3 | 4 | 5 | 6;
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
    if (isTableStart(lines, idx)) {
      const res = parseTableBlock(lines, idx);
      blocks.push(res.block);
      idx = res.next;
      continue;
    }
    if (isTreeBlockStart(lines, idx)) {
      const res = parseTreeBlock(lines, idx);
      blocks.push(res.block);
      idx = res.next;
      continue;
    }

    const paraLines: string[] = [trimmed];
    idx += 1;
    while (idx < lines.length) {
      const nextTrimmed = lines[idx].trim();
      if (!nextTrimmed || isBlockStart(lines, idx)) {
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

/** Estimate minimum horizontal width (px) so Android Text inside horizontal ScrollView won't wrap. */
export function computeMonospaceBlockMinWidth(text: string, charWidthPx = 7.4): number {
  if (!text) {
    return 0;
  }
  let maxCols = 0;
  for (const line of text.split(/\r\n?|\n/)) {
    let cols = 0;
    for (let i = 0; i < line.length; i += 1) {
      cols += line.charCodeAt(i) > 0x7f ? 1.35 : 1;
    }
    if (cols > maxCols) {
      maxCols = cols;
    }
  }
  return maxCols <= 0 ? 0 : Math.ceil(maxCols * charWidthPx + 12);
}

/** Compute shared aligned column widths (px) clamped to [96, 240] for Markdown tables. */
export function computeTableColumnWidths(
  headers: readonly InlineSpan[][],
  rows: readonly InlineSpan[][][],
): number[] {
  return headers.map((headerSpans, colIdx) => {
    let maxLen = spansToPlain(headerSpans).length;
    for (const row of rows) {
      const cell = row[colIdx];
      if (!cell) {
        continue;
      }
      const len = spansToPlain(cell).length;
      if (len > maxLen) {
        maxLen = len;
      }
    }
    return Math.min(240, Math.max(96, Math.ceil(maxLen * 7.4 + 24)));
  });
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
      if (block.items.some((item) => visitSpans(item.spans))) break;
    } else if (block.type === "table") {
      const headerHit = block.headers.some((cell) => visitSpans(cell));
      if (headerHit || block.rows.some((row) => row.some((cell) => visitSpans(cell)))) break;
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

export function humanizeToolName(toolName: string): string {
  const key = toolName.trim().toLowerCase();
  if (TOOL_ACTION_LABELS[key]) {
    return TOOL_ACTION_LABELS[key];
  }
  return key.replace(/[_-]+/g, " ").trim() || "running tools";
}

function joinNaturalActions(actions: readonly string[]): string {
  if (actions.length === 1) {
    return actions[0];
  }
  if (actions.length === 2) {
    return `${actions[0]} and ${actions[1]}`;
  }
  return `${actions.slice(0, -1).join(", ")}, and ${actions[actions.length - 1]}`;
}

export function formatToolSummaryLine(tools: readonly string[]): string | null {
  if (tools.length === 0) {
    return null;
  }
  const uniqueActions: string[] = [];
  for (const tool of tools) {
    const label = humanizeToolName(tool);
    if (!uniqueActions.includes(label)) {
      uniqueActions.push(label);
    }
  }
  const suffix = tools.length === 1 ? "in 1 step." : `(${tools.length} calls).`;
  const full = `Using tools for ${joinNaturalActions(uniqueActions)} ${suffix}`;
  if (full.split(/\s+/).length <= 18) {
    return full;
  }
  const compact = `Using tools for ${uniqueActions.slice(0, 2).join(", ")} and more ${suffix}`;
  return compact;
}

export function extractAgentToolActivity(rawText: string): AgentToolActivity {
  const tools: string[] = [];
  TOOL_LINE_RE.lastIndex = 0;
  const cleaned = rawText.replace(
    TOOL_LINE_RE,
    (full: string, toolName: string, offset: number, source: string) => {
      const trimmedName = toolName.trim();
      if (trimmedName) {
        tools.push(trimmedName);
      }
      const prevChar = offset > 0 ? source[offset - 1] : "";
      const nextChar = source[offset + full.length] ?? "";
      if (prevChar && prevChar !== "\n" && prevChar !== "\r" && nextChar && nextChar !== "\n" && nextChar !== "\r") {
        return "\n";
      }
      return "";
    },
  );
  const cleanMarkdown = cleaned.replace(/\n{3,}/g, "\n\n").trim();
  return {
    cleanMarkdown,
    tools,
    summaryLine: formatToolSummaryLine(tools),
  };
}
