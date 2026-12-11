import { useMemo, useState } from "react";
import {
  Modal,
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

      <Modal
        visible={reader.open}
        animationType="slide"
        onRequestClose={() => {
          setViewMode("preview");
          setReader(closePlanReader());
        }}
      >
        <View style={styles.readerScreen}>
          <View style={[styles.readerHeader, { paddingTop: safeArea.paddingTop }]}>
            <View style={styles.readerHeaderLeft}>
              <View style={styles.badge}>
                <Text style={styles.badgeText}>PLAN</Text>
              </View>
              <Text style={styles.readerTitle} numberOfLines={1}>
                {reader.title}
              </Text>
            </View>
            <View style={styles.readerHeaderRight}>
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
              <Pressable
                style={styles.closeBtn}
                onPress={() => {
                  setViewMode("preview");
                  setReader(closePlanReader());
                }}
              >
                <Text style={styles.closeBtnText}>Close</Text>
              </Pressable>
            </View>
          </View>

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
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#0F172A",
    borderColor: "#1E3A8A",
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
    backgroundColor: "#1E3A8A",
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  badgeText: {
    color: "#93C5FD",
    fontSize: 10,
    fontWeight: "700",
  },
  metaText: {
    flex: 1,
    color: "#94A3B8",
    fontSize: 11,
    fontWeight: "500",
  },
  openLink: {
    color: "#38BDF8",
    fontSize: 12,
    fontWeight: "600",
    marginLeft: "auto",
  },
  cardTitle: {
    color: "#F8FAFC",
    fontSize: 15,
    fontWeight: "700",
  },
  cardSummary: {
    color: "#CBD5E1",
    fontSize: 13,
    lineHeight: 18,
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  previewChip: {
    backgroundColor: "#1E293B",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    maxWidth: "100%",
  },
  previewChipText: {
    color: "#7DD3FC",
    fontFamily: "monospace",
    fontSize: 11,
  },
  readerScreen: {
    flex: 1,
    backgroundColor: "#0B0F17",
  },
  readerHeader: {
    backgroundColor: "#111827",
    borderBottomColor: "#1E293B",
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingBottom: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  readerHeaderLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  readerHeaderRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  viewCapsule: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#0B0F17",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 999,
    padding: 2,
  },
  capsuleSegment: {
    color: "#94A3B8",
    fontSize: 11,
    fontWeight: "600",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  capsuleSegmentActive: {
    backgroundColor: "#1D4ED8",
    color: "#F8FAFC",
  },
  readerTitle: {
    flex: 1,
    color: "#F8FAFC",
    fontSize: 16,
    fontWeight: "700",
  },
  rawBox: {
    backgroundColor: "#0F172A",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
  },
  rawText: {
    color: "#E2E8F0",
    fontFamily: "monospace",
    fontSize: 12,
    lineHeight: 18,
  },
  closeBtn: {
    backgroundColor: "#1E293B",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  closeBtnText: {
    color: "#E2E8F0",
    fontSize: 12,
    fontWeight: "600",
  },
  readerScroll: {
    flex: 1,
  },
  readerContent: {
    padding: 16,
    gap: 12,
  },
});
