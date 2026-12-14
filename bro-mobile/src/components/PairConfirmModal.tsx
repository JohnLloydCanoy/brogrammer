import { Modal, StyleSheet, Text, View } from "react-native";
import { Button, COLORS, RADII } from "./ui";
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
            <Button
              label="Cancel"
              variant="secondary"
              flex
              disabled={saving}
              onPress={onCancel}
            />
            <Button
              label={saving ? "Pairing..." : "Pair"}
              variant="primary"
              flex
              loading={saving}
              disabled={saving}
              onPress={onConfirm}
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
    gap: 12,
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: "700",
  },
  details: {
    backgroundColor: COLORS.bg,
    borderColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderRadius: RADII.sm,
    padding: 12,
    gap: 6,
  },
  detailRow: {
    color: COLORS.textPrimary,
    fontSize: 14,
  },
  detailLabel: {
    color: COLORS.accent,
    fontWeight: "600",
  },
  body: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  actions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 2,
  },
});
