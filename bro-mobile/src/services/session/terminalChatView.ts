import { TERMINAL_URL_MATCH_RE, normalizeTerminalUrl } from "./terminalUrls";
import type {
  ChatInteraction,
  ChatMeta,
  ChatTurnBlock,
  ChatTurnEntry,
  TerminalChatPatch,
  TerminalChatState,
  TerminalProvider,
} from "../../types/protocol";
import type { TerminalBufferSnapshot } from "./terminalTabs";

export type TabViewMode = "chat" | "terminal";

export const TERMINAL_RESIZE_DEBOUNCE_MS = 220;
export const TERMINAL_MIN_CONTAINER_DELTA_PX = 2;
export const JUMP_TO_BOTTOM_THRESHOLD_PX = 80;
export const PROGRAMMATIC_SCROLL_GRACE_MS = 600;
export const CHAT_LIST_VERTICAL_PADDING_PX = 28;
export const ANCHORED_TURN_BOTTOM_OFFSET_PX = 18;

const SILENT_CLI_COMMANDS = new Set(["/model", "/effort"]);

export interface PendingOptimisticTurn {
  turn: ChatTurnEntry;
  baselineTurnCount: number;
  baselineLastTurnId: string | null;
}

export function isSilentCliPrompt(text: string, provider: TerminalProvider): boolean {
  if (provider === "shell") {
    return false;
  }
  const first = text.trim().split(/\s+/, 1)[0]?.toLowerCase() ?? "";
  return SILENT_CLI_COMMANDS.has(first);
}

export function createOptimisticChatTurn(params: {
  id: string;
  input: string;
  provider: TerminalProvider;
}): ChatTurnEntry {
  return {
    id: params.id,
    input: params.input.trim(),
    output: {
      kind: "loading",
      activity: params.provider === "shell" ? "Running..." : "Thinking...",
    },
  };
}

export function shouldClearOptimisticTurn(
  pending: PendingOptimisticTurn,
  hostTurns: readonly ChatTurnEntry[],
  options?: {
    hasActiveInteraction?: boolean;
    tabExited?: boolean;
    hasError?: boolean;
  },
): boolean {
  if (options?.tabExited || options?.hasError || options?.hasActiveInteraction) {
    return true;
  }
  if (hostTurns.length > pending.baselineTurnCount) {
    return true;
  }
  const last = hostTurns.length > 0 ? hostTurns[hostTurns.length - 1] : null;
  if (
    last !== null &&
    last.id !== pending.baselineLastTurnId &&
    last.input.trim() === pending.turn.input.trim()
  ) {
    return true;
  }
  return false;
}

export function mergeOptimisticTurn(
  hostTurns: readonly ChatTurnEntry[],
  pending: PendingOptimisticTurn | null,
): readonly ChatTurnEntry[] {
  if (!pending || shouldClearOptimisticTurn(pending, hostTurns)) {
    return hostTurns;
  }
  return [...hostTurns, pending.turn];
}

export function computeAnchoredTurnMinHeight(
  viewportHeight: number,
  bottomOffsetPx: number = ANCHORED_TURN_BOTTOM_OFFSET_PX,
): number {
  if (!Number.isFinite(viewportHeight) || viewportHeight <= bottomOffsetPx) {
    return 0;
  }
  return Math.floor(viewportHeight - bottomOffsetPx);
}

export interface FollowBottomScrollInput {
  contentHeight: number;
  offsetY: number;
  viewportHeight: number;
  ignoreUnpinUntilMs: number;
  nowMs?: number;
  thresholdPx?: number;
}

export interface FollowBottomScrollResult {
  nearBottom: boolean;
  showJumpToBottom: boolean;
}

export function resolveFollowBottomOnScroll(
  input: FollowBottomScrollInput,
): FollowBottomScrollResult {
  const nowMs = input.nowMs ?? Date.now();
  if (nowMs < input.ignoreUnpinUntilMs) {
    return { nearBottom: true, showJumpToBottom: false };
  }
  const thresholdPx = input.thresholdPx ?? JUMP_TO_BOTTOM_THRESHOLD_PX;
  const distanceFromBottom =
    input.contentHeight - (input.offsetY + input.viewportHeight);
  return {
    nearBottom: distanceFromBottom < thresholdPx,
    showJumpToBottom: shouldShowJumpToBottom(
      {
        contentHeight: input.contentHeight,
        offsetY: input.offsetY,
        viewportHeight: input.viewportHeight,
      },
      thresholdPx,
    ),
  };
}

