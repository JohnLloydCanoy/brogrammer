import { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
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
            <Pressable
              style={styles.denyBtn}
              onPress={() => onRespond(request.action_id, false)}
            >
              <Text style={styles.btnText}>Deny</Text>
            </Pressable>
            <Pressable
              style={[styles.approveBtn, expired ? styles.disabled : undefined]}
              disabled={expired}
              onPress={() => onRespond(request.action_id, true)}
            >
              <Text style={styles.btnText}>Approve</Text>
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
    borderColor: "#D97706",
    borderWidth: 1,
    borderRadius: 12,
    padding: 18,
    gap: 14,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: {
    color: "#FDE68A",
    fontSize: 16,
    fontWeight: "700",
  },
  timer: {
    color: "#FBBF24",
    fontSize: 15,
    fontWeight: "700",
    fontFamily: "monospace",
  },
  timerExpired: {
    color: "#FB7185",
  },
  reason: {
    color: "#E2E8F0",
    fontSize: 14,
    lineHeight: 20,
  },
  actions: {
    flexDirection: "row",
    gap: 10,
  },
  denyBtn: {
    flex: 1,
    backgroundColor: "#334155",
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: "center",
  },
  approveBtn: {
    flex: 1,
    backgroundColor: "#DC2626",
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: "center",
  },
  disabled: {
    opacity: 0.4,
  },
  btnText: {
    color: "#F8FAFC",
    fontSize: 14,
    fontWeight: "700",
  },
});
