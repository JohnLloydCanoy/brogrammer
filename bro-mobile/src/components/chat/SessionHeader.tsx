import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { DrawerMenuButton } from "../ui";
import type { WsConnectionStatus } from "../../hooks/useBrogrammerSession";
import { shouldShowReconnectBanner } from "../../services/network/pairingFlow";
import type { AgentMode, CommandMode, TerminalProvider } from "../../types/protocol";
import { COLORS } from "../../theme";

export interface SessionHeaderProps {
  topInset: number;
  projectName: string;
  connectionStatus: WsConnectionStatus;
  onOpenMenu: () => void;
  onOpenFileTree: () => void;
  onDisconnectLocally: () => void;
  activeProvider?: TerminalProvider;
  onOpenCliModelPicker?: () => void;
  // Legacy optional props kept until ChatScreen switches fully to terminal-only props.
  mode?: CommandMode;
  agentMode?: AgentMode;
  activeModelLabel?: string;
  taskRunning?: boolean;
  onOpenModelPicker?: () => void;
  onModeChange?: (mode: CommandMode) => void;
  onAgentModeChange?: (agentMode: AgentMode) => void;
  onStartNewChat?: () => void;
}

function stripVendorPrefix(text: string): string {
  return text.replace(/\b(?:Gemini|Claude)(?:\s+\d+(?:\.\d+)*)?\s+/gi, "").trim();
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
    return { model: stripVendorPrefix(label), effort: null };
  }
  return {
    model: stripVendorPrefix(match[1]),
    effort: match[2],
  };
}

export function SessionHeader({
  topInset,
  projectName,
  activeProvider = "shell",
  connectionStatus,
  onOpenMenu,
  onOpenFileTree,
  onDisconnectLocally,
  onOpenCliModelPicker,
}: SessionHeaderProps) {
  const showModelEffort = activeProvider !== "shell" && Boolean(onOpenCliModelPicker);

  return (
    <>
      <View style={[styles.topBar, { paddingTop: topInset }]}>
        <DrawerMenuButton onPress={onOpenMenu} accessibilityLabel="Open navigation menu" />

        <View style={styles.centerCluster}>
          <Pressable
            style={styles.projectBtn}
            accessibilityRole="button"
            accessibilityLabel={`Browse files in ${projectName}`}
            onPress={onOpenFileTree}
          >
            <Text style={styles.projectTitle} numberOfLines={1} ellipsizeMode="tail">
              {projectName} ▾
            </Text>
          </Pressable>

          {showModelEffort ? (
            <Pressable
              style={styles.modelEffortBtn}
              accessibilityRole="button"
              accessibilityLabel="Open model and effort picker"
              onPress={onOpenCliModelPicker}
            >
              <Text style={styles.modelEffortLabel} numberOfLines={1}>
                Model &amp; Effort
              </Text>
              <Ionicons name="chevron-down" size={13} color={COLORS.textMuted} />
            </Pressable>
          ) : null}
        </View>

        <Pressable
          style={styles.addFilesBtn}
          accessibilityRole="button"
          accessibilityLabel={`Add files from ${projectName}`}
          onPress={onOpenFileTree}
          hitSlop={6}
        >
          <Ionicons name="add" size={24} color={COLORS.textPrimary} />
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
    paddingBottom: 8,
    paddingHorizontal: 14,
    backgroundColor: COLORS.bgDeep,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  centerCluster: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minWidth: 0,
  },
  projectBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
    flexShrink: 1,
    minWidth: 0,
  },
  projectTitle: {
    color: COLORS.textBody,
    fontSize: 14,
    fontWeight: "600",
    flexShrink: 1,
  },
  modelEffortBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    flexShrink: 0,
  },
  modelEffortLabel: {
    color: COLORS.textBody,
    fontSize: 12,
    fontWeight: "600",
  },
  addFilesBtn: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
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
