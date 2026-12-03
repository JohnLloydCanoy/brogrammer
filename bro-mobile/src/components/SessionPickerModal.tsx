import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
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
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>Agent Chats</Text>
            <View style={styles.headerActions}>
              <Pressable onPress={onRefresh} style={styles.linkBtn}>
                <Text style={styles.linkText}>Refresh</Text>
              </Pressable>
              <Pressable onPress={onClose} style={styles.linkBtn}>
                <Text style={styles.closeText}>Close</Text>
              </Pressable>
            </View>
          </View>

          <Pressable
            style={[
              styles.item,
              activeConversationId === null ? styles.itemActive : undefined,
            ]}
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
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.7)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: "#111827",
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    maxHeight: "75%",
    padding: 16,
    gap: 10,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: {
    color: "#F8FAFC",
    fontSize: 18,
    fontWeight: "700",
  },
  headerActions: {
    flexDirection: "row",
    gap: 14,
  },
  linkBtn: {
    paddingVertical: 4,
  },
  linkText: {
    color: "#38BDF8",
    fontSize: 13,
    fontWeight: "600",
  },
  closeText: {
    color: "#94A3B8",
    fontSize: 13,
    fontWeight: "600",
  },
  list: {
    maxHeight: 340,
  },
  listContent: {
    gap: 8,
    paddingBottom: 12,
  },
  item: {
    backgroundColor: "#0B0F17",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 4,
  },
  itemActive: {
    borderColor: "#38BDF8",
  },
  newChatTitle: {
    color: "#38BDF8",
    fontSize: 14,
    fontWeight: "700",
  },
  itemTitle: {
    color: "#F8FAFC",
    fontSize: 14,
    fontWeight: "600",
  },
  meta: {
    color: "#64748B",
    fontSize: 11,
  },
  emptyText: {
    color: "#64748B",
    fontSize: 13,
    textAlign: "center",
    paddingVertical: 20,
  },
});
