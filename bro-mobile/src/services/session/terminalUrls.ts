export const MAX_TERMINAL_URL_LENGTH = 4096;
export const URL_TAP_COL_MARGIN = 2;
export const URL_SCAN_WINDOW_ROWS = 15;

export interface TerminalUrlBufferRow {
  text: string;
  isWrapped: boolean;
}

export interface DetectedTerminalUrl {
  url: string;
  startRow: number;
  endRow: number;
  startCol: number;
  endCol: number;
}

export const TERMINAL_URL_MATCH_RE = /https?:\/\/[^\s\u2500-\u257F<>"']+/gi;
export const TERMINAL_URL_OPEN_END_RE = /https?:\/\/[^\s\u2500-\u257F<>"']+$/i;
export const TERMINAL_URL_CHAR_START_RE = /^[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]/;
export const TERMINAL_URL_CHAR_END_RE = /[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]$/;
export const TERMINAL_URL_SCHEME_START_RE = /^https?:\/\//i;
export const TERMINAL_URL_PROMPT_START_RE = /^[>$#]\s/;
export const TERMINAL_URL_EDGE_TRIM_RE = /^[\s\u2500-\u257F]+|[\s\u2500-\u257F]+$/g;
export const TERMINAL_URL_TRAILING_PUNCT_RE = /[\u2500-\u257F,.;:!?'"`>]+$/;

const LOCALHOST_NAMES = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1", "[::1]"]);

function countChar(text: string, ch: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === ch) {
      count += 1;
    }
  }
  return count;
}

export function trimTerminalUrl(raw: string): string {
  let cleaned = raw.replace(TERMINAL_URL_EDGE_TRIM_RE, "");
  let prev = "";
  while (cleaned !== prev) {
    prev = cleaned;
    cleaned = cleaned.replace(TERMINAL_URL_TRAILING_PUNCT_RE, "");
    while (cleaned.endsWith(")") && countChar(cleaned, ")") > countChar(cleaned, "(")) {
      cleaned = cleaned.slice(0, -1);
    }
    while (cleaned.endsWith("]") && countChar(cleaned, "]") > countChar(cleaned, "[")) {
      cleaned = cleaned.slice(0, -1);
    }
    while (cleaned.endsWith("}") && countChar(cleaned, "}") > countChar(cleaned, "{")) {
      cleaned = cleaned.slice(0, -1);
    }
  }
  return cleaned;
}

export function normalizeTerminalUrl(raw: string): string | null {
  if (!raw) {
    return null;
  }
  const cleaned = trimTerminalUrl(raw);
  if (!cleaned || cleaned.length > MAX_TERMINAL_URL_LENGTH) {
    return null;
  }
  try {
    const parsed = new URL(cleaned);
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || !parsed.hostname) {
      return null;
    }
    return cleaned;
  } catch {
    return null;
  }
}

export function rewriteLocalhostUrlForHost(
  url: string,
  hostIp: string | undefined,
): string | null {
  const trimmedHost = hostIp?.trim() ?? "";
  if (!trimmedHost || LOCALHOST_NAMES.has(trimmedHost.toLowerCase())) {
    return null;
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (!LOCALHOST_NAMES.has(parsed.hostname.toLowerCase())) {
      return null;
    }
    parsed.hostname =
      trimmedHost.includes(":") && !trimmedHost.startsWith("[")
        ? `[${trimmedHost}]`
        : trimmedHost;
    return parsed.toString();
  } catch {
    return null;
  }
}

function isHardWrapCandidate(prevText: string, nextText: string, cols: number): boolean {
  const prevTrimmed = prevText.replace(/[ \t]+$/, "");
  if (prevTrimmed.length < Math.max(1, cols - 1)) {
    return false;
  }
  if (!TERMINAL_URL_CHAR_END_RE.test(prevTrimmed)) {
    return false;
  }
  if (!TERMINAL_URL_CHAR_START_RE.test(nextText)) {
    return false;
  }
  if (TERMINAL_URL_SCHEME_START_RE.test(nextText) || TERMINAL_URL_PROMPT_START_RE.test(nextText)) {
    return false;
  }
  return true;
}

interface StitchedSegment {
  row: number;
  text: string;
  startOffset: number;
  endOffset: number;
}

function buildStitchedWindow(
  rows: readonly TerminalUrlBufferRow[],
  cols: number,
  startRow: number,
  maxRow: number,
): { stitched: string; segments: StitchedSegment[] } {
  let stitched = "";
  const segments: StitchedSegment[] = [];

  for (let r = startRow; r <= maxRow; r += 1) {
    const rawText = rows[r].text;
    const hasNext = r < maxRow;
    const softNext = hasNext && rows[r + 1].isWrapped;
    const trimmedCurrent = rawText.replace(/[ \t]+$/, "");
    const hardNext =
      hasNext &&
      !softNext &&
      isHardWrapCandidate(rawText, rows[r + 1].text, cols) &&
      TERMINAL_URL_OPEN_END_RE.test(stitched + trimmedCurrent);

    const rowText = hardNext ? trimmedCurrent : rawText;
    const startOffset = stitched.length;
    stitched += rowText;
    segments.push({
      row: r,
      text: rowText,
      startOffset,
      endOffset: stitched.length,
    });

    if (!softNext && !hardNext) {
      break;
    }
  }

  return { stitched, segments };
}

function locateOffset(segments: readonly StitchedSegment[], offset: number): { row: number; col: number } {
  const last = segments[segments.length - 1];
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (offset >= seg.startOffset && offset < seg.endOffset) {
      return { row: seg.row, col: offset - seg.startOffset };
    }
  }
  return { row: last.row, col: Math.max(0, last.text.length - 1) };
}

