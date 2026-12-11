import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { formatQuotaReset } from "../services/models";
import type { UsageResponse, UsageWindow } from "../types/protocol";

interface UsageModalProps {
  visible: boolean;
  usage: UsageResponse | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onClose: () => void;
}

function barColor(percent: number): string {
  if (percent < 10) {
    return "#FB7185";
  }
  if (percent < 25) {
    return "#FBBF24";
  }
  return "#34D399";
}

function WindowRow({ label, win }: { label: string; win: UsageWindow | null }) {
  if (!win) {
    return null;
  }
  const color = barColor(win.remaining_percent);
  return (
    <View style={styles.windowBlock}>
      <View style={styles.windowHeader}>
        <Text style={styles.windowLabel}>{label}</Text>
        <Text style={[styles.windowPct, { color }]}>{win.remaining_percent}%</Text>
      </View>
      <View style={styles.track}>
        <View
          style={[
            styles.fill,
            {
              width: `${Math.max(0, Math.min(100, win.remaining_percent))}%`,
              backgroundColor: color,
            },
          ]}
        />
      </View>
      <Text style={styles.resetText}>
        {formatQuotaReset(win.reset_at, win.remaining_percent)}
      </Text>
    </View>
  );
}

export function UsageModal({
  visible,
  usage,
  loading,
  error,
  onRefresh,
  onClose,
}: UsageModalProps) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>Account Quota Usage</Text>
            <View style={styles.headerActions}>
              <Pressable onPress={onRefresh} style={styles.refreshBtn} disabled={loading}>
                <Text style={styles.refreshText}>{loading ? "Loading..." : "Refresh"}</Text>
              </Pressable>
              <Pressable onPress={onClose} style={styles.closeBtn}>
                <Text style={styles.closeText}>Close</Text>
              </Pressable>
            </View>
          </View>

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
            {!usage && loading ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color="#38BDF8" />
                <Text style={styles.emptyText}>Checking agy quota...</Text>
              </View>
            ) : !usage || usage.buckets.length === 0 ? (
              <Text style={styles.emptyText}>No quota details available yet.</Text>
            ) : (
              usage.buckets.map((bucket) => (
                <View key={bucket.group} style={styles.card}>
                  <Text style={styles.cardTitle}>{bucket.group}</Text>
                  <WindowRow label="5-Hour Limit Remaining" win={bucket.five_hour} />
                  <WindowRow label="Weekly Limit Remaining" win={bucket.weekly} />
                </View>
              ))
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.72)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: "#111827",
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 16,
    maxHeight: "75%",
    gap: 10,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: {
    color: "#F8FAFC",
    fontSize: 17,
    fontWeight: "700",
  },
  headerActions: {
    flexDirection: "row",
    gap: 12,
  },
  refreshBtn: {
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  refreshText: {
    color: "#38BDF8",
    fontSize: 13,
    fontWeight: "600",
  },
  closeBtn: {
    paddingVertical: 4,
    paddingHorizontal: 4,
  },
  closeText: {
    color: "#94A3B8",
    fontSize: 13,
    fontWeight: "600",
  },
  errorText: {
    color: "#FDA4AF",
    fontSize: 12,
  },
  list: {
    gap: 10,
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 16,
  },
  emptyText: {
    color: "#94A3B8",
    fontSize: 13,
    paddingVertical: 12,
  },
  card: {
    backgroundColor: "#1E293B",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#334155",
    padding: 12,
    marginBottom: 10,
    gap: 10,
  },
  cardTitle: {
    color: "#F8FAFC",
    fontSize: 14,
    fontWeight: "700",
  },
  windowBlock: {
    gap: 4,
  },
  windowHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  windowLabel: {
    color: "#CBD5E1",
    fontSize: 12,
  },
  windowPct: {
    fontSize: 12,
    fontWeight: "700",
  },
  track: {
    height: 6,
    borderRadius: 3,
    backgroundColor: "#0F172A",
    overflow: "hidden",
  },
  fill: {
    height: "100%",
    borderRadius: 3,
  },
  resetText: {
    color: "#94A3B8",
    fontSize: 11,
  },
});
