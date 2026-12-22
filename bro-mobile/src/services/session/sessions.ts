import type { SessionRecord } from "../../types/protocol";

export const DEFAULT_CONVERSATION_RETENTION_HOURS = 24;
const MAX_LABEL_LEN = 48;
const MS_PER_HOUR = 3_600_000;

export function filterActiveSessions(
  sessions: readonly SessionRecord[],
  retentionHours: number = DEFAULT_CONVERSATION_RETENTION_HOURS,
  nowMs: number = Date.now(),
): SessionRecord[] {
  if (!Number.isFinite(retentionHours) || retentionHours <= 0) {
    return [...sessions];
  }
  const cutoffMs = nowMs - retentionHours * MS_PER_HOUR;
  return sessions.filter((session) => {
    const rawTs = session.updated_at || session.created_at;
    const tsMs = Date.parse(rawTs);
    return Number.isNaN(tsMs) || tsMs >= cutoffMs;
  });
}

export function sortSessionsNewestFirst(
  sessions: readonly SessionRecord[],
): SessionRecord[] {
  return [...sessions].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

export function formatSessionLabel(session: SessionRecord): string {
  const prompt = session.last_prompt?.replace(/\s+/g, " ").trim();
  if (prompt) {
    return prompt.length > MAX_LABEL_LEN
      ? `${prompt.slice(0, MAX_LABEL_LEN - 1)}…`
      : prompt;
  }
  return `Session ${session.conversation_id.slice(0, 8)}`;
}

export function formatActiveChatLabel(
  conversationId: string | null,
  sessions: readonly SessionRecord[],
): string {
  if (!conversationId) {
    return "New Chat";
  }
  const match = sessions.find((s) => s.conversation_id === conversationId);
  if (match) {
    return formatSessionLabel(match);
  }
  return `Chat ${conversationId.slice(0, 8)}`;
}