export function resolveTerminalUrlTap(
  rows: readonly TerminalUrlBufferRow[],
  cols: number,
  clickedRow: number,
  clickedCol: number,
): DetectedTerminalUrl | null {
  if (clickedRow < 0 || clickedRow >= rows.length || cols <= 0) {
    return null;
  }

  const minRow = Math.max(0, clickedRow - URL_SCAN_WINDOW_ROWS);
  const maxRow = Math.min(rows.length - 1, clickedRow + URL_SCAN_WINDOW_ROWS);

  let startRow = clickedRow;
  while (startRow > minRow) {
    const curr = rows[startRow];
    const prev = rows[startRow - 1];
    if (curr.isWrapped || isHardWrapCandidate(prev.text, curr.text, cols)) {
      startRow -= 1;
    } else {
      break;
    }
  }

  let { stitched, segments } = buildStitchedWindow(rows, cols, startRow, maxRow);
  let clickedSeg = segments.find((s) => s.row === clickedRow);
  if (!clickedSeg) {
    ({ stitched, segments } = buildStitchedWindow(rows, cols, clickedRow, maxRow));
    clickedSeg = segments.find((s) => s.row === clickedRow);
  }
  if (!clickedSeg) {
    return null;
  }

  const clampedCol = Math.max(0, Math.min(clickedCol, clickedSeg.text.length));
  const clickedOffset = clickedSeg.startOffset + clampedCol;

  const matcher = new RegExp(TERMINAL_URL_MATCH_RE.source, "gi");
  let exactHit: { url: string; start: number; end: number } | null = null;
  let nearHit: { url: string; start: number; end: number; distance: number } | null = null;

  let match: RegExpExecArray | null;
  while ((match = matcher.exec(stitched)) !== null) {
    const url = normalizeTerminalUrl(match[0]);
    if (!url) {
      continue;
    }
    const cleanStart = match.index;
    const cleanEnd = cleanStart + url.length;
    if (clickedOffset >= cleanStart && clickedOffset < cleanEnd) {
      exactHit = { url, start: cleanStart, end: cleanEnd };
      break;
    }
    if (
      clickedOffset >= cleanStart - URL_TAP_COL_MARGIN &&
      clickedOffset <= cleanEnd + URL_TAP_COL_MARGIN
    ) {
      const distance =
        clickedOffset < cleanStart ? cleanStart - clickedOffset : clickedOffset - (cleanEnd - 1);
      if (!nearHit || distance < nearHit.distance) {
        nearHit = { url, start: cleanStart, end: cleanEnd, distance };
      }
    }
  }

  const hit = exactHit ?? nearHit;
  if (!hit) {
    return null;
  }

  const startPos = locateOffset(segments, hit.start);
  const endPos = locateOffset(segments, hit.end - 1);
  return {
    url: hit.url,
    startRow: startPos.row,
    endRow: endPos.row,
    startCol: startPos.col,
    endCol: endPos.col + 1,
  };
}
