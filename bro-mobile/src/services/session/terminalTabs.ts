import type { TerminalProvider, TerminalTabInfo } from "../../types/protocol";

export const MAX_TERMINAL_TABS = 6;
export const MAX_TAB_BUFFER_CHARS = 262_144;

export const PROVIDER_TAB_SHORT_LABELS: Record<TerminalProvider, string> = {
  shell: "Shell",
  agy: "AGY",
  claude: "Claude",
  codex: "Codex",
};

/** Format a compact readable tab label, numbering only when 2+ tabs share a provider. */
export function formatTerminalTabLabel(
  tab: TerminalTabInfo,
  tabs: readonly TerminalTabInfo[],
): string {
  const base = PROVIDER_TAB_SHORT_LABELS[tab.provider];
  const sameProvider = tabs.filter((item) => item.provider === tab.provider);
  if (sameProvider.length < 2) {
    return base;
  }
  const index = sameProvider.findIndex((item) => item.tab_id === tab.tab_id);
  return `${base} ${index >= 0 ? index + 1 : 1}`;
}

export interface QuickKeySpec {
  id: string;
  label: string;
  data: string;
  accessibilityLabel: string;
}

export const QUICK_KEYS: readonly QuickKeySpec[] = [
  { id: "ctrl_c", label: "Ctrl+C", data: "\x03", accessibilityLabel: "Send Ctrl+C" },
  { id: "esc", label: "Esc", data: "\x1b", accessibilityLabel: "Send Escape" },
  { id: "tab", label: "Tab", data: "\t", accessibilityLabel: "Send Tab" },
  { id: "up", label: "↑", data: "\x1b[A", accessibilityLabel: "Send Up Arrow" },
  { id: "down", label: "↓", data: "\x1b[B", accessibilityLabel: "Send Down Arrow" },
  { id: "backspace", label: "⌫", data: "\x7f", accessibilityLabel: "Send Backspace" },
  { id: "enter", label: "Enter", data: "\r", accessibilityLabel: "Send Enter" },
];

export interface TerminalTabsState {
  tabs: TerminalTabInfo[];
  activeTabId: string | null;
  buffers: Record<string, string>;
}

export function createInitialTerminalTabsState(): TerminalTabsState {
  return {
    tabs: [],
    activeTabId: null,
    buffers: {},
  };
}

export function applyTerminalList(
  state: TerminalTabsState,
  terminals: readonly TerminalTabInfo[],
  options?: { selectNewest?: boolean },
): TerminalTabsState {
  const nextTabs = [...terminals];
  const prevIds = new Set(state.tabs.map((t) => t.tab_id));
  const validIds = new Set(nextTabs.map((t) => t.tab_id));
  const nextBuffers: Record<string, string> = {};
  for (const [tabId, text] of Object.entries(state.buffers)) {
    if (validIds.has(tabId)) {
      nextBuffers[tabId] = text;
    }
  }
  let newestTabId: string | null = null;
  if (options?.selectNewest) {
    for (let i = nextTabs.length - 1; i >= 0; i -= 1) {
      if (!prevIds.has(nextTabs[i].tab_id)) {
        newestTabId = nextTabs[i].tab_id;
        break;
      }
    }
  }
  const activeTabId =
    newestTabId ??
    (state.activeTabId && validIds.has(state.activeTabId)
      ? state.activeTabId
      : (nextTabs[0]?.tab_id ?? null));
  return {
    tabs: nextTabs,
    activeTabId,
    buffers: nextBuffers,
  };
}

export function appendTerminalOutput(
  buffers: Record<string, string>,
  tabId: string,
  data: string,
): Record<string, string> {
  if (!data) {
    return buffers;
  }
  const combined = (buffers[tabId] ?? "") + data;
  const capped =
    combined.length > MAX_TAB_BUFFER_CHARS
      ? combined.slice(combined.length - MAX_TAB_BUFFER_CHARS)
      : combined;
  return {
    ...buffers,
    [tabId]: capped,
  };
}

