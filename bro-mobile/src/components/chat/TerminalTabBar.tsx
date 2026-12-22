import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { TERMINAL_PROVIDER_ICONS } from "../../constants/terminalProviders";
import { MAX_TERMINAL_TABS } from "../../services/session/terminalTabs";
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

/** Icon-only horizontal tab strip for concurrent PTY terminals. */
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
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {tabs.map((tab) => {
          const isActive = tab.tab_id === activeTabId;
          const spec = TERMINAL_PROVIDER_ICONS[tab.provider];
          const isExited = tab.status === "exited";
          const exitDotColor =
            tab.exit_code !== undefined && tab.exit_code !== null && tab.exit_code !== 0
              ? COLORS.dangerBright
              : COLORS.textSubtle;

          return (
            <View
              key={tab.tab_id}
              style={[styles.tabPill, isActive ? styles.tabPillActive : undefined]}
            >
              <Pressable
                style={styles.tabIconBtn}
                accessibilityRole="tab"
                accessibilityState={{ selected: isActive }}
                accessibilityLabel={spec.accessibilityLabel}
                onPress={() => onSelectTab(tab.tab_id)}
              >
                <ProviderIcon tab={tab} active={isActive} />
                {isExited ? (
                  <View style={[styles.exitDot, { backgroundColor: exitDotColor }]} />
                ) : null}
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
          );
        })}
      </ScrollView>

      <Pressable
        style={[styles.addBtn, atLimit ? styles.addBtnDisabled : undefined]}
        accessibilityRole="button"
        accessibilityLabel="New terminal tab"
        disabled={atLimit}
        onPress={onCreateTab}
      >
        <Ionicons
          name="add"
          size={20}
          color={atLimit ? COLORS.textSubtle : COLORS.textPrimary}
        />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.bgDeep,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.borderSubtle,
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 8,
  },
  scrollContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingRight: 4,
  },
  tabPill: {
    flexDirection: "row",
    alignItems: "center",
    height: 34,
    borderRadius: 10,
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingHorizontal: 4,
  },
  tabPillActive: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.borderMuted,
  },
  tabIconBtn: {
    width: 32,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  exitDot: {
    position: "absolute",
    top: 4,
    right: 4,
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
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  addBtnDisabled: {
    opacity: 0.4,
  },
});
