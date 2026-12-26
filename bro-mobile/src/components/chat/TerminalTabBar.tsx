import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { TERMINAL_PROVIDER_ICONS } from "../../constants/terminalProviders";
import {
  MAX_TERMINAL_TABS,
  formatTerminalTabLabel,
} from "../../services/session/terminalTabs";
import { COLORS } from "../../theme";
import type { TerminalTabInfo } from "../../types/protocol";

export interface TerminalTabBarProps {
  tabs: readonly TerminalTabInfo[];
  activeTabId: string | null;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onCreateTab: () => void;
}

function ProviderIcon({
  tab,
  active,
}: {
  tab: TerminalTabInfo;
  active: boolean;
}) {
  const spec = TERMINAL_PROVIDER_ICONS[tab.provider];
  const color = active ? spec.color : COLORS.textMuted;
  if (spec.family === "MaterialCommunityIcons") {
    return (
      <MaterialCommunityIcons
        name={spec.name as keyof typeof MaterialCommunityIcons.glyphMap}
        size={18}
        color={color}
      />
    );
  }
  return (
    <Ionicons
      name={spec.name as keyof typeof Ionicons.glyphMap}
      size={18}
      color={color}
    />
  );
}

const SCOOP_SIZE = 14;

/** Folder-style icon tab bar for concurrent PTY terminals. */
export function TerminalTabBar({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onCreateTab,
}: TerminalTabBarProps) {
  const atLimit = tabs.length >= MAX_TERMINAL_TABS;

  return (
    <View style={styles.bar}>
      <View style={styles.folderShelf}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
        >
          {tabs.map((tab, index) => {
            const isActive = tab.tab_id === activeTabId;
            const spec = TERMINAL_PROVIDER_ICONS[tab.provider];
            const label = formatTerminalTabLabel(tab, tabs);
            const isExited = tab.status === "exited";
            const exitDotColor =
              tab.exit_code !== undefined && tab.exit_code !== null && tab.exit_code !== 0
                ? COLORS.dangerBright
                : COLORS.textSubtle;

            return (
              <View
                key={tab.tab_id}
                style={[styles.tabFolder, isActive ? styles.tabFolderActive : undefined]}
              >
                {isActive ? (
                  <View style={styles.activeTabSurface} pointerEvents="none" />
                ) : null}
                {isActive && index > 0 ? (
                  <View style={styles.scoopLeft} pointerEvents="none">
                    <View style={styles.scoopLeftCutout} />
                  </View>
                ) : null}
                <View style={styles.tabRow}>
                  <Pressable
                    style={styles.tabIconBtn}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: isActive }}
                    accessibilityLabel={
                      isExited
                        ? `${label} (${spec.accessibilityLabel}, exited)`
                        : `${label} (${spec.accessibilityLabel})`
                    }
                    onPress={() => onSelectTab(tab.tab_id)}
                  >
                    <View style={styles.iconWrap}>
                      <ProviderIcon tab={tab} active={isActive} />
                      {isExited ? (
                        <View style={[styles.exitDot, { backgroundColor: exitDotColor }]} />
                      ) : null}
                    </View>
                    <Text
                      style={[styles.tabLabel, isActive ? styles.tabLabelActive : undefined]}
                      numberOfLines={1}
                    >
                      {label}
                    </Text>
                  </Pressable>
                  {isActive ? (
                    <Pressable
                      style={styles.closeBtn}
                      accessibilityRole="button"
                      accessibilityLabel="Close terminal tab"
                      onPress={() => onCloseTab(tab.tab_id)}
                      hitSlop={6}
                    >
                      <Ionicons name="close" size={14} color={COLORS.textMuted} />
                    </Pressable>
                  ) : null}
                </View>
                {isActive ? (
                  <View style={styles.scoopRight} pointerEvents="none">
                    <View style={styles.scoopRightCutout} />
                  </View>
                ) : null}
              </View>
            );
          })}
        </ScrollView>

        <Pressable
          style={[styles.addBtn, atLimit ? styles.addBtnDisabled : undefined]}
          accessibilityRole="button"
          accessibilityLabel="New terminal tab"
          disabled={atLimit}
          onPress={onCreateTab}
          hitSlop={6}
        >
          <Ionicons
            name="add"
            size={20}
            color={atLimit ? COLORS.textSubtle : COLORS.textPrimary}
          />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: "transparent",
    paddingHorizontal: 0,
    paddingTop: 6,
  },
  folderShelf: {
    flexDirection: "row",
    alignItems: "flex-end",
    backgroundColor: "transparent",
  },
  scrollContent: {
    flexDirection: "row",
    alignItems: "flex-end",
    flexGrow: 1,
    paddingRight: SCOOP_SIZE,
  },
  tabFolder: {
    alignItems: "center",
    justifyContent: "center",
    height: 38,
    paddingHorizontal: 10,
    backgroundColor: "transparent",
    position: "relative",
  },
  tabFolderActive: {
    zIndex: 2,
  },
  activeTabSurface: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: COLORS.bgCode,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    overflow: "hidden",
  },
  scoopLeft: {
    position: "absolute",
    bottom: 0,
    left: -SCOOP_SIZE,
    width: SCOOP_SIZE,
    height: SCOOP_SIZE,
    backgroundColor: COLORS.bgCode,
  },
  scoopLeftCutout: {
    width: SCOOP_SIZE,
    height: SCOOP_SIZE,
    backgroundColor: COLORS.bgDeep,
    borderBottomRightRadius: SCOOP_SIZE,
  },
  scoopRight: {
    position: "absolute",
    bottom: 0,
    right: -SCOOP_SIZE,
    width: SCOOP_SIZE,
    height: SCOOP_SIZE,
    backgroundColor: COLORS.bgCode,
  },
  scoopRightCutout: {
    width: SCOOP_SIZE,
    height: SCOOP_SIZE,
    backgroundColor: COLORS.bgDeep,
    borderBottomLeftRadius: SCOOP_SIZE,
  },
  tabRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  tabIconBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    height: 28,
    paddingHorizontal: 6,
  },
  iconWrap: {
    width: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  tabLabel: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: "600",
    maxWidth: 74,
  },
  tabLabelActive: {
    color: COLORS.textPrimary,
  },
  exitDot: {
    position: "absolute",
    top: -1,
    right: -2,
    width: 7,
    height: 7,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: COLORS.bgDeep,
  },
  closeBtn: {
    width: 22,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: -2,
  },
  addBtn: {
    width: 36,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "transparent",
    flexShrink: 0,
  },
  addBtnDisabled: {
    opacity: 0.4,
  },
});