export function replaceTerminalOutput(
  buffers: Record<string, string>,
  tabId: string,
  data: string,
): Record<string, string> {
  const capped =
    data.length > MAX_TAB_BUFFER_CHARS
      ? data.slice(data.length - MAX_TAB_BUFFER_CHARS)
      : data;
  if (buffers[tabId] === capped) {
    return buffers;
  }
  return {
    ...buffers,
    [tabId]: capped,
  };
}

export function clearTerminalBuffer(
  buffers: Record<string, string>,
  tabId: string,
): Record<string, string> {
  if (!(tabId in buffers) || buffers[tabId] === "") {
    return buffers;
  }
  return {
    ...buffers,
    [tabId]: "",
  };
}

export function applyTerminalProviderChanged(
  tabs: readonly TerminalTabInfo[],
  tabId: string,
  provider: TerminalProvider,
): TerminalTabInfo[] {
  return tabs.map((tab) => (tab.tab_id === tabId ? { ...tab, provider } : tab));
}

export function applyTerminalExited(
  tabs: readonly TerminalTabInfo[],
  tabId: string,
  exitCode: number,
): TerminalTabInfo[] {
  return tabs.map((tab) =>
    tab.tab_id === tabId ? { ...tab, status: "exited", exit_code: exitCode } : tab,
  );
}

export function applyTerminalResize(
  tabs: readonly TerminalTabInfo[],
  tabId: string,
  cols: number,
  rows: number,
): TerminalTabInfo[] {
  let changed = false;
  const next = tabs.map((tab) => {
    if (tab.tab_id !== tabId) {
      return tab;
    }
    if (tab.cols === cols && tab.rows === rows) {
      return tab;
    }
    changed = true;
    return { ...tab, cols, rows };
  });
  return changed ? next : (tabs as TerminalTabInfo[]);
}

export function applyTerminalClosed(
  state: TerminalTabsState,
  tabId: string,
): TerminalTabsState {
  const closedIndex = state.tabs.findIndex((t) => t.tab_id === tabId);
  if (closedIndex === -1) {
    return state;
  }
  const nextTabs = state.tabs.filter((t) => t.tab_id !== tabId);
  const nextBuffers = { ...state.buffers };
  delete nextBuffers[tabId];

  let nextActiveId = state.activeTabId;
  if (state.activeTabId === tabId) {
    const fallback = nextTabs[Math.min(closedIndex, nextTabs.length - 1)];
    nextActiveId = fallback ? fallback.tab_id : null;
  }
  return {
    tabs: nextTabs,
    activeTabId: nextActiveId,
    buffers: nextBuffers,
  };
}

const CURSOR_ROW_RE = /^(\s*)([❯▸›●>])\s+\S/;
const NUMBERED_ROW_RE = /^\s*(\d+)[.)]\s+\S/;
const ALPHA_ROW_RE = /^\s*[a-zA-Z][.)]\s+\S/;
const BULLET_ROW_RE = /^\s*[○◯◻☐☑✓·•\-*]\s+\S/;

function isCursorSiblingRow(line: string, textIndent: number): boolean {
  if (!line.trim()) {
    return false;
  }
  if (
    CURSOR_ROW_RE.test(line) ||
    NUMBERED_ROW_RE.test(line) ||
    ALPHA_ROW_RE.test(line) ||
    BULLET_ROW_RE.test(line)
  ) {
    return true;
  }
  const leadingSpaces = line.length - line.trimStart().length;
  return leadingSpaces >= Math.max(2, textIndent);
}

/**
 * Resolve a tapped terminal row into ANSI arrow/enter or numbered choice sequences.
 * Returns null when the row is blank, non-interactive, or ambiguous.
 */
