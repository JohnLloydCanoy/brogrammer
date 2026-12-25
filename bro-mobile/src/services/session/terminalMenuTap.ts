export interface TerminalMenuRow {
  text: string;
  isWrapped: boolean;
}

export interface TerminalMenuTapResult {
  sequences: string[];
  startRow: number;
  endRow: number;
}

export const CURSOR_ROW_RE = /^(\s*)([❯▸›●>])\s+\S/;
export const NUMBERED_ROW_RE = /^\s*(\d+)[.)]\s+\S/;
export const CURSOR_NUMBERED_ROW_RE = /^\s*(?:[❯▸›●>]\s+)?(\d+)[.)]\s+\S/;
export const ALPHA_ROW_RE = /^\s*[a-zA-Z][.)]\s+\S/;
export const BULLET_ROW_RE = /^\s*[○◯◻☐☑✓·•\-*]\s+\S/;
export const DIVIDER_LINE_RE = /^[\s─━═\-_]{4,}$/;
export const OVERFLOW_ROW_RE = /^\s*[↓↑]\s+\d+\s+more\b/i;
export const TAB_COMPLETE_HINT_RE = /\btab\s+complete\b/i;
export const MENU_FOOTER_RE =
  /^\s*(?:↑\/↓|←\/→|enter\s+(?:select|confirm)|esc\s+(?:to\s+)?(?:cancel|skip|go\s+back|exit)|space\s+to\s+toggle|use\s+arrow\s+keys|keyboard:|tab\s+complete|\?\s+for\s+shortcuts|auto\s*[·•]|safe\s*[·•]|plan\s*[·•]|normal\s*[·•]|ctrl\+c\s+to\s+exit)/i;

function isMenuBoundary(row: TerminalMenuRow | undefined): boolean {
  if (!row) {
    return true;
  }
  if (row.isWrapped) {
    return false;
  }
  return !row.text || !row.text.trim() || DIVIDER_LINE_RE.test(row.text);
}

/**
 * Resolve a touch on a live PTY terminal screen row into arrow/confirm keystrokes,
 * grouping wrapped or continuation lines into logical menu options so multi-line
 * choices (e.g. `agy` `/grill-me` questions) compute exact option deltas.
 */
export function resolveTerminalMenuTap(
  rows: readonly TerminalMenuRow[],
  clickedRow: number,
): TerminalMenuTapResult | null {
  if (clickedRow < 0 || clickedRow >= rows.length) {
    return null;
  }
  const clicked = rows[clickedRow];
  if (
    isMenuBoundary(clicked) ||
    (!clicked.isWrapped && (OVERFLOW_ROW_RE.test(clicked.text) || MENU_FOOTER_RE.test(clicked.text)))
  ) {
    return null;
  }

  let blockStart = clickedRow;
  while (blockStart > 0 && !isMenuBoundary(rows[blockStart - 1])) {
    blockStart -= 1;
  }
  let blockEnd = clickedRow;
  while (blockEnd < rows.length - 1 && !isMenuBoundary(rows[blockEnd + 1])) {
    blockEnd += 1;
  }

  const cursors: Array<{ row: number; indent: number }> = [];
  for (let r = blockStart; r <= blockEnd; r += 1) {
    const row = rows[r];
    if (row.isWrapped) {
      continue;
    }
    const m = row.text.match(CURSOR_ROW_RE);
    if (m) {
      const end = row.text.indexOf(m[2], m[1].length) + 1;
      const rest = row.text.slice(end);
      const gap = rest.length - rest.trimStart().length;
      cursors.push({ row: r, indent: end + gap });
    }
  }

  if (cursors.length === 1) {
    const cur = cursors[0];
    const cursorIsNumbered = CURSOR_NUMBERED_ROW_RE.test(rows[cur.row].text);
    const items: Array<{ startRow: number; endRow: number; isCursor: boolean }> = [];

    for (let r = blockStart; r <= blockEnd; r += 1) {
      const row = rows[r];
      const text = row.text;
      if (!row.isWrapped && (OVERFLOW_ROW_RE.test(text) || MENU_FOOTER_RE.test(text))) {
        if (items.length > 0) {
          break;
        }
        continue;
      }
      const lead = text.length - text.trimStart().length;
      const isOptionStart =
        !row.isWrapped &&
        (CURSOR_ROW_RE.test(text) ||
          NUMBERED_ROW_RE.test(text) ||
          ALPHA_ROW_RE.test(text) ||
          BULLET_ROW_RE.test(text) ||
          (!cursorIsNumbered && lead >= Math.max(2, cur.indent)));

      if (isOptionStart) {
        items.push({ startRow: r, endRow: r, isCursor: r === cur.row });
      } else if (
        items.length > 0 &&
        (row.isWrapped || cursorIsNumbered || lead >= Math.max(2, cur.indent))
      ) {
        items[items.length - 1].endRow = r;
      }
    }

    const curItemIdx = items.findIndex((item) => item.isCursor);
    const clickedItemIdx = items.findIndex(
      (item) => clickedRow >= item.startRow && clickedRow <= item.endRow,
    );
    if (items.length >= 2 && curItemIdx >= 0 && clickedItemIdx >= 0) {
      const lastEnd = items[items.length - 1].endRow;
      let hasTabComplete = false;
      const scanLimit = Math.min(rows.length - 1, lastEnd + 6);
      for (let k = lastEnd + 1; k <= scanLimit; k += 1) {
        if (TAB_COMPLETE_HINT_RE.test(rows[k].text)) {
          hasTabComplete = true;
          break;
        }
      }
      const confirmKey = hasTabComplete ? "\t" : "\r";
      const delta = clickedItemIdx - curItemIdx;
      const sequences: string[] = [];
      if (delta !== 0) {
        const arrow = delta > 0 ? "\x1b[B" : "\x1b[A";
        for (let i = 0; i < Math.abs(delta); i += 1) {
          sequences.push(arrow);
        }
      }
      sequences.push(confirmKey);
      return {
        sequences,
        startRow: items[clickedItemIdx].startRow,
        endRow: items[clickedItemIdx].endRow,
      };
    }
  }

  // Fallback numbered-only list without a cursor marker.
  const numberedItems: Array<{ startRow: number; endRow: number; num: string }> = [];
  for (let r = blockStart; r <= blockEnd; r += 1) {
    const row = rows[r];
    if (!row.isWrapped && (OVERFLOW_ROW_RE.test(row.text) || MENU_FOOTER_RE.test(row.text))) {
      if (numberedItems.length > 0) {
        break;
      }
      continue;
    }
    const nm = !row.isWrapped ? row.text.match(NUMBERED_ROW_RE) : null;
    if (nm) {
      numberedItems.push({ startRow: r, endRow: r, num: nm[1] });
    } else if (numberedItems.length > 0) {
      numberedItems[numberedItems.length - 1].endRow = r;
    }
  }

  const clickedNumIdx = numberedItems.findIndex(
    (item) => clickedRow >= item.startRow && clickedRow <= item.endRow,
  );
  if (numberedItems.length >= 2 && clickedNumIdx >= 0) {
    const hit = numberedItems[clickedNumIdx];
    return {
      sequences: [`${hit.num}\r`],
      startRow: hit.startRow,
      endRow: hit.endRow,
    };
  }

  return null;
}
