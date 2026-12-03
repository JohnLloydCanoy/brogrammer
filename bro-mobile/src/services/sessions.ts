import type { SessionRecord } from "../types/protocol";

const MAX_LABEL_LEN = 48;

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
