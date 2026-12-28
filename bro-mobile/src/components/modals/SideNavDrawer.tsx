import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
  type HomeThemePalette,
  type UiThemeId,
} from "../../constants/homeThemes";
import { useBottomInset } from "../../hooks/useKeyboardVisible";
import {
  isProjectOnline,
  type SavedProjectRecord,
} from "../../services/session/projects";
import { clampQuotaPercent, resolveQuotaTone } from "../../services/ui/quotaTone";
import type { TerminalTabInfo, UsageResponse, UsageWindow } from "../../types/protocol";
import { SettingsMonoButton } from "../settings/SettingsPixelControls";
import { SideDrawer } from "../ui";

export interface SideNavDrawerProps {
  visible: boolean;
  displayName: string;
  uiTheme?: UiThemeId;
  onOpenSettings: () => void;
  onClose: () => void;
  projects?: readonly SavedProjectRecord[];
  activeProjectId?: string | null;
  activeProjectName?: string | null;
  onlineProjectIds?: ReadonlySet<string>;
  connectingProjectId?: string | null;
  activeTabs?: readonly TerminalTabInfo[];
  activeTabId?: string | null;
  usage?: UsageResponse | null;
  usageLoading?: boolean;
  usageError?: string | null;
  onRefreshUsage?: () => void;
  onRequestEndSession?: () => void;
  onSelectProject?: (projectId: string) => void;
  onRemoveProject?: (projectId: string) => void;
  onSelectTab?: (tabId: string) => void;
  onCreateTerminal?: () => void;
}

function CompactQuotaBar({
  label,
  win,
  palette,
}: {
  label: string;
  win: UsageWindow | null;
  palette: HomeThemePalette;
}) {
  if (!win) {
    return null;
  }
  const pct = clampQuotaPercent(win.remaining_percent);
  const tone = resolveQuotaTone(pct, palette);
  return (
    <View style={styles.quotaBarCol}>
      <View style={styles.quotaBarHeader}>
        <Text style={[styles.quotaBarLabel, { color: palette.textMuted }]}>{label}</Text>
        <Text style={[styles.quotaBarPct, { color: tone.textColor }]}>{pct}%</Text>
      </View>
      <View style={[styles.quotaTrack, { backgroundColor: palette.canvas }]}>
        <View style={[styles.quotaFill, { width: `${pct}%`, backgroundColor: tone.barColor }]} />
      </View>
    </View>
  );
}