export function shouldShowJumpToBottom(
  metrics: { contentHeight: number; offsetY: number; viewportHeight: number },
  thresholdPx: number = JUMP_TO_BOTTOM_THRESHOLD_PX,
): boolean {
  const { contentHeight, offsetY, viewportHeight } = metrics;
  if (
    !Number.isFinite(contentHeight) ||
    !Number.isFinite(offsetY) ||
    !Number.isFinite(viewportHeight) ||
    viewportHeight <= 0
  ) {
    return false;
  }
  if (contentHeight <= viewportHeight + thresholdPx) {
    return false;
  }
  return contentHeight - (offsetY + viewportHeight) >= thresholdPx;
}

export interface WebViewSyncState {
  tabId: string | null;
  generation: number;
  totalAppended: number;
}

export type WebViewSyncAction =
  | { kind: "noop" }
  | { kind: "write"; data: string; nextSynced: WebViewSyncState }
  | { kind: "reset"; data: string; nextSynced: WebViewSyncState };

export function resolveWebViewSyncAction(
  synced: WebViewSyncState,
  tabId: string | null,
  snapshot: TerminalBufferSnapshot,
  forceReset: boolean,
): WebViewSyncAction {
  if (!tabId) {
    if (synced.tabId !== null || synced.totalAppended > 0) {
      return {
        kind: "reset",
        data: "",
        nextSynced: { tabId: null, generation: 0, totalAppended: 0 },
      };
    }
    return { kind: "noop" };
  }
  const nextSynced: WebViewSyncState = {
    tabId,
    generation: snapshot.generation,
    totalAppended: snapshot.totalAppended,
  };
  if (
    forceReset ||
    synced.tabId !== tabId ||
    synced.generation !== snapshot.generation ||
    snapshot.totalAppended < synced.totalAppended
  ) {
    return { kind: "reset", data: snapshot.text, nextSynced };
  }
  const missed = snapshot.totalAppended - synced.totalAppended;
  if (missed === 0) {
    return { kind: "noop" };
  }
  if (missed <= snapshot.text.length) {
    return {
      kind: "write",
      data: snapshot.text.slice(snapshot.text.length - missed),
      nextSynced,
    };
  }
  return { kind: "reset", data: snapshot.text, nextSynced };
}

function areStringArraysEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

function areChatMetaEqual(a: ChatMeta, b: ChatMeta): boolean {
  return (
    a.provider === b.provider &&
    a.is_alternate_buffer === b.is_alternate_buffer &&
    (a.model ?? null) === (b.model ?? null) &&
    (a.effort ?? null) === (b.effort ?? null) &&
    (a.mode ?? null) === (b.mode ?? null) &&
    (a.notice ?? null) === (b.notice ?? null)
  );
}

function areChatBlocksEqual(
  a: ChatTurnBlock | null | undefined,
  b: ChatTurnBlock | null | undefined,
): boolean {
  const left = a ?? null;
  const right = b ?? null;
  if (left === right) {
    return true;
  }
  if (!left || !right || left.kind !== right.kind) {
    return false;
  }
  switch (left.kind) {
    case "output":
      return (
        right.kind === "output" &&
        left.format === right.format &&
        left.text === right.text &&
        (left.thought_meta ?? null) === (right.thought_meta ?? null)
      );
    case "loading":
      return right.kind === "loading" && (left.activity ?? null) === (right.activity ?? null);
    case "startup":
      return right.kind === "startup" && left.text === right.text;
    case "raw_fallback":
      return (
        right.kind === "raw_fallback" &&
        left.text === right.text &&
        (left.reason ?? null) === (right.reason ?? null)
      );
  }
}

function areChatTurnsEqual(a: ChatTurnEntry, b: ChatTurnEntry): boolean {
  return a.id === b.id && a.input === b.input && areChatBlocksEqual(a.output, b.output);
}

