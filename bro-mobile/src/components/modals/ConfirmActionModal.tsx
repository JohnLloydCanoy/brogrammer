import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button, ModalSheet } from "../ui";
import { COLORS } from "../../theme";
import { computeRemainingSeconds } from "../../services/reviewHelpers";
import type { ConfirmRequestMessage } from "../../types/protocol";

interface ConfirmActionModalProps {
  request: ConfirmRequestMessage | null;
  onRespond: (actionId: string, approved: boolean) => void;
}

export function ConfirmActionModal({ request, onRespond }: ConfirmActionModalProps) {
  const [remaining, setRemaining] = useState(0);

  useEffect(() => {
    if (!request) {
      setRemaining(0);
      return;
    }
    const startedAt = Date.now();
    setRemaining(request.expires_in_sec);
    const interval = setInterval(() => {
      const next = computeRemainingSeconds(request.expires_in_sec, Date.now() - startedAt);
      setRemaining(next);
      if (next <= 0) {
        clearInterval(interval);
      }
    }, 250);
    return () => clearInterval(interval);
  }, [request]);

  if (!request) {
    return null;
  }

  const expired = remaining <= 0;

  return (
    <ModalSheet
      visible
      variant="dialog"
      title="Approve Destructive Action?"
      borderColor={COLORS.warning}
      headerActions={
        <Text style={[styles.timer, expired ? styles.timerExpired : undefined]}>
          {remaining}s
        </Text>
      }
    >
      <Text style={styles.reason}>{request.reason}</Text>

      <View style={styles.actions}>
        <Button
          label="Deny"
          variant="secondary"
          flex
          onPress={() => onRespond(request.action_id, false)}
        />
        <Button
          label="Approve"
          variant="danger"
          flex
          disabled={expired}
          onPress={() => onRespond(request.action_id, true)}
        />
      </View>
    </ModalSheet>
  );
}

const styles = StyleSheet.create({
  timer: {
    color: COLORS.warning,
    fontSize: 15,
    fontWeight: "700",
    fontFamily: "monospace",
  },
  timerExpired: {
    color: COLORS.dangerSoft,
  },
  reason: {
    color: COLORS.textPrimary,
    fontSize: 14,
    lineHeight: 20,
  },
  actions: {
    flexDirection: "row",
    gap: 10,
  },
});
