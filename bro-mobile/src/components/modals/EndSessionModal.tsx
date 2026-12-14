import { StyleSheet, Text, View } from "react-native";
import { Button, ModalSheet } from "../ui";
import { COLORS } from "../../theme";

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
    <ModalSheet
      visible={visible}
      variant="dialog"
      title="End Brogrammer Session?"
      onClose={onCancel}
    >
      <Text style={styles.body}>
        This stops active commands and shuts down the host daemon for {projectName}. Saved agent
        chat history will be preserved.
      </Text>
      <View style={styles.actions}>
        <Button label="Cancel" variant="secondary" flex onPress={onCancel} />
        <Button label="End Session" variant="danger" flex onPress={onConfirmEnd} />
      </View>
      <View style={styles.localSection}>
        <Text style={styles.localHint}>
          Host asleep or unreachable? Unpair locally right away—your Settings and Gemini API key
          are preserved.
        </Text>
        <Button
          label="Disconnect / Unpair Locally"
          variant="secondary"
          fullWidth
          onPress={onDisconnectLocally}
        />
      </View>
    </ModalSheet>
  );
}

const styles = StyleSheet.create({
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