export function SideNavDrawer({
  visible,
  displayName,
  uiTheme = DEFAULT_UI_THEME,
  onOpenSettings,
  onClose,
  projects = [],
  activeProjectId = null,
  activeProjectName = null,
  onlineProjectIds,
  connectingProjectId = null,
  usage = null,
  usageLoading = false,
  usageError = null,
  onRefreshUsage,
  onRequestEndSession,
  onSelectProject,
  onRemoveProject,
  onCreateTerminal,
}: SideNavDrawerProps) {
  const palette = resolveHomeTheme(uiTheme);
  const { bottomInset } = useBottomInset();
  const isConnecting = connectingProjectId !== null;
  const profileLabel = displayName.trim() || "Profile & Settings";
  const showSessionControls = Boolean(onRequestEndSession || onRefreshUsage || usage);

  return (
    <SideDrawer
      visible={visible}
      title="BROGRAMMER"
      uppercaseTitle
      showBrandMark
      uiTheme={uiTheme}
      disabled={isConnecting}
      onClose={onClose}
      footer={
        <View
          style={[
            styles.footerStack,
            {
              backgroundColor: palette.canvas,
              borderTopColor: palette.borderSubtle,
              paddingBottom: Math.max(12, bottomInset + 8),
            },
          ]}
        >
          {showSessionControls ? (
            <View style={styles.sessionFooterBlock}>
              {onRefreshUsage || usage || usageError ? (
                <View
                  style={[
                    styles.quotaCompactCard,
                    {
                      backgroundColor: palette.well,
                      borderColor: palette.borderSubtle,
                    },
                  ]}
                >
                  <View style={styles.quotaHeaderRow}>
                    <Text style={[styles.quotaTitle, { color: palette.textMuted }]}>
                      AGY QUOTA
                    </Text>
                    {onRefreshUsage ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Refresh AGY quota"
                        hitSlop={6}
                        disabled={usageLoading}
                        onPress={onRefreshUsage}
                        style={({ pressed }) => [
                          styles.refreshBtn,
                          pressed && !usageLoading ? { backgroundColor: palette.card } : undefined,
                          usageLoading ? styles.rowDisabled : undefined,
                        ]}
                      >
                        <Ionicons
                          name="refresh"
                          size={14}
                          color={usageLoading ? palette.textMuted : palette.textSecondary}
                        />
                      </Pressable>
                    ) : null}
                  </View>
                  {usageError ? (
                    <Text
                      style={[styles.quotaHint, { color: palette.dangerText }]}
                      numberOfLines={2}
                    >
                      {usageError}
                    </Text>
                  ) : !usage || usage.buckets.length === 0 ? (
                    <Text style={[styles.quotaHint, { color: palette.textMuted }]}>
                      {usageLoading ? "Checking quota..." : "No quota data yet."}
                    </Text>
                  ) : (
                    usage.buckets.map((bucket) => (
                      <View key={bucket.group} style={styles.quotaBucket}>
                        <Text
                          style={[styles.quotaBucketName, { color: palette.textSecondary }]}
                          numberOfLines={1}
                        >
                          {bucket.group}
                        </Text>
                        <View style={styles.quotaBarRow}>
                          <CompactQuotaBar label="5h" win={bucket.five_hour} palette={palette} />
                          <CompactQuotaBar label="Wk" win={bucket.weekly} palette={palette} />
                        </View>
                      </View>
                    ))
                  )}
                </View>
              ) : null}

              {onRequestEndSession ? (
                <SettingsMonoButton
                  label="End Session"
                  variant="danger"
                  size="sm"
                  fullWidth
                  disabled={isConnecting}
                  onPress={() => {
                    onClose();
                    onRequestEndSession();
                  }}
                  palette={palette}
                />
              ) : null}
            </View>
          ) : null}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open profile and settings"
            disabled={isConnecting}
            onPress={() => {
              onClose();
              onOpenSettings();
            }}
            style={({ pressed }) => [
              styles.profileRow,
              {
                backgroundColor: pressed && !isConnecting ? palette.card : palette.well,
                borderColor: pressed && !isConnecting ? palette.borderStrong : palette.borderDefault,
                opacity: isConnecting ? 0.42 : 1,
              },
            ]}
          >
            <Ionicons name="person-circle-outline" size={22} color={palette.textSecondary} />
            <View style={styles.profileCopy}>
              <Text
                style={[styles.profileTitle, { color: palette.textPrimary }]}
                numberOfLines={1}
              >
                {profileLabel}
              </Text>
              {displayName.trim() ? (
                <Text style={[styles.profileSubtitle, { color: palette.textMuted }]}>
                  Settings & preferences
                </Text>
              ) : null}
            </View>
            <Ionicons name="settings-outline" size={18} color={palette.textMuted} />
          </Pressable>
        </View>
      }
    >
      {onCreateTerminal ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="New Terminal"
          disabled={isConnecting}
          onPress={() => {
            onClose();
            onCreateTerminal();
          }}
          style={({ pressed }) => [
            styles.newTerminalBtn,
            {
              backgroundColor: pressed && !isConnecting ? palette.card : palette.well,
              borderColor: pressed && !isConnecting ? palette.borderAccent : palette.borderDefault,
              opacity: isConnecting ? 0.42 : 1,
            },
          ]}
        >
          <Ionicons name="add" size={16} color={palette.textPrimary} />
          <Text style={[styles.newTerminalText, { color: palette.textPrimary }]}>
            NEW TERMINAL
          </Text>
        </Pressable>
      ) : null}

      <View style={[styles.sectionHead, { marginTop: onCreateTerminal ? 12 : 2 }]}>
        <Text style={[styles.sectionLabel, { color: palette.textMuted }]}>PROJECTS</Text>
        <Text style={[styles.sectionLabel, { color: palette.textMuted }]}>
          {projects.length}
        </Text>
      </View>

      <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
        {projects.length === 0 ? (
          <Text style={[styles.emptyText, { color: palette.textMuted }]}>
            No saved projects yet.
          </Text>
        ) : (
          projects.map((project) => {
            const isActive =
              project.projectId === activeProjectId ||
              (activeProjectId === null &&
                activeProjectName !== null &&
                project.projectName === activeProjectName);
            const isOnline = isProjectOnline(
              project.projectId,
              activeProjectId,
              onlineProjectIds,
            );
            const isItemConnecting = connectingProjectId === project.projectId;

            return (
              <View
                key={project.projectId}
                style={[
                  styles.projectRow,
                  {
                    backgroundColor: isActive ? palette.card : "transparent",
                    borderColor: isActive ? palette.borderAccent : "transparent",
                  },
                ]}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${project.projectName}, ${isOnline ? "online" : "offline"}`}
                  disabled={isConnecting}
                  onPress={() => onSelectProject?.(project.projectId)}
                  style={({ pressed }) => [
                    styles.projectMainPress,
                    pressed && !isConnecting ? { opacity: 0.78 } : undefined,
                    isConnecting && !isItemConnecting ? styles.rowDisabled : undefined,
                  ]}
                >
                  <View
                    style={[
                      styles.projectStatusPixel,
                      {
                        backgroundColor: isOnline ? palette.success : palette.borderStrong,
                      },
                    ]}
                  />
                  <Text
                    style={[
                      styles.projectTitle,
                      {
                        fontFamily: isActive ? HOME_FONTS.sansBold : HOME_FONTS.sansRegular,
                        color: isActive ? palette.textPrimary : palette.textSecondary,
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {project.projectName}
                  </Text>
                </Pressable>

                {isItemConnecting ? (
                  <ActivityIndicator
                    size="small"
                    color={palette.accent}
                    style={styles.spinnerSpacing}
                  />
                ) : onRemoveProject ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${project.projectName}`}
                    hitSlop={6}
                    disabled={isConnecting}
                    onPress={() => onRemoveProject(project.projectId)}
                    style={({ pressed }) => [
                      styles.removeBtn,
                      pressed && !isConnecting
                        ? { backgroundColor: palette.dangerMuted }
                        : undefined,
                      isConnecting ? styles.rowDisabled : undefined,
                    ]}
                  >
                    {({ pressed }) => (
                      <Ionicons
                        name="trash-outline"
                        size={15}
                        color={pressed && !isConnecting ? palette.dangerText : palette.textMuted}
                      />
                    )}
                  </Pressable>
                ) : null}
              </View>
            );
          })
        )}
      </ScrollView>
    </SideDrawer>
  );
}