export function resolveTerminalMenuTap(
  lines: readonly string[],
  clickedRow: number,
): string[] | null {
  if (clickedRow < 0 || clickedRow >= lines.length) {
    return null;
  }
  const clickedLine = lines[clickedRow];
  if (!clickedLine || !clickedLine.trim()) {
    return null;
  }

  // First check for a cursor-arrow menu containing the clicked row.
  let blockStart = clickedRow;
  while (blockStart > 0 && lines[blockStart - 1]?.trim()) {
    blockStart -= 1;
  }
  let blockEnd = clickedRow;
  while (blockEnd < lines.length - 1 && lines[blockEnd + 1]?.trim()) {
    blockEnd += 1;
  }

  const cursorRows: Array<{ row: number; textIndent: number }> = [];
  for (let row = blockStart; row <= blockEnd; row += 1) {
    const match = lines[row].match(CURSOR_ROW_RE);
    if (match) {
      const markerEnd = lines[row].indexOf(match[2], match[1].length) + 1;
      const rest = lines[row].slice(markerEnd);
      const gap = rest.length - rest.trimStart().length;
      cursorRows.push({ row, textIndent: markerEnd + gap });
    }
  }

  if (cursorRows.length === 1) {
    const cursor = cursorRows[0];
    // Expand contiguous option rows matching the cursor row's style/indentation.
    let menuStart = cursor.row;
    while (menuStart > blockStart && isCursorSiblingRow(lines[menuStart - 1], cursor.textIndent)) {
      menuStart -= 1;
    }
    let menuEnd = cursor.row;
    while (menuEnd < blockEnd && isCursorSiblingRow(lines[menuEnd + 1], cursor.textIndent)) {
      menuEnd += 1;
    }
    if (menuEnd > menuStart && clickedRow >= menuStart && clickedRow <= menuEnd) {
      const delta = clickedRow - cursor.row;
      if (delta === 0) {
        return ["\r"];
      }
      const key = delta > 0 ? "\x1b[B" : "\x1b[A";
      const sequences = Array<string>(Math.abs(delta)).fill(key);
      sequences.push("\r");
      return sequences;
    }
  }

  // Next check for a contiguous numbered choice list without a cursor marker.
  const clickedNumber = clickedLine.match(NUMBERED_ROW_RE);
  if (clickedNumber) {
    let listStart = clickedRow;
    while (listStart > blockStart && NUMBERED_ROW_RE.test(lines[listStart - 1])) {
      listStart -= 1;
    }
    let listEnd = clickedRow;
    while (listEnd < blockEnd && NUMBERED_ROW_RE.test(lines[listEnd + 1])) {
      listEnd += 1;
    }
    if (listEnd > listStart) {
      return [`${clickedNumber[1]}\r`];
    }
  }

  return null;
}

