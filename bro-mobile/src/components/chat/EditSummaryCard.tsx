import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
  type UiThemeId,
} from "../../constants/homeThemes";
import {
  canRevertEditSummary,
  fileStatusBadge,
  shouldRenderEditSummary,
} from "../../services/ui/reviewHelpers";
import type { EditSummaryMessage, RevertResultMessage } from "../../types/protocol";

interface EditSummaryCardProps {
  summary: EditSummaryMessage;
  revertResult?: RevertResultMessage;
  reverting: boolean;
  uiTheme?: UiThemeId;
  onRevert: (taskId: string) => void;
}

export const EditSummaryCard = memo(function EditSummaryCard({
  summary,
  revertResult,
  reverting,
  uiTheme = DEFAULT_UI_THEME,
  onRevert,
}: EditSummaryCardProps) {
  if (!shouldRenderEditSummary(summary)) {
    return null;
  }
  const palette = resolveHomeTheme(uiTheme);
  const showRevert = canRevertEditSummary(summary, revertResult, reverting);
  const fileCount = summary.files.length;
  const titleLabel = `EDIT SUMMARY · ${fileCount} ${fileCount === 1 ? "FILE" : "FILES"}`;

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: palette.well,
          borderColor: palette.borderDefault,
        },
      ]}
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color: palette.textPrimary }]}>{titleLabel}</Text>
        {showRevert ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Revert edits"
            style={({ pressed }) => [
              styles.revertBtn,
              {
                backgroundColor: pressed ? palette.danger : palette.dangerMuted,
                borderColor: palette.dangerBorder,
              },
            ]}
            onPress={() => onRevert(summary.task_id)}
          >
            {({ pressed }) => (
              <Text
                style={[
                  styles.revertText,
                  { color: pressed ? palette.onDanger : palette.dangerText },
                ]}
              >
                REVERT
              </Text>
            )}
          </Pressable>
        ) : reverting ? (
          <Text style={[styles.revertingLabel, { color: palette.warningText }]}>
            REVERTING...
          </Text>
        ) : null}
      </View>

      <Text style={[styles.summaryText, { color: palette.textSecondary }]}>
        {summary.summary}
      </Text>

      {summary.files.length > 0 ? (
        <View style={styles.fileList}>
          {summary.files.map((file) => {
            const badge = fileStatusBadge(file.status);
            const badgeColor =
              file.status === "added"
                ? palette.successText
                : file.status === "deleted"
                  ? palette.dangerText
                  : palette.warningText;
            return (
              <View key={`${file.status}:${file.path}`} style={styles.fileRow}>
                <Text style={[styles.badge, { color: badgeColor }]}>{badge.label}</Text>
                <Text
                  style={[styles.filePath, { color: palette.textMuted }]}
                  numberOfLines={1}
                >
                  {file.path}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}

      {summary.pre_dirty_warning ? (
        <View
          style={[
            styles.noticeBox,
            {
              backgroundColor: palette.warningMuted,
              borderColor: palette.warning,
            },
          ]}
        >
          <Text style={[styles.warnText, { color: palette.warningText }]}>
            {summary.pre_dirty_warning}
          </Text>
        </View>
      ) : null}

      {revertResult ? (
        <View
          style={[
            styles.noticeBox,
            revertResult.reverted
              ? {
                  backgroundColor: palette.successMuted,
                  borderColor: palette.success,
                }
              : {
                  backgroundColor: palette.dangerMuted,
                  borderColor: palette.dangerBorder,
                },
          ]}
        >
          <Text
            style={[
              styles.resultText,
              {
                color: revertResult.reverted ? palette.successText : palette.dangerText,
              },
            ]}
          >
            {revertResult.message}
          </Text>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: 4,
    padding: 12,
    gap: 8,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  title: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.7,
    fontVariant: ["tabular-nums"],
  },
  revertBtn: {
    borderWidth: 1,
    borderRadius: 3,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  revertText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.6,
  },
  revertingLabel: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.5,
  },
  summaryText: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 12,
    lineHeight: 17,
  },
  fileList: {
    gap: 5,
  },
  fileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  badge: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11.5,
    width: 14,
  },
  filePath: {
    flex: 1,
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 11.5,
  },
  noticeBox: {
    borderWidth: 1,
    borderRadius: 3,
    padding: 8,
  },
  warnText: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 11,
    lineHeight: 16,
  },
  resultText: {
    fontFamily: HOME_FONTS.sansSemiBold,
    fontSize: 12,
    lineHeight: 16,
  },
});
