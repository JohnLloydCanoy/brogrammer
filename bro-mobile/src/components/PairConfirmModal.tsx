import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import type { PendingPairingTarget } from "../services/pairingFlow";

interface PairConfirmModalProps {
  pending: PendingPairingTarget | null;
  saving: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function PairConfirmModal({
  pending,
  saving,
  onCancel,
  onConfirm,
}: PairConfirmModalProps) {
  const sessionCount = pending?.host.sessions.length ?? 0;

  return (
    <Modal visible={pending !== null} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.dialog}>
          <Text style={styles.title}>Pair with this Device and Project</Text>
          {pending ? (
            <View style={styles.details}>
              <Text style={styles.detailRow}>
                <Text style={styles.detailLabel}>Project: </Text>
                {pending.host.project_name}
              </Text>
              <Text style={styles.detailRow}>
                <Text style={styles.detailLabel}>Host: </Text>
                {pending.qr.ip}:{pending.qr.port}
              </Text>
              <Text style={styles.detailRow}>
                <Text style={styles.detailLabel}>Saved Sessions: </Text>
                {sessionCount}
              </Text>
            </View>
          ) : null}
          <Text style={styles.body}>
            Confirm pairing to connect over local Wi-Fi and open the workspace.
          </Text>
          <View style={styles.actions}>
            <Pressable
              style={[styles.cancelBtn, saving ? styles.disabledBtn : undefined]}
              onPress={onCancel}
              disabled={saving}
            >
              <Text style={styles.btnText}>Cancel</Text>
            </Pressable>
            <Pressable
              style={[styles.confirmBtn, saving ? styles.disabledBtn : undefined]}
              onPress={onConfirm}
              disabled={saving}
            >
              <Text style={styles.btnText}>{saving ? "Pairing..." : "Pair"}</Text>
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
    gap: 12,
  },
  title: {
    color: "#F8FAFC",
    fontSize: 17,
    fontWeight: "700",
  },
  details: {
    backgroundColor: "#0B0F17",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    gap: 6,
  },
  detailRow: {
    color: "#E2E8F0",
    fontSize: 14,
  },
  detailLabel: {
    color: "#38BDF8",
    fontWeight: "600",
  },
  body: {
    color: "#CBD5E1",
    fontSize: 13,
    lineHeight: 19,
  },
  actions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 2,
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
    backgroundColor: "#0284C7",
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: "center",
  },
  btnText: {
    color: "#F8FAFC",
    fontSize: 14,
    fontWeight: "700",
  },
  disabledBtn: {
    opacity: 0.5,
  },
});