// xterm.js auto-generated query replies (DA1/DA2/DECRQM/DA3/XTVERSION/OSC colors)
// that ConPTY/shells echo as literal text (e.g. "[?1;2c") when received late or replayed.
export const TERMINAL_AUTO_REPLY_RE =
  /^(?:\x1b\[\?[\d;]*c|\x1b\[>[\d;]*c|\x1b\[\??\d+;\d+\$y|\x1bP(?:!\||>\|)[^\x1b]*(?:\x1b\\|\x07)|\x1b\]1[012];rgb:[^\x07\x1b]*(?:\x07|\x1b\\))$/;

export const TERMINAL_REPLAY_REPLY_RE = /^\x1b\[\??\d+(?:;\d+)?[Rn]$/;

export interface TerminalBufferSnapshot {
  text: string;
  generation: number;
  totalAppended: number;
}

export type TerminalBufferEvent =
  | {
      kind: "append";
      data: string;
      generation: number;
      totalAppended: number;
    }
  | {
      kind: "replace";
      data: string;
      generation: number;
      totalAppended: number;
    };

export type TerminalBufferListener = (event: TerminalBufferEvent) => void;

export interface TerminalBufferStore {
  getSnapshot: (tabId: string) => TerminalBufferSnapshot;
  getText: (tabId: string) => string;
  append: (tabId: string, data: string) => void;
  replace: (tabId: string, data: string) => void;
  clear: (tabId: string) => void;
  prune: (validTabIds: ReadonlySet<string>) => void;
  remove: (tabId: string) => void;
  clearAll: () => void;
  subscribe: (tabId: string, listener: TerminalBufferListener) => () => void;
}

const EMPTY_BUFFER_SNAPSHOT: TerminalBufferSnapshot = {
  text: "",
  generation: 0,
  totalAppended: 0,
};

/** Mutable per-tab PTY ring buffer store so streaming output avoids React re-renders. */
export function createTerminalBufferStore(
  maxChars: number = MAX_TAB_BUFFER_CHARS,
): TerminalBufferStore {
  const entries = new Map<string, TerminalBufferSnapshot>();
  const listeners = new Map<string, Set<TerminalBufferListener>>();

  function notify(tabId: string, event: TerminalBufferEvent): void {
    const subs = listeners.get(tabId);
    if (!subs || subs.size === 0) {
      return;
    }
    for (const listener of Array.from(subs)) {
      listener(event);
    }
  }

  return {
    getSnapshot(tabId: string): TerminalBufferSnapshot {
      return entries.get(tabId) ?? EMPTY_BUFFER_SNAPSHOT;
    },

    getText(tabId: string): string {
      return entries.get(tabId)?.text ?? "";
    },

    append(tabId: string, data: string): void {
      if (!data) {
        return;
      }
      const prev = entries.get(tabId) ?? EMPTY_BUFFER_SNAPSHOT;
      const combined = prev.text + data;
      const text =
        combined.length > maxChars ? combined.slice(combined.length - maxChars) : combined;
      const totalAppended = prev.totalAppended + data.length;
      const next: TerminalBufferSnapshot = {
        text,
        generation: prev.generation,
        totalAppended,
      };
      entries.set(tabId, next);
      notify(tabId, {
        kind: "append",
        data,
        generation: next.generation,
        totalAppended: next.totalAppended,
      });
    },

    replace(tabId: string, data: string): void {
      const capped = data.length > maxChars ? data.slice(data.length - maxChars) : data;
      const prev = entries.get(tabId);
      if (prev && prev.text === capped) {
        return;
      }
      const next: TerminalBufferSnapshot = {
        text: capped,
        generation: (prev?.generation ?? 0) + 1,
        totalAppended: capped.length,
      };
      entries.set(tabId, next);
      notify(tabId, {
        kind: "replace",
        data: capped,
        generation: next.generation,
        totalAppended: next.totalAppended,
      });
    },

    clear(tabId: string): void {
      const prev = entries.get(tabId);
      const next: TerminalBufferSnapshot = {
        text: "",
        generation: (prev?.generation ?? 0) + 1,
        totalAppended: 0,
      };
      entries.set(tabId, next);
      notify(tabId, {
        kind: "replace",
        data: "",
        generation: next.generation,
        totalAppended: 0,
      });
    },

    prune(validTabIds: ReadonlySet<string>): void {
      for (const tabId of Array.from(entries.keys())) {
        if (!validTabIds.has(tabId)) {
          entries.delete(tabId);
          listeners.delete(tabId);
        }
      }
    },

    remove(tabId: string): void {
      entries.delete(tabId);
      listeners.delete(tabId);
    },

    clearAll(): void {
      entries.clear();
      listeners.clear();
    },

    subscribe(tabId: string, listener: TerminalBufferListener): () => void {
      let subs = listeners.get(tabId);
      if (!subs) {
        subs = new Set();
        listeners.set(tabId, subs);
      }
      subs.add(listener);
      return () => {
        const current = listeners.get(tabId);
        if (!current) {
          return;
        }
        current.delete(listener);
        if (current.size === 0) {
          listeners.delete(tabId);
        }
      };
    },
  };
}

export function isSuppressedTerminalReply(data: string, isReplaying: boolean): boolean {
  if (TERMINAL_AUTO_REPLY_RE.test(data)) {
    return true;
  }
  return isReplaying && TERMINAL_REPLAY_REPLY_RE.test(data);
}
