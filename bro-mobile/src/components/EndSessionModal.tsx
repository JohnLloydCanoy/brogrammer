import { Modal, StyleSheet, Text, View } from "react-native";
import { Button, COLORS, RADII } from "./ui";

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
            <Button label="Cancel" variant="secondary" flex onPress={onCancel} />
            <Button label="End Session" variant="danger" flex onPress={onConfirmEnd} />
          </View>
          <View style={styles.localSection}>
            <Text style={styles.localHint}>
              Host asleep or unreachable? Unpair locally right away—your Settings and Gemini API
              key are preserved.
            </Text>
            <Button
              label="Disconnect / Unpair Locally"
              variant="secondary"
              fullWidth
              onPress={onDisconnectLocally}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: COLORS.backdrop,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  dialog: {
    width: "100%",
    backgroundColor: COLORS.surface,
    borderColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: 18,
    gap: 14,
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: "700",
  },
  body: {
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  actions: {
    flexDirection: "row",
    gap: 10,
  },
  localSection: {
    borderTopColor: COLORS.surfaceAlt,
    borderTopWidth: 1,
    paddingTop: 12,
    gap: 8,
  },
  localHint: {
    color: COLORS.textMuted,
    fontSize: 12,
    lineHeight: 17,
  },
});
