import { StyleSheet, Text, View } from "react-native";
import { Button, ModalSheet } from "../ui";
import { COLORS, COMMON_UI } from "../../theme";

export interface LiveModeConfirmModalProps {
  visible: boolean;
  mode: "start" | "end";
  providerLabel: string;
  hasLocalLlm: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function LiveModeConfirmModal({
  visible,
  mode,
  providerLabel,
  hasLocalLlm,
  onCancel,
  onConfirm,
}: LiveModeConfirmModalProps) {
  if (!visible) {
    return null;
  }

  const isStart = mode === "start";

  return (
    <ModalSheet
      visible
      variant="dialog"
      title={isStart ? "Start Live Voice Mode?" : "End Live Voice Mode?"}
      onClose={onCancel}
    >
      <Text style={styles.body}>
        {isStart
          ? `Start hands-free voice for ${providerLabel}? Stutters and misheard words are auto-cleaned, saying "send" dispatches directly to the active session, and the keyboard hides while live.`
          : "Stop live voice listening and spoken reply readback, and return to the keyboard composer?"}
      </Text>
      {isStart && !hasLocalLlm ? (
        <Text style={styles.hint}>
          Using fast cleanup until a local AI model is downloaded in Settings.
        </Text>
      ) : null}

      <View style={COMMON_UI.actionRow}>
        <Button
          label={isStart ? "Cancel" : "Keep Listening"}
          variant="secondary"
          flex
          onPress={onCancel}
        />
        <Button
          label={isStart ? "Start Live" : "End Live"}
          variant={isStart ? "primary" : "danger"}
          flex
          onPress={onConfirm}
        />
      </View>
    </ModalSheet>
  );
}

const styles = StyleSheet.create({
  body: {
    color: COLORS.textPrimary,
    fontSize: 14,
    lineHeight: 20,
  },
  hint: {
    color: COLORS.textMuted,
    fontSize: 12,
    lineHeight: 17,
  },
});
