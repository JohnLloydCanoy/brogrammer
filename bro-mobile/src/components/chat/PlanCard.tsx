import { useMemo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { buildPlanPreview } from "../../services/session/planMarkdown";
import { CHAT_COLORS, COLORS } from "../../theme";

interface PlanCardProps {
  markdown: string;
  onPress?: () => void;
}

export function PlanCard({ markdown, onPress }: PlanCardProps) {
  const preview = useMemo(() => buildPlanPreview(markdown), [markdown]);

  const metaParts: string[] = [];
  if (preview.stepCount > 0) {
    metaParts.push(`${preview.stepCount} step${preview.stepCount === 1 ? "" : "s"}`);
  }
  if (preview.sectionCount > 0) {
    metaParts.push(`${preview.sectionCount} section${preview.sectionCount === 1 ? "" : "s"}`);
  }

  return (
    <Pressable style={styles.card} onPress={onPress} disabled={!onPress}>
      <View style={styles.cardTopRow}>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>PLAN</Text>
        </View>
        {metaParts.length > 0 ? (
          <Text style={styles.metaText}>{metaParts.join(" • ")}</Text>
        ) : null}
        {onPress ? <Text style={styles.openLink}>Tap to read</Text> : null}
      </View>

      <Text style={styles.cardTitle} numberOfLines={2}>
        {preview.title}
      </Text>
      <Text style={styles.cardSummary} numberOfLines={2}>
        {preview.summary}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surfaceDark,
    borderRadius: 10,
    padding: 14,
    gap: 8,
    alignItems: "flex-start",
  },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "stretch",
    gap: 8,
  },
  badge: {
    backgroundColor: "transparent",
    paddingHorizontal: 0,
    paddingVertical: 0,
    borderRadius: 7,
  },
  badgeText: {
    color: CHAT_COLORS.badgeText,
    fontSize: 10,
    fontWeight: "700",
  },
  metaText: {
    flex: 1,
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: "500",
  },
  openLink: {
    color: CHAT_COLORS.link,
    fontSize: 12,
    fontWeight: "600",
    marginLeft: "auto",
  },
  cardTitle: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontWeight: "700",
  },
  cardSummary: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
});
