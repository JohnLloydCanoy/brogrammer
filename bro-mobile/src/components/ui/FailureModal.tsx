import { StyleSheet, Text } from "react-native";
import { COLORS } from "../../theme";
import { Button } from "./Button";
import { ModalSheet } from "./ModalSheet";

export interface FailureModalProps {
  message: string | null;
  title?: string;
  closeLabel?: string;
  onClose: () => void;
}

/** Universal dialog modal for displaying a failure message with a single Close button. */
export function FailureModal({
  message,
  title = "Error",
  closeLabel = "Close",
  onClose,
}: FailureModalProps) {
  const normalizedMessage = message?.trim() ?? "";

  return (
    <ModalSheet
      visible={normalizedMessage.length > 0}
      variant="dialog"
      title={title}
      borderColor={COLORS.dangerBorder}
      onClose={onClose}
    >
      <Text style={styles.message}>{normalizedMessage}</Text>
      <Button label={closeLabel} variant="secondary" fullWidth onPress={onClose} />
    </ModalSheet>
  );
}

const styles = StyleSheet.create({
  message: {
    color: COLORS.textBody,
    fontSize: 14,
    lineHeight: 20,
  },
});
