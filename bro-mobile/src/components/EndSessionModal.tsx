import { Modal, Pressable, StyleSheet, Text, View } from "react-native";

interface EndSessionModalProps {
  visible: boolean;
  projectName: string;
  onCancel: () => void;
  onConfirmEnd: () => void;
  onDisconnectLocally: () => void;
}

export function EndSessionModal({
  visible,
  projectName,
  onCancel,
  onConfirmEnd,
  onDisconnectLocally,
}: EndSessionModalProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.dialog}>
          <Text style={styles.title}>End Brogrammer Session?</Text>
          <Text style={styles.body}>
            This stops active commands and shuts down the host daemon for {projectName}. Saved
            agent chat history will be preserved.
          </Text>
          <View style={styles.actions}>
            <Pressable style={styles.cancelBtn} onPress={onCancel}>
              <Text style={styles.btnText}>Cancel</Text>
            </Pressable>
            <Pressable style={styles.confirmBtn} onPress={onConfirmEnd}>
              <Text style={styles.btnText}>End Session</Text>
            </Pressable>
          </View>
          <View style={styles.localSection}>
            <Text style={styles.localHint}>
              Host asleep or unreachable? Unpair locally right away—your Settings and Gemini API
              key are preserved.
            </Text>
            <Pressable style={styles.localBtn} onPress={onDisconnectLocally}>
              <Text style={styles.localBtnText}>Disconnect / Unpair Locally</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.78)",
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  dialog: {
    width: "100%",
    backgroundColor: "#111827",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 12,
    padding: 18,
    gap: 14,
  },
  title: {
    color: "#F8FAFC",
    fontSize: 17,
    fontWeight: "700",
  },
  body: {
    color: "#CBD5E1",
    fontSize: 14,
    lineHeight: 20,
  },
  actions: {
    flexDirection: "row",
    gap: 10,
  },
  cancelBtn: {
    flex: 1,
    backgroundColor: "#334155",
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: "center",
  },
  confirmBtn: {
    flex: 1,
    backgroundColor: "#B91C1C",
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: "center",
  },
  btnText: {
    color: "#F8FAFC",
    fontSize: 14,
    fontWeight: "700",
  },
  localSection: {
    borderTopColor: "#1E293B",
    borderTopWidth: 1,
    paddingTop: 12,
    gap: 8,
  },
  localHint: {
    color: "#94A3B8",
    fontSize: 12,
    lineHeight: 17,
  },
  localBtn: {
    backgroundColor: "#1E293B",
    borderColor: "#475569",
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: "center",
  },
  localBtnText: {
    color: "#FCA5A5",
    fontSize: 13,
    fontWeight: "600",
  },
});
