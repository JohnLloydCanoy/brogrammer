import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Button, SideDrawer } from "../ui";
import type { SavedConversationSummary } from "../../services/session/chatCache";
import {
  isProjectOnline,
  type SavedProjectRecord,
} from "../../services/session/projects";
import type { TerminalTabInfo, UsageResponse, UsageWindow } from "../../types/protocol";
import { COLORS, RADII } from "../../theme";

export interface SideNavDrawerProps {
  visible: boolean;
  displayName: string;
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
  // Legacy optional props retained until Phase 2 cleans up ChatScreen callers.
  conversations?: readonly SavedConversationSummary[];
  activeConversationId?: string | null;
  connectingConversationId?: string | null;
  taskRunning?: boolean;
  onNewChat?: () => void;
  onSelectConversation?: (conversation: SavedConversationSummary) => void;
}

function quotaColor(percent: number): string {
  if (percent < 10) {
    return COLORS.dangerLight;
  }
  if (percent < 25) {
    return COLORS.warningBright;
  }
  return COLORS.success;
}

function CompactQuotaBar({ label, win }: { label: string; win: UsageWindow | null }) {
  if (!win) {
    return null;
  }
  const pct = Math.max(0, Math.min(100, Math.round(win.remaining_percent)));
  const color = quotaColor(pct);
  return (
    <View style={styles.quotaBarCol}>
      <View style={styles.quotaBarHeader}>
        <Text style={styles.quotaBarLabel}>{label}</Text>
        <Text style={[styles.quotaBarPct, { color }]}>{pct}%</Text>
      </View>
      <View style={styles.quotaTrack}>
        <View style={[styles.quotaFill, { width: `${pct}%`, backgroundColor: color }]} />
      </View>
    </View>
  );
}

export function SideNavDrawer({
  visible,
  displayName,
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
  connectingConversationId = null,
}: SideNavDrawerProps) {
  const isConnecting = connectingProjectId !== null || connectingConversationId !== null;
  const profileLabel = displayName.trim() || "Profile & Settings";
  const showSessionControls = Boolean(onRequestEndSession || onRefreshUsage || usage);

  return (
    <SideDrawer
      visible={visible}
      title="Brogrammer"
      disabled={isConnecting}
      onClose={onClose}
      footer={
        <View style={styles.footerStack}>
          {showSessionControls ? (
            <View style={styles.sessionFooterBlock}>
              {onRefreshUsage || usage || usageError ? (
                <View style={styles.quotaCompactCard}>
                  <View style={styles.quotaHeaderRow}>
                    <Text style={styles.quotaTitle}>Account Quota</Text>
                    {onRefreshUsage ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Refresh account quota"
                        hitSlop={6}
                        disabled={usageLoading}
                        onPress={onRefreshUsage}
                      >
                        <Ionicons
                          name="refresh"
                          size={14}
                          color={usageLoading ? COLORS.textSubtle : COLORS.textMuted}
                        />
                      </Pressable>
                    ) : null}
                  </View>
                  {usageError ? (
                    <Text style={styles.quotaHint} numberOfLines={1}>
                      {usageError}
                    </Text>
                  ) : !usage || usage.buckets.length === 0 ? (
                    <Text style={styles.quotaHint}>
                      {usageLoading ? "Checking quota..." : "No quota data yet."}
                    </Text>
                  ) : (
                    usage.buckets.map((bucket) => (
                      <View key={bucket.group} style={styles.quotaBucket}>
                        <Text style={styles.quotaBucketName} numberOfLines={1}>
                          {bucket.group}
                        </Text>
                        <View style={styles.quotaBarRow}>
                          <CompactQuotaBar label="5h" win={bucket.five_hour} />
                          <CompactQuotaBar label="Wk" win={bucket.weekly} />
                        </View>
                      </View>
                    ))
                  )}
                </View>
              ) : null}

              {onRequestEndSession ? (
                <Button
                  label="End Session"
                  variant="danger"
                  size="sm"
                  fullWidth
                  disabled={isConnecting}
                  onPress={() => {
                    onClose();
                    onRequestEndSession();
                  }}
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
              pressed && !isConnecting ? styles.rowPressed : undefined,
              isConnecting ? styles.rowDisabled : undefined,
            ]}
          >
            <Ionicons name="person-circle-outline" size={24} color={COLORS.textSecondary} />
            <View style={styles.profileCopy}>
              <Text style={styles.profileTitle} numberOfLines={1}>
                {profileLabel}
              </Text>
              {displayName.trim() ? (
                <Text style={styles.profileSubtitle}>Settings & preferences</Text>
              ) : null}
            </View>
            <Ionicons name="settings-outline" size={18} color={COLORS.textMuted} />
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
            styles.newTerminalRow,
            pressed && !isConnecting ? styles.rowPressed : undefined,
            isConnecting ? styles.rowDisabled : undefined,
          ]}
        >
          <Ionicons name="add-circle-outline" size={20} color={COLORS.accent} />
          <Text style={styles.newTerminalText}>New Terminal</Text>
        </Pressable>
      ) : null}

      <Text style={styles.sectionLabel}>Projects</Text>

      <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
        {projects.length === 0 ? (
          <Text style={styles.emptyText}>No saved projects yet.</Text>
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
              <View key={project.projectId} style={styles.projectGroup}>
                <View style={[styles.projectRow, isActive ? styles.projectRowActive : undefined]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${project.projectName}, ${isOnline ? "online" : "offline"}`}
                    disabled={isConnecting}
                    onPress={() => onSelectProject?.(project.projectId)}
                    style={({ pressed }) => [
                      styles.projectMainPress,
                      pressed && !isConnecting ? styles.rowPressed : undefined,
                      isConnecting && !isItemConnecting ? styles.rowDisabled : undefined,
                    ]}
                  >
                    <View
                      style={[
                        styles.projectStatusDot,
                        isOnline ? styles.projectStatusDotOnline : styles.projectStatusDotOffline,
                      ]}
                    />
                    <View style={styles.projectCopy}>
                      <Text
                        style={[
                          styles.projectTitle,
                          isActive ? styles.projectTitleActive : undefined,
                        ]}
                        numberOfLines={1}
                      >
                        {project.projectName}
                      </Text>
                    </View>
                  </Pressable>

                  {isItemConnecting ? (
                    <ActivityIndicator size="small" color={COLORS.accent} />
                  ) : onRemoveProject ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${project.projectName}`}
                      hitSlop={6}
                      disabled={isConnecting}
                      onPress={() => onRemoveProject(project.projectId)}
                      style={({ pressed }) => [
                        styles.removeBtn,
                        pressed && !isConnecting ? styles.rowPressed : undefined,
                        isConnecting ? styles.rowDisabled : undefined,
                      ]}
                    >
                      <Ionicons name="trash-outline" size={16} color={COLORS.textMuted} />
                    </Pressable>
                  ) : null}
                </View>
              </View>
            );
          })
        )}
      </ScrollView>
    </SideDrawer>
  );
}

