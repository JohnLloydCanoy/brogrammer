import { useMemo, useState } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { getSafeAreaPadding } from "../services/layout";
import {
  buildPlanPreview,
  closePlanReader,
  createPlanReaderState,
  openPlanReader,
} from "../services/planMarkdown";
import { togglePlanViewMode, type PlanViewMode } from "../services/planDrawerHelpers";
import { MarkdownBlocks } from "./MarkdownBlocks";
import { COLORS, ModalSheet } from "./ui";

interface PlanCardProps {
  markdown: string;
}

export function PlanCard({ markdown }: PlanCardProps) {
  const [reader, setReader] = useState(createPlanReaderState);
  const [viewMode, setViewMode] = useState<PlanViewMode>("preview");
  const preview = useMemo(() => buildPlanPreview(markdown), [markdown]);
  const safeArea = getSafeAreaPadding(Platform.OS, StatusBar.currentHeight);

  const metaParts: string[] = [];
  if (preview.stepCount > 0) {
    metaParts.push(`${preview.stepCount} step${preview.stepCount === 1 ? "" : "s"}`);
  }
  if (preview.sectionCount > 0) {
    metaParts.push(`${preview.sectionCount} section${preview.sectionCount === 1 ? "" : "s"}`);
  }

  return (
    <>
      <Pressable
        style={styles.card}
        onPress={() => {
          setViewMode("preview");
          setReader(openPlanReader(markdown));
        }}
      >
        <View style={styles.cardTopRow}>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>PLAN</Text>
          </View>
          {metaParts.length > 0 ? (
            <Text style={styles.metaText}>{metaParts.join(" • ")}</Text>
          ) : null}
          <Text style={styles.openLink}>Tap to read</Text>
        </View>

        <Text style={styles.cardTitle} numberOfLines={2}>
          {preview.title}
        </Text>
        <Text style={styles.cardSummary} numberOfLines={2}>
          {preview.summary}
        </Text>

        {preview.fileChips.length > 0 ? (
          <View style={styles.chipRow}>
            {preview.fileChips.map((chip) => (
              <View key={chip} style={styles.previewChip}>
                <Text style={styles.previewChipText} numberOfLines={1}>
                  {chip}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </Pressable>

      <ModalSheet
        visible={reader.open}
        variant="fullscreen"
        backgroundColor={COLORS.bgDeep}
        headerStyle={styles.readerHeader}
        title={reader.title}
        titleAccessory={
          <View style={styles.badge}>
            <Text style={styles.badgeText}>PLAN</Text>
          </View>
        }
        onClose={() => {
          setViewMode("preview");
          setReader(closePlanReader());
        }}
        headerActions={
          <Pressable
            style={styles.viewCapsule}
            accessibilityRole="button"
            accessibilityLabel={
              viewMode === "preview"
                ? "Switch to raw Markdown"
                : "Switch to Markdown preview"
            }
            onPress={() => setViewMode((cur) => togglePlanViewMode(cur))}
          >
            <Text
              style={[
                styles.capsuleSegment,
                viewMode === "preview" ? styles.capsuleSegmentActive : undefined,
              ]}
            >
              Preview
            </Text>
            <Text
              style={[
                styles.capsuleSegment,
                viewMode === "raw" ? styles.capsuleSegmentActive : undefined,
              ]}
            >
              Raw MD
            </Text>
          </Pressable>
        }
        showCloseButton
      >
        <ScrollView
          style={styles.readerScroll}
          contentContainerStyle={[
            styles.readerContent,
            { paddingBottom: safeArea.paddingBottom + 24 },
          ]}
        >
          {viewMode === "preview" ? (
            <MarkdownBlocks blocks={reader.blocks} />
          ) : (
            <View style={styles.rawBox}>
              <Text selectable style={styles.rawText}>
                {markdown}
              </Text>
            </View>
          )}
        </ScrollView>
      </ModalSheet>
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surfaceDark,
    borderColor: COLORS.infoBorder,
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 8,
  },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  badge: {
    backgroundColor: COLORS.infoBorder,
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  badgeText: {
    color: COLORS.infoText,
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
    color: COLORS.info,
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
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  previewChip: {
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    maxWidth: "100%",
  },
  previewChipText: {
    color: COLORS.infoSoft,
    fontFamily: "monospace",
    fontSize: 11,
  },
  readerHeader: {
    backgroundColor: COLORS.surfaceCard,
    borderBottomColor: COLORS.borderSubtle,
  },
  viewCapsule: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.bgDeep,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 999,
    padding: 2,
  },
  capsuleSegment: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: "600",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  capsuleSegmentActive: {
    backgroundColor: COLORS.infoDark,
    color: COLORS.textPrimary,
  },
  rawBox: {
    backgroundColor: COLORS.surfaceDark,
    borderColor: COLORS.borderSubtle,
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
  },
  rawText: {
    color: COLORS.textBody,
    fontFamily: "monospace",
    fontSize: 12,
    lineHeight: 18,
  },
  readerScroll: {
    flex: 1,
  },
  readerContent: {
    padding: 16,
    gap: 12,
  },
});