const styles = StyleSheet.create({
  newTerminalBtn: {
    width: "100%",
    minHeight: 44,
    borderRadius: 4,
    borderWidth: 1.5,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  newTerminalText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.7,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 2,
    marginBottom: 8,
  },
  sectionLabel: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.8,
    fontVariant: ["tabular-nums"],
  },
  list: {
    flex: 1,
  },
  listContent: {
    gap: 6,
    paddingBottom: 8,
  },
  emptyText: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13,
    paddingHorizontal: 4,
    paddingVertical: 10,
  },
  projectRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 4,
    borderWidth: 1,
    paddingRight: 6,
  },
  projectMainPress: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingLeft: 10,
    paddingRight: 8,
    paddingVertical: 10,
  },
  projectStatusPixel: {
    width: 8,
    height: 8,
    borderRadius: 1,
    flexShrink: 0,
  },
  projectTitle: {
    flex: 1,
    fontSize: 14,
  },
  spinnerSpacing: {
    marginRight: 6,
  },
  removeBtn: {
    width: 34,
    height: 34,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  footerStack: {
    paddingHorizontal: 14,
    paddingTop: 10,
    borderTopWidth: 1,
    gap: 8,
  },
  sessionFooterBlock: {
    gap: 8,
  },
  quotaCompactCard: {
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  quotaHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  quotaTitle: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.8,
  },
  refreshBtn: {
    width: 26,
    height: 26,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  quotaHint: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 11,
    lineHeight: 15,
  },
  quotaBucket: {
    gap: 4,
  },
  quotaBucketName: {
    fontFamily: HOME_FONTS.sansSemiBold,
    fontSize: 11,
  },
  quotaBarRow: {
    flexDirection: "row",
    gap: 10,
  },
  quotaBarCol: {
    flex: 1,
    gap: 3,
  },
  quotaBarHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
  },
  quotaBarLabel: {
    fontFamily: HOME_FONTS.monoSemiBold,
    fontSize: 11,
  },
  quotaBarPct: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    fontVariant: ["tabular-nums"],
  },
  quotaTrack: {
    height: 5,
    borderRadius: 2,
    overflow: "hidden",
  },
  quotaFill: {
    height: "100%",
  },
  profileRow: {
    width: "100%",
    minHeight: 52,
    borderRadius: 4,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  profileCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  profileTitle: {
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 13,
  },
  profileSubtitle: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 11,
  },
  rowDisabled: {
    opacity: 0.42,
  },
});