const styles = StyleSheet.create({
  newTerminalRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  newTerminalText: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: "600",
  },
  sectionLabel: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: "600",
    paddingHorizontal: 6,
    marginTop: 12,
    marginBottom: 8,
  },
  list: {
    flex: 1,
  },
  listContent: {
    gap: 4,
    paddingBottom: 8,
  },
  emptyText: {
    color: COLORS.textSubtle,
    fontSize: 13,
    paddingHorizontal: 6,
    paddingVertical: 12,
  },
  projectGroup: {
    gap: 2,
  },
  projectRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: RADII.sm,
    paddingRight: 6,
  },
  projectRowActive: {
    backgroundColor: COLORS.border,
  },
  projectMainPress: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  projectStatusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    flexShrink: 0,
  },
  projectStatusDotOnline: {
    backgroundColor: COLORS.success,
  },
  projectStatusDotOffline: {
    backgroundColor: COLORS.textSubtle,
  },
  projectCopy: {
    flex: 1,
    gap: 2,
  },
  projectTitle: {
    color: COLORS.textBody,
    fontSize: 14,
    fontWeight: "500",
  },
  projectTitleActive: {
    color: COLORS.textPrimary,
    fontWeight: "600",
  },
  removeBtn: {
    padding: 6,
    borderRadius: RADII.sm,
  },
  footerStack: {
    gap: 10,
  },
  sessionFooterBlock: {
    gap: 8,
  },
  quotaCompactCard: {
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.bgCode,
  },
  quotaHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  quotaTitle: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: "600",
  },
  quotaHint: {
    color: COLORS.textSubtle,
    fontSize: 11,
  },
  quotaBucket: {
    gap: 3,
  },
  quotaBucketName: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: "500",
  },
  quotaBarRow: {
    flexDirection: "row",
    gap: 10,
  },
  quotaBarCol: {
    flex: 1,
    gap: 2,
  },
  quotaBarHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  quotaBarLabel: {
    color: COLORS.textSubtle,
    fontSize: 10,
    fontWeight: "600",
  },
  quotaBarPct: {
    fontSize: 10,
    fontWeight: "700",
  },
  quotaTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.bg,
    overflow: "hidden",
  },
  quotaFill: {
    height: "100%",
    borderRadius: 2,
  },
  profileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: RADII.md,
    paddingHorizontal: 8,
    paddingVertical: 10,
  },
  profileCopy: {
    flex: 1,
    gap: 1,
  },
  profileTitle: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: "600",
  },
  profileSubtitle: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  rowPressed: {
    opacity: 0.72,
  },
  rowDisabled: {
    opacity: 0.45,
  },
});
