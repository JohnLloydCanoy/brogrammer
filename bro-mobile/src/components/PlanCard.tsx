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
  type CalloutVariant,
  type InlineSpan,
  type PlanBlock,
} from "../services/planMarkdown";

interface PlanCardProps {
  markdown: string;
}

const CALLOUT_ACCENTS: Record<CalloutVariant, { border: string; bg: string; label: string }> = {
  quote: { border: "#475569", bg: "#0F172A", label: "" },
  note: { border: "#38BDF8", bg: "#082F49", label: "NOTE" },
  tip: { border: "#34D399", bg: "#022C22", label: "TIP" },
  important: { border: "#A78BFA", bg: "#2E1065", label: "IMPORTANT" },
  warning: { border: "#FBBF24", bg: "#451A03", label: "WARNING" },
  caution: { border: "#F43F5E", bg: "#3F1D2B", label: "CAUTION" },
};

function renderInlineSpans(spans: readonly InlineSpan[], keyPrefix: string) {
  return spans.map((span, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (span.type === "bold") {
      return (
        <Text key={key} style={styles.boldText}>
          {span.text}
        </Text>
      );
    }
    if (span.type === "italic") {
      return (
        <Text key={key} style={styles.italicText}>
          {span.text}
        </Text>
      );
    }
    if (span.type === "code") {
      return (
        <Text key={key} style={span.isFilePath ? styles.fileInlineChip : styles.codeInline}>
          {` ${span.text} `}
        </Text>
      );
    }
    if (span.type === "link") {
      return (
        <Text key={key} style={styles.linkText}>
          {span.label}
        </Text>
      );
    }
    return <Text key={key}>{span.text}</Text>;
  });
}

function renderPlanBlock(block: PlanBlock, index: number) {
  const key = `block-${index}`;
  if (block.type === "heading") {
    const headingStyle =
      block.level === 1
        ? styles.h1
        : block.level === 2
          ? styles.h2
          : block.level === 3
            ? styles.h3
            : styles.h4;
    return (
      <Text key={key} style={headingStyle}>
        {renderInlineSpans(block.spans, key)}
      </Text>
    );
  }
  if (block.type === "divider") {
    return <View key={key} style={styles.divider} />;
  }
  if (block.type === "code_block") {
    return (
      <View key={key} style={styles.codeBlock}>
        {block.language ? <Text style={styles.codeLang}>{block.language}</Text> : null}
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <Text style={styles.codeBlockText}>{block.code}</Text>
        </ScrollView>
      </View>
    );
  }
  if (block.type === "callout") {
    const accent = CALLOUT_ACCENTS[block.variant];
    return (
      <View
        key={key}
        style={[
          styles.calloutBox,
          { borderLeftColor: accent.border, backgroundColor: accent.bg },
        ]}
      >
        {accent.label ? (
          <Text style={[styles.calloutLabel, { color: accent.border }]}>{accent.label}</Text>
        ) : null}
        <Text style={styles.calloutText}>{renderInlineSpans(block.spans, key)}</Text>
      </View>
    );
  }
  if (block.type === "bullet_list") {
    return (
      <View key={key} style={styles.listGroup}>
        {block.items.map((item, itemIdx) => (
          <View key={`${key}-b-${itemIdx}`} style={styles.listRow}>
            <Text style={styles.listMarker}>
              {item.checked === undefined ? "•" : item.checked ? "[x]" : "[ ]"}
            </Text>
            <Text style={styles.listItemText}>
              {renderInlineSpans(item.spans, `${key}-b-${itemIdx}`)}
            </Text>
          </View>
        ))}
      </View>
    );
  }
  if (block.type === "numbered_list") {
    return (
      <View key={key} style={styles.listGroup}>
        {block.items.map((item, itemIdx) => (
          <View key={`${key}-n-${itemIdx}`} style={styles.listRow}>
            <Text style={styles.listMarker}>{item.number}.</Text>
            <Text style={styles.listItemText}>
              {renderInlineSpans(item.spans, `${key}-n-${itemIdx}`)}
            </Text>
          </View>
        ))}
      </View>
    );
  }
  return (
    <Text key={key} style={styles.paragraph}>
      {renderInlineSpans(block.spans, key)}
    </Text>
  );
}

export function PlanCard({ markdown }: PlanCardProps) {
  const [reader, setReader] = useState(createPlanReaderState);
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
      <Pressable style={styles.card} onPress={() => setReader(openPlanReader(markdown))}>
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
        onRequestClose={() => setReader(closePlanReader())}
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
            <Pressable style={styles.closeBtn} onPress={() => setReader(closePlanReader())}>
              <Text style={styles.closeBtnText}>Close</Text>
            </Pressable>
          </View>

          <ScrollView
            style={styles.readerScroll}
            contentContainerStyle={[
              styles.readerContent,
              { paddingBottom: safeArea.paddingBottom + 24 },
            ]}
          >
            {reader.blocks.map((block, idx) => renderPlanBlock(block, idx))}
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
  readerTitle: {
    flex: 1,
    color: "#F8FAFC",
    fontSize: 16,
    fontWeight: "700",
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
  h1: {
    color: "#F8FAFC",
    fontSize: 21,
    fontWeight: "700",
    marginTop: 4,
  },
  h2: {
    color: "#E2E8F0",
    fontSize: 18,
    fontWeight: "700",
    marginTop: 8,
  },
  h3: {
    color: "#CBD5E1",
    fontSize: 16,
    fontWeight: "700",
    marginTop: 6,
  },
  h4: {
    color: "#94A3B8",
    fontSize: 14,
    fontWeight: "700",
    marginTop: 4,
  },
  paragraph: {
    color: "#CBD5E1",
    fontSize: 14,
    lineHeight: 21,
  },
  boldText: {
    color: "#F8FAFC",
    fontWeight: "700",
  },
  italicText: {
    fontStyle: "italic",
  },
  codeInline: {
    backgroundColor: "#1E293B",
    color: "#E2E8F0",
    fontFamily: "monospace",
    fontSize: 12,
  },
  fileInlineChip: {
    backgroundColor: "#0F172A",
    color: "#7DD3FC",
    fontFamily: "monospace",
    fontSize: 12,
  },
  linkText: {
    color: "#38BDF8",
    textDecorationLine: "underline",
  },
  divider: {
    height: 1,
    backgroundColor: "#1E293B",
    marginVertical: 4,
  },
  codeBlock: {
    backgroundColor: "#060911",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    gap: 6,
  },
  codeLang: {
    color: "#64748B",
    fontFamily: "monospace",
    fontSize: 11,
    textTransform: "uppercase",
  },
  codeBlockText: {
    color: "#E2E8F0",
    fontFamily: "monospace",
    fontSize: 12,
    lineHeight: 18,
  },
  calloutBox: {
    borderLeftWidth: 3,
    borderRadius: 6,
    padding: 10,
    gap: 4,
  },
  calloutLabel: {
    fontSize: 11,
    fontWeight: "700",
  },
  calloutText: {
    color: "#E2E8F0",
    fontSize: 13,
    lineHeight: 19,
  },
  listGroup: {
    gap: 6,
  },
  listRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  listMarker: {
    color: "#38BDF8",
    fontSize: 13,
    fontWeight: "700",
    minWidth: 20,
  },
  listItemText: {
    flex: 1,
    color: "#CBD5E1",
    fontSize: 14,
    lineHeight: 20,
  },
});
