import { Pressable, ScrollView, StyleSheet, Text } from "react-native";
import { Button, COLORS, ModalSheet } from "./ui";
import { formatSessionLabel, sortSessionsNewestFirst } from "../services/sessions";
import type { SessionRecord } from "../types/protocol";

interface SessionPickerModalProps {
  visible: boolean;
  sessions: readonly SessionRecord[];
  activeConversationId: string | null;
  onSelect: (conversationId: string | null) => void;
  onRefresh: () => void;
  onClose: () => void;
}

export function SessionPickerModal({
  visible,
  sessions,
  activeConversationId,
  onSelect,
  onRefresh,
  onClose,
}: SessionPickerModalProps) {
  const ordered = sortSessionsNewestFirst(sessions);

  return (
    <ModalSheet
      visible={visible}
      variant="sheet"
      animationType="slide"
      title="Agent Chats"
      maxHeight="75%"
      headerActions={<Button label="Refresh" variant="ghost" size="sm" onPress={onRefresh} />}
      showCloseButton
      onClose={onClose}
    >
      <Pressable
        style={[styles.item, activeConversationId === null ? styles.itemActive : undefined]}
        onPress={() => {
          onSelect(null);
          onClose();
        }}
      >
        <Text style={styles.newChatTitle}>+ New Chat</Text>
        <Text style={styles.meta}>Start a fresh agy session with project context</Text>
      </Pressable>

      <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
        {ordered.length === 0 ? (
          <Text style={styles.emptyText}>No past agent sessions saved yet.</Text>
        ) : (
          ordered.map((session) => {
            const selected = session.conversation_id === activeConversationId;
            return (
              <Pressable
                key={session.conversation_id}
                style={[styles.item, selected ? styles.itemActive : undefined]}
                onPress={() => {
                  onSelect(session.conversation_id);
                  onClose();
                }}
              >
                <Text style={styles.itemTitle} numberOfLines={2}>
                  {formatSessionLabel(session)}
                </Text>
                <Text style={styles.meta}>
                  {session.conversation_id.slice(0, 8)} • {session.updated_at}
                </Text>
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </ModalSheet>
  );
}

const styles = StyleSheet.create({
  list: {
    maxHeight: 340,
  },
  listContent: {
    gap: 8,
    paddingBottom: 12,
  },
  item: {
    backgroundColor: COLORS.bg,
    borderColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 4,
  },
  itemActive: {
    borderColor: COLORS.accent,
  },
  newChatTitle: {
    color: COLORS.accent,
    fontSize: 14,
    fontWeight: "700",
  },
  itemTitle: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: "600",
  },
  meta: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  emptyText: {
    color: COLORS.textMuted,
    fontSize: 13,
    textAlign: "center",
    paddingVertical: 20,
  },
});
