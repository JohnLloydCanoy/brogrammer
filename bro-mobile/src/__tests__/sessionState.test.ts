import {
  NEW_CHAT_PLAN_KEY,
  appendOutputChunkToEntries,
  clearPlansForConversation,
  getPlansForConversation,
  rebuildPlansFromEntries,
  recordPlanFromDone,
  recordPlanFromTerminal,
  rekeyDraftPlans,
  updatePlanStatus,
  type FeedEntry,
  type PlansByConversation,
} from "../services/session/sessionState";
import type {
  DoneMessage,
  OutputChunkMessage,
  OutputStream,
  TerminalPlanDocumentMessage,
} from "../types/protocol";

interface TestEntry {
  taskId: string;
  segments: Array<{ stream: OutputStream; data: string }>;
}

describe("sessionState pure reducers", () => {
  it("coalesces consecutive same-stream output_chunk frames and splits on stream change", () => {
    let entries: TestEntry[] = [
      { taskId: "t-1", segments: [] },
      { taskId: "t-2", segments: [{ stream: "stdout", data: "keep" }] },
    ];

    const chunk = (stream: OutputStream, data: string, seq = 1): OutputChunkMessage => ({
      type: "output_chunk",
      seq,
      task_id: "t-1",
      stream,
      data,
    });

    entries = appendOutputChunkToEntries(entries, chunk("agent", "Hello ", 1));
    entries = appendOutputChunkToEntries(entries, chunk("agent", "**world**", 2));
    entries = appendOutputChunkToEntries(entries, chunk("stderr", "warn\n", 3));
    entries = appendOutputChunkToEntries(entries, chunk("agent", "Done.", 4));

    expect(entries[0].segments).toEqual([
      { stream: "agent", data: "Hello **world**" },
      { stream: "stderr", data: "warn\n" },
      { stream: "agent", data: "Done." },
    ]);
    expect(entries[1].segments).toEqual([{ stream: "stdout", data: "keep" }]);
  });

  it("stores plans per conversation, deduplicates taskId, migrates draft plans, and updates statuses", () => {
    let store: PlansByConversation = {};

    const blankDone: DoneMessage = {
      type: "done",
      seq: 1,
      task_id: "t-blank",
      exit_code: 0,
      plan_document: "   ",
    };
    store = recordPlanFromDone(store, null, blankDone, "2026-12-11T10:00:00Z");
    expect(getPlansForConversation(store, null)).toEqual([]);

    const draftDone: DoneMessage = {
      type: "done",
      seq: 2,
      task_id: "t-plan-1",
      exit_code: 0,
      plan_document: "# Auth Upgrade\n\n- Step 1",
    };
    store = recordPlanFromDone(store, null, draftDone, "2026-12-11T10:01:00Z");
    store = recordPlanFromDone(store, null, draftDone, "2026-12-11T10:01:01Z");
    expect(getPlansForConversation(store, null)).toHaveLength(1);
    expect(getPlansForConversation(store, null)[0]).toMatchObject({
      id: "plan-t-plan-1",
      taskId: "t-plan-1",
      title: "Auth Upgrade",
      status: "pending",
    });

    // Migrate turn-1 draft plans once edit_summary assigns conversation_id.
    store = rekeyDraftPlans(store, "conv-a");
    expect(store[NEW_CHAT_PLAN_KEY]).toBeUndefined();
    expect(getPlansForConversation(store, "conv-a")).toHaveLength(1);
    expect(getPlansForConversation(store, "conv-a")[0].conversationId).toBe("conv-a");

    // Plans in conv-b stay isolated from conv-a.
    const convBDone: DoneMessage = {
      type: "done",
      seq: 3,
      task_id: "t-plan-2",
      exit_code: 0,
      plan_document: "# UI Polish\n\n1. Header",
    };
    store = recordPlanFromDone(store, "conv-b", convBDone, "2026-12-11T10:05:00Z");
    expect(getPlansForConversation(store, "conv-a")).toHaveLength(1);
    expect(getPlansForConversation(store, "conv-b")).toHaveLength(1);

    // Status updates apply only to matching plan inside target conversation.
    store = updatePlanStatus(store, "conv-a", "plan-t-plan-1", "approved");
    store = updatePlanStatus(store, "conv-b", "plan-t-plan-2", "disregarded");
    expect(getPlansForConversation(store, "conv-a")[0].status).toBe("approved");
    expect(getPlansForConversation(store, "conv-b")[0].status).toBe("disregarded");

    store = updatePlanStatus(store, "conv-a", "missing-id", "changes_requested");
    expect(getPlansForConversation(store, "conv-a")[0].status).toBe("approved");
  });

  it("rebuilds deduplicated plans from cached feed entries", () => {
    const entries: FeedEntry[] = [
      {
        taskId: "t-1",
        mode: "agent",
        commandText: "hi",
        segments: [],
        running: false,
      },
      {
        taskId: "t-2",
        mode: "agent",
        commandText: "/plan test",
        segments: [],
        planDocument: "# Plan A\n\n- Step 1",
        running: false,
      },
      {
        taskId: "t-2",
        mode: "agent",
        commandText: "/plan dup",
        segments: [],
        planDocument: "# Duplicate\n",
        running: false,
      },
      {
        taskId: "t-3",
        mode: "agent",
        commandText: "/plan blank",
        segments: [],
        planDocument: "   ",
        running: false,
      },
    ];
    const rebuilt = rebuildPlansFromEntries(entries, "conv-x");
    const plans = getPlansForConversation(rebuilt, "conv-x");
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({
      id: "plan-t-2",
      taskId: "t-2",
      conversationId: "conv-x",
      title: "Plan A",
      status: "pending",
    });
  });

  it("records and clears terminal plans per tab with deduplication and updates", () => {
    let store: PlansByConversation = {};
    const blank: TerminalPlanDocumentMessage = {
      type: "terminal_plan_document",
      seq: 1,
      tab_id: "tab-1",
      turn_id: "turn-0",
      markdown: "   ",
      source: "inline",
    };
    store = recordPlanFromTerminal(store, blank, "2026-12-26T00:00:00Z");
    expect(getPlansForConversation(store, "tab-1")).toEqual([]);

    const msg: TerminalPlanDocumentMessage = {
      type: "terminal_plan_document",
      seq: 2,
      tab_id: "tab-1",
      turn_id: "turn-1",
      markdown: "# Auth Plan\n\n- Step 1",
      source: "artifact",
    };
    store = recordPlanFromTerminal(store, msg, "2026-12-26T00:01:00Z");
    expect(recordPlanFromTerminal(store, msg, "2026-12-26T00:01:05Z")).toBe(store);

    const updated = recordPlanFromTerminal(store, {
      ...msg,
      seq: 3,
      markdown: "# Auth Plan v2\n\n- Step 1\n- Step 2",
    });
    expect(getPlansForConversation(updated, "tab-1")).toHaveLength(1);
    expect(getPlansForConversation(updated, "tab-1")[0].title).toBe("Auth Plan v2");

    const otherTab = recordPlanFromTerminal(updated, {
      ...msg,
      seq: 4,
      tab_id: "tab-2",
      turn_id: "turn-2",
    });
    expect(getPlansForConversation(otherTab, "tab-1")).toHaveLength(1);
    expect(getPlansForConversation(otherTab, "tab-2")).toHaveLength(1);

    const cleared = clearPlansForConversation(otherTab, "tab-1");
    expect(getPlansForConversation(cleared, "tab-1")).toEqual([]);
    expect(getPlansForConversation(cleared, "tab-2")).toHaveLength(1);
    expect(clearPlansForConversation(cleared, "missing-tab")).toBe(cleared);
  });
});
