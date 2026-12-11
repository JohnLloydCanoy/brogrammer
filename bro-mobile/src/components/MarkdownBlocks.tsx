import { ScrollView, StyleSheet, Text, View } from "react-native";
import type { CalloutVariant, InlineSpan, PlanBlock } from "../services/planMarkdown";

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

function renderTableBlock(
  block: Extract<PlanBlock, { type: "table" }>,
  key: string,
) {
  return (
    <ScrollView key={key} horizontal showsHorizontalScrollIndicator={false} style={styles.tableScroll}>
      <View style={styles.table}>
        <View style={styles.tableHeaderRow}>
          {block.headers.map((cell, colIdx) => (
            <Text key={`${key}-h-${colIdx}`} selectable style={styles.tableHeaderCell}>
              {renderInlineSpans(cell, `${key}-h-${colIdx}`)}
            </Text>
          ))}
        </View>
        {block.rows.map((row, rowIdx) => (
          <View key={`${key}-r-${rowIdx}`} style={styles.tableRow}>
            {row.map((cell, colIdx) => (
              <Text key={`${key}-r-${rowIdx}-${colIdx}`} selectable style={styles.tableCell}>
                {renderInlineSpans(cell, `${key}-r-${rowIdx}-${colIdx}`)}
              </Text>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function renderMarkdownBlock(block: PlanBlock, index: number) {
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
      <Text key={key} selectable style={headingStyle}>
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
          <Text selectable style={styles.codeBlockText}>
            {block.code}
          </Text>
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
        <Text selectable style={styles.calloutText}>
          {renderInlineSpans(block.spans, key)}
        </Text>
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
            <Text selectable style={styles.listItemText}>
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
            <Text selectable style={styles.listItemText}>
              {renderInlineSpans(item.spans, `${key}-n-${itemIdx}`)}
            </Text>
          </View>
        ))}
      </View>
    );
  }
  if (block.type === "table") {
    return renderTableBlock(block, key);
  }
  return (
    <Text key={key} selectable style={styles.paragraph}>
      {renderInlineSpans(block.spans, key)}
    </Text>
  );
}

export function MarkdownBlocks({ blocks }: { blocks: readonly PlanBlock[] }) {
  if (blocks.length === 0) {
    return null;
  }
  return <View style={styles.container}>{blocks.map((block, idx) => renderMarkdownBlock(block, idx))}</View>;
}

const styles = StyleSheet.create({
  container: {
    gap: 10,
  },
  h1: {
    color: "#F8FAFC",
    fontSize: 20,
    fontWeight: "700",
    marginTop: 4,
  },
  h2: {
    color: "#F1F5F9",
    fontSize: 17,
    fontWeight: "700",
    marginTop: 6,
  },
  h3: {
    color: "#E2E8F0",
    fontSize: 16,
    fontWeight: "700",
    marginTop: 4,
  },
  h4: {
    color: "#CBD5E1",
    fontSize: 14,
    fontWeight: "700",
    marginTop: 2,
  },
  paragraph: {
    color: "#E2E8F0",
    fontSize: 15,
    lineHeight: 22,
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
    fontSize: 13,
  },
  fileInlineChip: {
    backgroundColor: "#0F172A",
    color: "#7DD3FC",
    fontFamily: "monospace",
    fontSize: 13,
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
    fontSize: 14,
    lineHeight: 20,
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
    fontSize: 14,
    fontWeight: "700",
    minWidth: 20,
    lineHeight: 22,
  },
  listItemText: {
    flex: 1,
    color: "#E2E8F0",
    fontSize: 15,
    lineHeight: 22,
  },
  tableScroll: {
    marginVertical: 2,
  },
  table: {
    borderWidth: 1,
    borderColor: "#1E293B",
    borderRadius: 8,
    overflow: "hidden",
    backgroundColor: "#060911",
  },
  tableHeaderRow: {
    flexDirection: "row",
    backgroundColor: "#0F172A",
    borderBottomWidth: 1,
    borderBottomColor: "#1E293B",
  },
  tableRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#111827",
  },
  tableHeaderCell: {
    minWidth: 110,
    maxWidth: 220,
    paddingHorizontal: 10,
    paddingVertical: 7,
    color: "#F8FAFC",
    fontSize: 12,
    fontWeight: "700",
  },
  tableCell: {
    minWidth: 110,
    maxWidth: 220,
    paddingHorizontal: 10,
    paddingVertical: 7,
    color: "#CBD5E1",
    fontSize: 13,
    lineHeight: 18,
  },
});
