import type {
  CommandMode,
  DoneMessage,
  EditSummaryMessage,
  OutputChunkMessage,
  OutputStream,
  RevertResultMessage,
  TerminalPlanDocumentMessage,
} from "../../types/protocol";
import { buildPlanPreview } from "./planMarkdown";

export interface OutputSegment {
  stream: OutputStream;
  data: string;
}

export interface FeedEntry {
  taskId: string;
  mode: CommandMode;
  commandText: string;
  segments: OutputSegment[];
  editSummary?: EditSummaryMessage;
  revertResult?: RevertResultMessage;
  planDocument?: string;
  exitCode?: number;
  error?: string;
  running: boolean;
  localSystem?: boolean;
}

export type PlanStatus = "pending" | "approved" | "changes_requested" | "disregarded";

export interface ConversationPlanRecord {
  id: string;
  taskId: string;
  conversationId: string | null;
  title: string;
  markdown: string;
  createdAt: string;
  status: PlanStatus;
}

export type PlansByConversation = Record<string, ConversationPlanRecord[]>;
export const NEW_CHAT_PLAN_KEY = "__new__";

export function appendOutputChunkToEntries<
  T extends { taskId: string; segments: Array<{ stream: OutputStream; data: string }> },
>(entries: readonly T[], msg: OutputChunkMessage): T[] {
  return entries.map((entry) => {
    if (entry.taskId !== msg.task_id) {
      return entry;
    }
    const lastIndex = entry.segments.length - 1;
    if (lastIndex >= 0 && entry.segments[lastIndex].stream === msg.stream) {
      const nextSegments = entry.segments.slice();
      nextSegments[lastIndex] = {
        stream: msg.stream,
        data: entry.segments[lastIndex].data + msg.data,
      };
      return { ...entry, segments: nextSegments };
    }
    return {
      ...entry,
      segments: [...entry.segments, { stream: msg.stream, data: msg.data }],
    };
  });
}

export function planStorageKey(conversationId: string | null): string {
  return conversationId ?? NEW_CHAT_PLAN_KEY;
}

const EMPTY_PLANS: ConversationPlanRecord[] = [];

export function getPlansForConversation(
  store: PlansByConversation,
  conversationId: string | null,
): ConversationPlanRecord[] {
  return store[planStorageKey(conversationId)] ?? EMPTY_PLANS;
}

export function recordPlanFromDone(
  store: PlansByConversation,
  conversationId: string | null,
  msg: DoneMessage,
  createdAt: string = new Date().toISOString(),
): PlansByConversation {
  if (typeof msg.plan_document !== "string" || !msg.plan_document.trim()) {
    return store;
  }
  const key = planStorageKey(conversationId);
  const existing = store[key] ?? [];
  if (existing.some((plan) => plan.taskId === msg.task_id)) {
    return store;
  }
  const preview = buildPlanPreview(msg.plan_document);
  const nextPlan: ConversationPlanRecord = {
    id: `plan-${msg.task_id}`,
    taskId: msg.task_id,
    conversationId,
    title: preview.title,
    markdown: msg.plan_document,
    createdAt,
    status: "pending",
  };
  return {
    ...store,
    [key]: [...existing, nextPlan],
  };
}

export function rekeyDraftPlans(
  store: PlansByConversation,
  conversationId: string,
): PlansByConversation {
  const drafts = store[NEW_CHAT_PLAN_KEY];
  if (!drafts || drafts.length === 0) {
    return store;
  }
  const existing = store[conversationId] ?? [];
  const seenTaskIds = new Set(existing.map((plan) => plan.taskId));
  const migrated = drafts
    .filter((plan) => !seenTaskIds.has(plan.taskId))
    .map((plan) => ({ ...plan, conversationId }));

  const nextStore: PlansByConversation = { ...store };
  delete nextStore[NEW_CHAT_PLAN_KEY];
  nextStore[conversationId] = [...existing, ...migrated];
  return nextStore;
}

export function recordPlanFromTerminal(
  store: PlansByConversation,
  msg: TerminalPlanDocumentMessage,
  createdAt: string = new Date().toISOString(),
): PlansByConversation {
  if (!msg.markdown.trim()) {
    return store;
  }
  const key = planStorageKey(msg.tab_id);
  const existing = store[key] ?? [];
  const idx = existing.findIndex((plan) => plan.taskId === msg.turn_id);
  const preview = buildPlanPreview(msg.markdown);
  if (idx >= 0) {
    const current = existing[idx];
    if (current.markdown === msg.markdown) {
      return store;
    }
    const next = existing.slice();
    next[idx] = { ...current, title: preview.title, markdown: msg.markdown };
    return { ...store, [key]: next };
  }
  const nextPlan: ConversationPlanRecord = {
    id: `plan-${msg.turn_id}`,
    taskId: msg.turn_id,
    conversationId: msg.tab_id,
    title: preview.title,
    markdown: msg.markdown,
    createdAt,
    status: "pending",
  };
  return { ...store, [key]: [...existing, nextPlan] };
}

export function clearPlansForConversation(
  store: PlansByConversation,
  conversationId: string | null,
): PlansByConversation {
  const key = planStorageKey(conversationId);
  if (!(key in store)) {
    return store;
  }
  const next = { ...store };
  delete next[key];
  return next;
}

export function updatePlanStatus(
  store: PlansByConversation,
  conversationId: string | null,
  planId: string,
  status: PlanStatus,
): PlansByConversation {
  const key = planStorageKey(conversationId);
  const current = store[key];
  if (!current || !current.some((plan) => plan.id === planId)) {
    return store;
  }
  return {
    ...store,
    [key]: current.map((plan) => (plan.id === planId ? { ...plan, status } : plan)),
  };
}

export function rebuildPlansFromEntries(
  entries: readonly FeedEntry[],
  conversationId: string | null,
): PlansByConversation {
  const records: ConversationPlanRecord[] = [];
  const seenTaskIds = new Set<string>();
  for (const entry of entries) {
    if (
      typeof entry.planDocument !== "string" ||
      !entry.planDocument.trim() ||
      seenTaskIds.has(entry.taskId)
    ) {
      continue;
    }
    seenTaskIds.add(entry.taskId);
    const preview = buildPlanPreview(entry.planDocument);
    records.push({
      id: `plan-${entry.taskId}`,
      taskId: entry.taskId,
      conversationId,
      title: preview.title,
      markdown: entry.planDocument,
      createdAt: "",
      status: "pending",
    });
  }
  if (records.length === 0) {
    return {};
  }
  return {
    [planStorageKey(conversationId)]: records,
  };
}
