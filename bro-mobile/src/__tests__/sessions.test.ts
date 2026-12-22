import {
  filterActiveSessions,
  formatActiveChatLabel,
  formatSessionLabel,
  sortSessionsNewestFirst,
} from "../services/session/sessions";
import type { SessionRecord } from "../types/protocol";

const SESSIONS: SessionRecord[] = [
  {
    conversation_id: "11111111-aaaa-bbbb-cccc-000000000001",
    created_at: "2026-12-03T10:00:00Z",
    updated_at: "2026-12-03T10:05:00Z",
    last_prompt: "older prompt",
  },
  {
    conversation_id: "22222222-aaaa-bbbb-cccc-000000000002",
    created_at: "2026-12-03T11:00:00Z",
    updated_at: "2026-12-03T12:30:00Z",
    last_prompt: "x".repeat(60),
  },
  {
    conversation_id: "33333333-aaaa-bbbb-cccc-000000000003",
    created_at: "2026-12-03T11:30:00Z",
    updated_at: "2026-12-03T11:35:00Z",
  },
];

describe("session picker helpers", () => {
  it("sorts sessions newest-first without mutating input", () => {
    const sorted = sortSessionsNewestFirst(SESSIONS);
    expect(sorted.map((s) => s.conversation_id.slice(0, 8))).toEqual([
      "22222222",
      "33333333",
      "11111111",
    ]);
    expect(SESSIONS[0].conversation_id.startsWith("11111111")).toBe(true);
  });

  it("truncates long prompts and falls back to short conversation ID", () => {
    expect(formatSessionLabel(SESSIONS[0])).toBe("older prompt");
    expect(formatSessionLabel(SESSIONS[1]).length).toBe(48);
    expect(formatSessionLabel(SESSIONS[1]).endsWith("…")).toBe(true);
    expect(formatSessionLabel(SESSIONS[2])).toBe("Session 33333333");
  });

  it("formats active chat label for new, known, and unknown IDs", () => {
    expect(formatActiveChatLabel(null, SESSIONS)).toBe("New Chat");
    expect(formatActiveChatLabel(SESSIONS[0].conversation_id, SESSIONS)).toBe("older prompt");
    expect(formatActiveChatLabel("99999999-xxxx", SESSIONS)).toBe("Chat 99999999");
  });

  it("filters expired sessions by updated_at using retentionHours (with 0=off and boundary kept)", () => {
    const nowMs = Date.parse("2026-12-11T12:00:00Z");
    const records: SessionRecord[] = [
      {
        conversation_id: "stale-25h",
        created_at: "2026-12-10T10:00:00Z",
        updated_at: "2026-12-10T11:00:00Z",
      },
      {
        conversation_id: "exact-24h",
        created_at: "2026-12-10T10:00:00Z",
        updated_at: "2026-12-10T12:00:00Z",
      },
      {
        conversation_id: "fresh-3h",
        created_at: "2026-12-10T10:00:00Z",
        updated_at: "2026-12-11T09:00:00Z",
      },
      {
        conversation_id: "bad-ts",
        created_at: "not-a-date",
        updated_at: "not-a-date",
      },
    ];

    expect(filterActiveSessions(records, 24, nowMs).map((s) => s.conversation_id)).toEqual([
      "exact-24h",
      "fresh-3h",
      "bad-ts",
    ]);
    expect(filterActiveSessions(records, 2, nowMs).map((s) => s.conversation_id)).toEqual([
      "bad-ts",
    ]);
    expect(filterActiveSessions(records, 0, nowMs).map((s) => s.conversation_id)).toEqual([
      "stale-25h",
      "exact-24h",
      "fresh-3h",
      "bad-ts",
    ]);
    expect(records).toHaveLength(4);
  });
});
