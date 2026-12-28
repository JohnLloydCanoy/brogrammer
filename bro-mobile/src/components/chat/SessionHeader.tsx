import { useMemo, useRef, useState, type ComponentRef } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
  type UiThemeId,
} from "../../constants/homeThemes";
import { ActionMenu, DrawerMenuButton, type ActionMenuAnchor, type ActionMenuItem } from "../ui";
import type { WsConnectionStatus } from "../../hooks/useBrogrammerSession";
import { shouldShowReconnectBanner } from "../../services/network/pairingFlow";
import type { TabViewMode } from "../../services/session/terminalChatView";
import type { TerminalProvider } from "../../types/protocol";

export interface SessionHeaderProps {
  topInset: number;
  projectName: string;
  connectionStatus: WsConnectionStatus;
  onOpenMenu: () => void;
  onOpenFileTree: () => void;
  onOpenSlashCommands?: () => void;
  onOpenPlans?: () => void;
  planCount?: number;
  onDisconnectLocally: () => void;
  activeProvider?: TerminalProvider;
  onOpenCliModelPicker?: () => void;
  viewMode?: TabViewMode;
  onChangeViewMode?: (mode: TabViewMode) => void;
  activeModelLabel?: string;
  speakerMuted?: boolean;
  onToggleMute?: () => void;
  uiTheme?: UiThemeId;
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
  activeModelLabel,
  connectionStatus,
  onOpenMenu,
  onOpenFileTree,
  onOpenSlashCommands,
  onOpenPlans,
  planCount = 0,
  onDisconnectLocally,
  onOpenCliModelPicker,
  viewMode,
  onChangeViewMode,
  speakerMuted = false,
  onToggleMute,
  uiTheme = DEFAULT_UI_THEME,
}: SessionHeaderProps) {
  const palette = resolveHomeTheme(uiTheme);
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
    if (activeProvider !== "shell" && onOpenSlashCommands) {
      items.push({
        id: "slash",
        label: "Slash Commands",
        icon: "terminal-outline",
        accessibilityLabel: "Open slash commands",
        onPress: onOpenSlashCommands,
      });
    }
    return items;
  }, [activeProvider, onOpenFileTree, onOpenPlans, onOpenSlashCommands, planCount, projectName]);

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
      <View
        style={[
          styles.topBar,
          {
            paddingTop: topInset + 4,
            backgroundColor: palette.canvas,
            borderBottomColor: palette.borderSubtle,
          },
        ]}
      >
        <DrawerMenuButton
          onPress={onOpenMenu}
          color={palette.textPrimary}
          accessibilityLabel="Open navigation menu"
          style={styles.hdrIconBtn}
        />

        <View style={styles.centerCluster}>
          <Pressable
            style={styles.projectBtn}
            accessibilityRole="button"
            accessibilityLabel={`Browse files in ${projectName}`}
            onPress={onOpenFileTree}
          >
            <Text
              style={[styles.projectTitle, { color: palette.textPrimary }]}
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {projectName}
            </Text>
            <Ionicons name="chevron-down" size={13} color={palette.textPrimary} />
          </Pressable>

          {showModelEffort ? (
            <Pressable
              style={styles.modelEffortBtn}
              accessibilityRole="button"
              accessibilityLabel="Open model and effort picker"
              onPress={onOpenCliModelPicker}
            >
              <Text
                style={[styles.modelEffortLabel, { color: palette.textMuted }]}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {activeModelLabel ?? "Model & Effort"}
              </Text>
              <Ionicons name="chevron-down" size={11} color={palette.textMuted} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.rightCluster}>
          {onToggleMute ? (
            <Pressable
              style={({ pressed }) => [
                styles.hdrIconBtn,
                pressed ? { backgroundColor: palette.card } : undefined,
              ]}
              accessibilityRole="button"
              accessibilityLabel={
                speakerMuted ? "Speaker muted. Tap to unmute" : "Speaker on. Tap to mute"
              }
              accessibilityState={{ selected: speakerMuted }}
              onPress={onToggleMute}
              hitSlop={6}
            >
              <Ionicons
                name={speakerMuted ? "volume-mute-outline" : "volume-high-outline"}
                size={18}
                color={speakerMuted ? palette.textMuted : palette.textPrimary}
              />
            </Pressable>
          ) : null}

          {viewMode && onChangeViewMode ? (
            <Pressable
              style={({ pressed }) => [
                styles.hdrIconBtn,
                pressed ? { backgroundColor: palette.card } : undefined,
              ]}
              accessibilityRole="button"
              accessibilityLabel={
                viewMode === "chat"
                  ? "Chat view active. Switch to Terminal view"
                  : "Terminal view active. Switch to Chat view"
              }
              onPress={() => onChangeViewMode(viewMode === "chat" ? "terminal" : "chat")}
              hitSlop={6}
            >
              {viewMode === "chat" ? (
                <Ionicons name="terminal-outline" size={18} color={palette.textPrimary} />
              ) : (
                <MaterialCommunityIcons
                  name="comment-outline"
                  size={18}
                  color={palette.textPrimary}
                />
              )}
            </Pressable>
          ) : null}

          <View ref={plusBtnRef} collapsable={false}>
            <Pressable
              style={({ pressed }) => [
                styles.hdrIconBtn,
                menuOpen
                  ? {
                      backgroundColor: palette.elevated,
                      borderColor: palette.borderDefault,
                    }
                  : pressed
                    ? { backgroundColor: palette.card }
                    : undefined,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Open actions menu"
              accessibilityState={{ expanded: menuOpen }}
              onPress={handleToggleMenu}
              hitSlop={6}
            >
              <Ionicons
                name="attach"
                size={19}
                color={menuOpen ? palette.accentText : palette.textPrimary}
              />
            </Pressable>
          </View>
        </View>
      </View>

      <ActionMenu
        visible={menuOpen}
        items={menuItems}
        anchor={menuAnchor}
        placement="bottom-right"
        uiTheme={uiTheme}
        onClose={() => setMenuOpen(false)}
      />

      {shouldShowReconnectBanner(connectionStatus) ? (
        <View
          style={[
            styles.reconnectBanner,
            {
              backgroundColor: palette.warningMuted,
              borderBottomColor: palette.warning,
            },
          ]}
        >
          <Text style={[styles.reconnectText, { color: palette.warningText }]}>
            {connectionStatus === "reconnecting"
              ? "Reconnecting to laptop host..."
              : "Disconnected from laptop host."}
          </Text>
          <Pressable
            style={[
              styles.reconnectUnpairBtn,
              {
                backgroundColor: palette.dangerMuted,
                borderColor: palette.dangerBorder,
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Disconnect locally"
            onPress={onDisconnectLocally}
          >
            <Text style={[styles.reconnectUnpairText, { color: palette.dangerText }]}>
              DISCONNECT
            </Text>
          </Pressable>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  topBar: {
    paddingBottom: 8,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  hdrIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "transparent",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  centerCluster: {
    flex: 1,
    flexDirection: "column",
    alignItems: "flex-start",
    gap: 1,
    minWidth: 0,
  },
  projectBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    maxWidth: "100%",
  },
  projectTitle: {
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 14,
    lineHeight: 17,
    flexShrink: 1,
  },
  modelEffortBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    maxWidth: "100%",
  },
  modelEffortLabel: {
    fontFamily: HOME_FONTS.monoSemiBold,
    fontSize: 11,
    lineHeight: 14,
    flexShrink: 1,
  },
  rightCluster: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    flexShrink: 0,
  },
  reconnectBanner: {
    borderBottomWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  reconnectText: {
    flex: 1,
    fontFamily: HOME_FONTS.sansSemiBold,
    fontSize: 11,
    lineHeight: 15,
  },
  reconnectUnpairBtn: {
    borderWidth: 1,
    borderRadius: 3,
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  reconnectUnpairText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.4,
  },
});
