import { useEffect, useState } from "react";
import { Modal, StyleSheet, Text, View } from "react-native";
import { Button, COLORS, RADII } from "./ui";
import { computeRemainingSeconds } from "../services/reviewHelpers";
import type { ConfirmRequestMessage } from "../types/protocol";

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
    <Modal visible transparent animationType="fade">
      <View style={styles.backdrop}>
        <View style={styles.dialog}>
          <View style={styles.header}>
            <Text style={styles.title}>Approve Destructive Action?</Text>
            <Text style={[styles.timer, expired ? styles.timerExpired : undefined]}>
              {remaining}s
            </Text>
          </View>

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
    borderColor: COLORS.warning,
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: 18,
    gap: 14,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: {
    color: COLORS.warningSoft,
    fontSize: 16,
    fontWeight: "700",
  },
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