function areChatInteractionsEqual(
  a: ChatInteraction | null | undefined,
  b: ChatInteraction | null | undefined,
): boolean {
  const left = a ?? null;
  const right = b ?? null;
  if (left === right) {
    return true;
  }
  if (!left || !right || left.kind !== right.kind) {
    return false;
  }
  switch (left.kind) {
    case "raw_fallback":
      return (
        right.kind === "raw_fallback" &&
        left.text === right.text &&
        (left.reason ?? null) === (right.reason ?? null)
      );
    case "write_in":
      return (
        right.kind === "write_in" &&
        left.title === right.title &&
        (left.prompt_text ?? null) === (right.prompt_text ?? null) &&
        (left.placeholder ?? null) === (right.placeholder ?? null) &&
        left.masked === right.masked &&
        (left.dismiss_sequence ?? null) === (right.dismiss_sequence ?? null)
      );
    case "choice":
      return (
        right.kind === "choice" &&
        left.title === right.title &&
        (left.dismiss_sequence ?? null) === (right.dismiss_sequence ?? null) &&
        left.options.length === right.options.length &&
        left.options.every((opt, i) => {
          const other = right.options[i];
          return (
            opt.label === other.label &&
            Boolean(opt.selected) === Boolean(other.selected) &&
            Boolean(opt.current) === Boolean(other.current) &&
            areStringArraysEqual(opt.sequences, other.sequences)
          );
        })
      );
    case "multi_choice":
      return (
        right.kind === "multi_choice" &&
        left.title === right.title &&
        left.confirm_sequence === right.confirm_sequence &&
        (left.dismiss_sequence ?? null) === (right.dismiss_sequence ?? null) &&
        left.options.length === right.options.length &&
        left.options.every((opt, i) => {
          const other = right.options[i];
          return (
            opt.label === other.label &&
            opt.checked === other.checked &&
            Boolean(opt.highlighted) === Boolean(other.highlighted) &&
            areStringArraysEqual(opt.toggle_sequences, other.toggle_sequences)
          );
        })
      );
    case "recurring_choice":
      return (
        right.kind === "recurring_choice" &&
        left.title === right.title &&
        (left.step_label ?? null) === (right.step_label ?? null) &&
        left.confirm_sequence === right.confirm_sequence &&
        (left.dismiss_sequence ?? null) === (right.dismiss_sequence ?? null) &&
        left.options.length === right.options.length &&
        left.options.every((opt, i) => {
          const other = right.options[i];
          return (
            opt.label === other.label &&
            Boolean(opt.current) === Boolean(other.current) &&
            Boolean(opt.highlighted) === Boolean(other.highlighted) &&
            areStringArraysEqual(opt.sequences, other.sequences)
          );
        }) &&
        left.controls.length === right.controls.length &&
        left.controls.every((ctrl, i) => {
          const other = right.controls[i];
          return (
            ctrl.id === other.id &&
            ctrl.label === other.label &&
            ctrl.value === other.value &&
            Boolean(ctrl.focused) === Boolean(other.focused) &&
            areStringArraysEqual(ctrl.prev_sequences, other.prev_sequences) &&
            areStringArraysEqual(ctrl.next_sequences, other.next_sequences)
          );
        })
      );
  }
}

