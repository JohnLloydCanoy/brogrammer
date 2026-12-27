import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
  resolveProviderColor,
  type HomeThemePalette,
  type UiThemeId,
} from "../../constants/homeThemes";
import { TERMINAL_PROVIDER_ICONS } from "../../constants/terminalProviders";
import {
  MAX_TERMINAL_TABS,
  formatTerminalTabLabel,
} from "../../services/session/terminalTabs";
import type { TerminalTabInfo } from "../../types/protocol";

export interface TerminalTabBarProps {
  tabs: readonly TerminalTabInfo[];
  activeTabId: string | null;
  uiTheme?: UiThemeId;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onCreateTab: () => void;
}

function ProviderIcon({
  tab,
  active,
  palette,
}: {
  tab: TerminalTabInfo;
  active: boolean;
  palette: HomeThemePalette;
}) {
  const spec = TERMINAL_PROVIDER_ICONS[tab.provider];
  const color = active ? resolveProviderColor(tab.provider, palette) : palette.textMuted;
  if (spec.family === "MaterialCommunityIcons") {
    return (
      <MaterialCommunityIcons
        name={spec.name as keyof typeof MaterialCommunityIcons.glyphMap}
        size={15}
        color={color}
      />
    );
  }
  return (
    <Ionicons
      name={spec.name as keyof typeof Ionicons.glyphMap}
      size={15}
      color={color}
    />
  );
}

/** Flat architectural tab bar for concurrent PTY terminals. */
export function TerminalTabBar({
  tabs,
  activeTabId,
  uiTheme = DEFAULT_UI_THEME,
  onSelectTab,
  onCloseTab,
  onCreateTab,
}: TerminalTabBarProps) {
  const palette = resolveHomeTheme(uiTheme);
  const atLimit = tabs.length >= MAX_TERMINAL_TABS;

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: palette.canvas,
          borderBottomColor: palette.borderSubtle,
        },
      ]}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
      >
        {tabs.map((tab) => {
          const isActive = tab.tab_id === activeTabId;
          const spec = TERMINAL_PROVIDER_ICONS[tab.provider];
          const label = formatTerminalTabLabel(tab, tabs);
          const isExited = tab.status === "exited";
          const exitDotColor =
            tab.exit_code !== undefined && tab.exit_code !== null && tab.exit_code !== 0
              ? palette.dangerBorder
              : palette.textMuted;

          return (
            <View
              key={tab.tab_id}
              style={[
                styles.tabItem,
                {
                  borderRightColor: palette.borderSubtle,
                  backgroundColor: isActive ? palette.well : "transparent",
                },
              ]}
            >
              <Pressable
                style={styles.tabPress}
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
                  <ProviderIcon tab={tab} active={isActive} palette={palette} />
                  {isExited ? (
                    <View
                      style={[
                        styles.exitDot,
                        {
                          backgroundColor: exitDotColor,
                          borderColor: palette.canvas,
                        },
                      ]}
                    />
                  ) : null}
                </View>
                <Text
                  style={[
                    styles.tabLabel,
                    {
                      fontFamily: isActive ? HOME_FONTS.monoBold : HOME_FONTS.monoSemiBold,
                      color: isActive ? palette.textPrimary : palette.textMuted,
                    },
                  ]}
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
                  <Ionicons name="close" size={14} color={palette.textMuted} />
                </Pressable>
              ) : null}

              {isActive ? (
                <View
                  pointerEvents="none"
                  style={[styles.activeAccentRule, { backgroundColor: palette.accent }]}
                />
              ) : null}
            </View>
          );
        })}
      </ScrollView>

      <Pressable
        style={({ pressed }) => [
          styles.addBtn,
          {
            borderLeftColor: palette.borderSubtle,
            backgroundColor: pressed && !atLimit ? palette.card : palette.canvas,
            opacity: atLimit ? 0.45 : 1,
          },
        ]}
        accessibilityRole="button"
        accessibilityLabel="New terminal tab"
        disabled={atLimit}
        onPress={onCreateTab}
        hitSlop={6}
      >
        <Ionicons
          name="add"
          size={18}
          color={atLimit ? palette.textMuted : palette.textSecondary}
        />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "stretch",
    borderBottomWidth: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  tabItem: {
    position: "relative",
    minHeight: 38,
    paddingLeft: 11,
    paddingRight: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRightWidth: 1,
  },
  tabPress: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 38,
  },
  iconWrap: {
    width: 16,
    height: 16,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  tabLabel: {
    fontSize: 11,
    letterSpacing: 0.3,
    maxWidth: 78,
  },
  exitDot: {
    position: "absolute",
    top: -2,
    right: -3,
    width: 6,
    height: 6,
    borderRadius: 1,
    borderWidth: 1,
  },
  closeBtn: {
    width: 18,
    height: 22,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 2,
  },
  activeAccentRule: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 2,
  },
  addBtn: {
    width: 38,
    minHeight: 38,
    borderLeftWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
});
