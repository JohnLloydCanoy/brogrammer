import {
  formatActiveChatLabel,
  formatSessionLabel,
  sortSessionsNewestFirst,
} from "../services/sessions";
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
});
