import { useMemo, useRef, useState, type ComponentRef } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { ActionMenu, DrawerMenuButton, type ActionMenuAnchor, type ActionMenuItem } from "../ui";
import type { WsConnectionStatus } from "../../hooks/useBrogrammerSession";
import { shouldShowReconnectBanner } from "../../services/network/pairingFlow";
import type { TabViewMode } from "../../services/session/terminalChatView";
import type { AgentMode, CommandMode, TerminalProvider } from "../../types/protocol";
import { COLORS } from "../../theme";

export interface SessionHeaderProps {
  topInset: number;
  projectName: string;
  connectionStatus: WsConnectionStatus;
  onOpenMenu: () => void;
  onOpenFileTree: () => void;
  onOpenPlans?: () => void;
  planCount?: number;
  onDisconnectLocally: () => void;
  activeProvider?: TerminalProvider;
  onOpenCliModelPicker?: () => void;
  viewMode?: TabViewMode;
  onChangeViewMode?: (mode: TabViewMode) => void;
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
  onOpenPlans,
  planCount = 0,
  onDisconnectLocally,
  onOpenCliModelPicker,
  viewMode,
  onChangeViewMode,
}: SessionHeaderProps) {
  const showModelEffort = activeProvider !== "shell" && Boolean(onOpenCliModelPicker);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<ActionMenuAnchor | null>(null);
  const plusBtnRef = useRef<ComponentRef<typeof View> | null>(null);

  const menuItems = useMemo<ActionMenuItem[]>(() => {
    const items: ActionMenuItem[] = [
      {
        id: "files",
        label: "Project Files",
        icon: "folder-open-outline",
        accessibilityLabel: `Browse files in ${projectName}`,
        onPress: onOpenFileTree,
      },
    ];
    if (onOpenPlans) {
      items.push({
        id: "plans",
        label: "Plans",
        icon: "document-text-outline",
        badgeCount: planCount,
        accessibilityLabel: planCount > 0 ? `Open plans (${planCount})` : "Open plans",
        onPress: onOpenPlans,
      });
    }
    items.push(
      {
        id: "image",
        label: "Image",
        icon: "image-outline",
        disabled: true,
        accessibilityLabel: "Attach image (not yet available)",
        onPress: () => {},
      },
      {
        id: "file",
        label: "File",
        icon: "document-outline",
        disabled: true,
        accessibilityLabel: "Attach document (not yet available)",
        onPress: () => {},
      },
    );
    return items;
  }, [onOpenFileTree, onOpenPlans, planCount, projectName]);

  function handleToggleMenu() {
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    if (plusBtnRef.current) {
      plusBtnRef.current.measureInWindow((x, y, width, height) => {
        setMenuAnchor({ x, y, width, height });
        setMenuOpen(true);
      });
      return;
    }
    setMenuAnchor(null);
    setMenuOpen(true);
  }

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

        {viewMode && onChangeViewMode ? (
          <View style={styles.modeToggle} accessibilityRole="tablist">
            <Pressable
              style={[
                styles.modeSegment,
                viewMode === "chat" ? styles.modeSegmentActive : undefined,
              ]}
              accessibilityRole="tab"
              accessibilityState={{ selected: viewMode === "chat" }}
              accessibilityLabel="Switch to Chat view"
              onPress={() => onChangeViewMode("chat")}
            >
              <Text
                style={[
                  styles.modeSegmentText,
                  viewMode === "chat" ? styles.modeSegmentTextActive : undefined,
                ]}
              >
                Chat
              </Text>
            </Pressable>
            <Pressable
              style={[
                styles.modeSegment,
                viewMode === "terminal" ? styles.modeSegmentActive : undefined,
              ]}
              accessibilityRole="tab"
              accessibilityState={{ selected: viewMode === "terminal" }}
              accessibilityLabel="Switch to Terminal view"
              onPress={() => onChangeViewMode("terminal")}
            >
              <Text
                style={[
                  styles.modeSegmentText,
                  viewMode === "terminal" ? styles.modeSegmentTextActive : undefined,
                ]}
              >
                Term
              </Text>
            </Pressable>
          </View>
        ) : null}

        <View ref={plusBtnRef} collapsable={false}>
          <Pressable
            style={styles.addFilesBtn}
            accessibilityRole="button"
            accessibilityLabel="Open actions menu"
            accessibilityState={{ expanded: menuOpen }}
            onPress={handleToggleMenu}
            hitSlop={6}
          >
            <Ionicons name="add" size={24} color={COLORS.textPrimary} />
          </Pressable>
        </View>
      </View>

      <ActionMenu
        visible={menuOpen}
        items={menuItems}
        anchor={menuAnchor}
        placement="bottom-right"
        onClose={() => setMenuOpen(false)}
      />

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
  modeToggle: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: 10,
    padding: 2,
    flexShrink: 0,
  },
  modeSegment: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 7,
  },
  modeSegmentActive: {
    backgroundColor: COLORS.accent,
  },
  modeSegmentText: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: "600",
  },
  modeSegmentTextActive: {
    color: COLORS.textOnAccent,
    fontWeight: "700",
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
