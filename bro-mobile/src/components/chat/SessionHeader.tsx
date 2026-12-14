import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { WsConnectionStatus } from "../../hooks/useBrogrammerSession";
import { shouldShowReconnectBanner } from "../../services/pairingFlow";
import type { CommandMode } from "../../types/protocol";
import { COLORS } from "../../theme";

export interface SessionHeaderProps {
  topInset: number;
  projectName: string;
  mode: CommandMode;
  activeModelLabel: string;
  taskRunning: boolean;
  connectionStatus: WsConnectionStatus;
  onOpenMenu: () => void;
  onOpenModelPicker: () => void;
  onStartNewChat: () => void;
  onOpenFileTree: () => void;
  onDisconnectLocally: () => void;
}

export function splitModelAndEffortLabel(label: string): {
  model: string;
  effort: string | null;
} {
  if (label === "Host Default") {
    return { model: "Model", effort: null };
  }
  const match = label.match(/^(.*\S)\s+\(([^()]+)\)$/);
  if (!match || label.startsWith("Orchestrator:")) {
    return { model: label.replace(/^Gemini\s+\d+\s+/i, ""), effort: null };
  }
  return {
    model: match[1].replace(/^Gemini\s+\d+\s+/i, ""),
    effort: match[2],
  };
}

export function SessionHeader({
  topInset,
  projectName,
  mode,
  activeModelLabel,
  taskRunning,
  connectionStatus,
  onOpenMenu,
  onOpenModelPicker,
  onStartNewChat,
  onOpenFileTree,
  onDisconnectLocally,
}: SessionHeaderProps) {
  const modelLabel = splitModelAndEffortLabel(activeModelLabel);

  return (
    <>
      <View style={[styles.topBar, { paddingTop: topInset }]}>
        <Pressable
          style={styles.topIconBtn}
          accessibilityRole="button"
          accessibilityLabel="Open menu and settings"
          onPress={onOpenMenu}
        >
          <Ionicons name="menu" size={22} color={COLORS.textBody} />
        </Pressable>

        {mode === "agent" ? (
          <Pressable
            style={[styles.modelPill, taskRunning ? styles.topBtnDisabled : undefined]}
            accessibilityRole="button"
            accessibilityLabel={`Model: ${activeModelLabel}`}
            onPress={onOpenModelPicker}
            disabled={taskRunning}
          >
            <Text style={styles.modelPillText} numberOfLines={1}>
              {modelLabel.model}
              {modelLabel.effort ? (
                <Text style={styles.modelEffortText}> {modelLabel.effort}</Text>
              ) : null}
            </Text>
            <Ionicons name="chevron-down" size={14} color={COLORS.textMuted} />
          </Pressable>
        ) : (
          <View style={styles.shellModePill}>
            <Text style={styles.shellModePillText}>Shell Mode</Text>
          </View>
        )}

        <Pressable
          style={[styles.topIconBtn, taskRunning ? styles.topBtnDisabled : undefined]}
          accessibilityRole="button"
          accessibilityLabel="Start new chat"
          onPress={onStartNewChat}
          disabled={taskRunning}
        >
          <Ionicons name="add" size={22} color={COLORS.textBody} />
        </Pressable>
      </View>

      <View style={styles.floatingProjectRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Browse files in ${projectName}`}
          onPress={onOpenFileTree}
        >
          <Text style={styles.floatingProjectTitle} numberOfLines={1} ellipsizeMode="tail">
            {projectName} ▾
          </Text>
        </Pressable>
      </View>

      {shouldShowReconnectBanner(connectionStatus) ? (
        <View style={styles.reconnectBanner}>
          <Text style={styles.reconnectText}>
            {connectionStatus === "reconnecting"
              ? "Reconnecting to laptop host..."
              : "Disconnected from laptop host."}
          </Text>
          <Pressable style={styles.reconnectUnpairBtn} onPress={onDisconnectLocally}>
            <Text style={styles.reconnectUnpairText}>Disconnect Locally</Text>
          </Pressable>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  topBar: {
    paddingBottom: 6,
    paddingHorizontal: 14,
    backgroundColor: COLORS.bgDeep,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  topIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  topBtnDisabled: {
    opacity: 0.45,
  },
  modelPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 4,
    maxWidth: "62%",
  },
  modelPillText: {
    color: COLORS.textBody,
    fontSize: 13,
    fontWeight: "600",
    flexShrink: 1,
  },
  modelEffortText: {
    color: COLORS.textMuted,
    fontWeight: "500",
  },
  shellModePill: {
    backgroundColor: COLORS.surfaceCard,
    borderColor: COLORS.borderSubtle,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  shellModePillText: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: "600",
  },
  floatingProjectRow: {
    alignItems: "center",
    paddingHorizontal: 24,
    paddingBottom: 6,
    backgroundColor: COLORS.bgDeep,
  },
  floatingProjectTitle: {
    color: COLORS.textMuted,
    fontSize: 13,
    fontWeight: "600",
  },
  reconnectBanner: {
    backgroundColor: COLORS.warningBgAlt,
    borderBottomColor: COLORS.warningStrong,
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  reconnectText: {
    flex: 1,
    color: COLORS.warningSoft,
    fontSize: 12,
    fontWeight: "600",
  },
  reconnectUnpairBtn: {
    backgroundColor: COLORS.dangerBgDeep,
    borderColor: COLORS.dangerStrong,
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  reconnectUnpairText: {
    color: COLORS.dangerTint,
    fontSize: 11,
    fontWeight: "700",
  },
});
