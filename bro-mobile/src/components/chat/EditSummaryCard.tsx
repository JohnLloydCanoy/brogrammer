import { Pressable, StyleSheet, Text, View } from "react-native";
import { COLORS } from "../../theme";
import {
  canRevertEditSummary,
  fileStatusBadge,
  shouldRenderEditSummary,
} from "../../services/reviewHelpers";
import type { EditSummaryMessage, RevertResultMessage } from "../../types/protocol";

interface EditSummaryCardProps {
  summary: EditSummaryMessage;
  revertResult?: RevertResultMessage;
  reverting: boolean;
  onRevert: (taskId: string) => void;
}

export function EditSummaryCard({
  summary,
  revertResult,
  reverting,
  onRevert,
}: EditSummaryCardProps) {
  if (!shouldRenderEditSummary(summary)) {
    return null;
  }
  const showRevert = canRevertEditSummary(summary, revertResult, reverting);

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>Edit Summary ({summary.files.length} file(s))</Text>
        {showRevert ? (
          <Pressable style={styles.revertBtn} onPress={() => onRevert(summary.task_id)}>
            <Text style={styles.revertText}>Revert</Text>
          </Pressable>
        ) : reverting ? (
          <Text style={styles.revertingLabel}>Reverting...</Text>
        ) : null}
      </View>

      <Text style={styles.summaryText}>{summary.summary}</Text>

      {summary.files.length > 0 ? (
        <View style={styles.fileList}>
          {summary.files.map((file) => {
            const badge = fileStatusBadge(file.status);
            return (
              <View key={`${file.status}:${file.path}`} style={styles.fileRow}>
                <Text style={[styles.badge, { color: badge.color }]}>{badge.label}</Text>
                <Text style={styles.filePath} numberOfLines={1}>
                  {file.path}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}

      {summary.pre_dirty_warning ? (
        <View style={styles.warnBox}>
          <Text style={styles.warnText}>{summary.pre_dirty_warning}</Text>
        </View>
      ) : null}

      {revertResult ? (
        <View
          style={[
            styles.resultBox,
            revertResult.reverted ? styles.resultOk : styles.resultFail,
          ]}
        >
          <Text
            style={[
              styles.resultText,
              revertResult.reverted ? styles.resultOkText : styles.resultFailText,
            ]}
          >
            {revertResult.message}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surfaceDark,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    gap: 8,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  title: {
    color: COLORS.textBody,
    fontSize: 12,
    fontWeight: "700",
  },
  revertBtn: {
    backgroundColor: COLORS.dangerStrong,
    borderRadius: 6,
    paddingVertical: 5,
    paddingHorizontal: 12,
  },
  revertText: {
    color: COLORS.dangerWhite,
    fontSize: 12,
    fontWeight: "700",
  },
  revertingLabel: {
    color: COLORS.warningBright,
    fontSize: 12,
    fontWeight: "600",
  },
  summaryText: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  fileList: {
    gap: 4,
  },
  fileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  badge: {
    fontFamily: "monospace",
    fontSize: 12,
    fontWeight: "700",
    width: 14,
  },
  filePath: {
    flex: 1,
    fontFamily: "monospace",
    color: COLORS.textMuted,
    fontSize: 12,
  },
  warnBox: {
    backgroundColor: COLORS.warningBg,
    borderColor: COLORS.warning,
    borderWidth: 1,
    borderRadius: 6,
    padding: 8,
  },
  warnText: {
    color: COLORS.warningSoft,
    fontSize: 11,
  },
  resultBox: {
    borderRadius: 6,
    padding: 8,
    borderWidth: 1,
  },
  resultOk: {
    backgroundColor: COLORS.successBg,
    borderColor: COLORS.successStrong,
  },
  resultFail: {
    backgroundColor: COLORS.dangerBg,
    borderColor: COLORS.dangerBorder,
  },
  resultText: {
    fontSize: 12,
    fontWeight: "500",
  },
  resultOkText: {
    color: COLORS.successSoft,
  },
  resultFailText: {
    color: COLORS.dangerText,
  },
});