/** Preserve object references for unchanged turns and metadata across full state snapshots. */
export function reconcileTerminalChatState(
  prev: TerminalChatState | null,
  next: TerminalChatState,
): TerminalChatState {
  if (!prev || prev.tab_id !== next.tab_id) {
    return next;
  }
  const meta = areChatMetaEqual(prev.meta, next.meta) ? prev.meta : next.meta;
  const leadingBlock = areChatBlocksEqual(prev.leading_block, next.leading_block)
    ? (prev.leading_block ?? null)
    : (next.leading_block ?? null);
  const activeInteraction = areChatInteractionsEqual(
    prev.active_interaction,
    next.active_interaction,
  )
    ? (prev.active_interaction ?? null)
    : (next.active_interaction ?? null);

  const prevById = new Map<string, ChatTurnEntry>();
  for (const turn of prev.turns) {
    prevById.set(turn.id, turn);
  }

  let turnsSame = next.turns.length === prev.turns.length;
  const reconciledTurns = next.turns.map((turn, idx) => {
    const existing = prevById.get(turn.id);
    const chosen = existing && areChatTurnsEqual(existing, turn) ? existing : turn;
    if (turnsSame && chosen !== prev.turns[idx]) {
      turnsSame = false;
    }
    return chosen;
  });
  const turns = turnsSame ? prev.turns : reconciledTurns;

  if (
    meta === prev.meta &&
    leadingBlock === (prev.leading_block ?? null) &&
    turns === prev.turns &&
    activeInteraction === (prev.active_interaction ?? null)
  ) {
    return prev;
  }
  return {
    tab_id: next.tab_id,
    meta,
    leading_block: leadingBlock,
    turns,
    active_interaction: activeInteraction,
  };
}

/** Apply an incremental terminal_chat_patch onto existing state while preserving untouched references. */
export function applyTerminalChatPatch(
  prev: TerminalChatState | null,
  patch: TerminalChatPatch,
): TerminalChatState | null {
  if (!prev || prev.tab_id !== patch.tab_id) {
    return prev;
  }

  const meta =
    patch.meta !== undefined && !areChatMetaEqual(prev.meta, patch.meta)
      ? patch.meta
      : prev.meta;

  const hasLeading = Object.prototype.hasOwnProperty.call(patch, "leading_block");
  const prevLeading = prev.leading_block ?? null;
  const leadingBlock =
    hasLeading && !areChatBlocksEqual(prevLeading, patch.leading_block)
      ? (patch.leading_block ?? null)
      : prevLeading;

  const hasInteraction = Object.prototype.hasOwnProperty.call(patch, "active_interaction");
  const prevInteraction = prev.active_interaction ?? null;
  const activeInteraction =
    hasInteraction && !areChatInteractionsEqual(prevInteraction, patch.active_interaction)
      ? (patch.active_interaction ?? null)
      : prevInteraction;

  let turns = prev.turns;
  if (patch.upsert_turns && patch.upsert_turns.length > 0) {
    let nextTurns: ChatTurnEntry[] | null = null;
    const indexById = new Map<string, number>();
    for (let i = 0; i < prev.turns.length; i += 1) {
      indexById.set(prev.turns[i].id, i);
    }
    for (const incoming of patch.upsert_turns) {
      const existingIdx = indexById.get(incoming.id);
      if (existingIdx !== undefined) {
        const currentList = nextTurns ?? prev.turns;
        if (!areChatTurnsEqual(currentList[existingIdx], incoming)) {
          if (!nextTurns) {
            nextTurns = [...prev.turns];
          }
          nextTurns[existingIdx] = incoming;
        }
      } else {
        if (!nextTurns) {
          nextTurns = [...prev.turns];
        }
        indexById.set(incoming.id, nextTurns.length);
        nextTurns.push(incoming);
      }
    }
    if (nextTurns) {
      turns = nextTurns;
    }
  }

  if (
    meta === prev.meta &&
    leadingBlock === prevLeading &&
    turns === prev.turns &&
    activeInteraction === prevInteraction
  ) {
    return prev;
  }
  return {
    tab_id: prev.tab_id,
    meta,
    leading_block: leadingBlock,
    turns,
    active_interaction: activeInteraction,
  };
}

export function hasSignificantContainerResize(
  prevWidth: number,
  prevHeight: number,
  nextWidth: number,
  nextHeight: number,
  minDeltaPx = TERMINAL_MIN_CONTAINER_DELTA_PX,
): boolean {
  if (nextWidth <= 0 || nextHeight <= 0) {
    return false;
  }
  if (prevWidth <= 0 || prevHeight <= 0) {
    return true;
  }
  return (
    Math.abs(nextWidth - prevWidth) >= minDeltaPx ||
    Math.abs(nextHeight - prevHeight) >= minDeltaPx
  );
}

export function shouldAutoSwitchToTerminalOnAlternate(provider: TerminalProvider): boolean {
  return provider === "shell";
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
