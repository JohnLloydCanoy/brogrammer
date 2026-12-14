import { ScrollView, StyleSheet, Text, View } from "react-native";
import { COLORS } from "../../theme";
import type { CalloutVariant, InlineSpan, PlanBlock } from "../../services/planMarkdown";

const CALLOUT_ACCENTS: Record<CalloutVariant, { border: string; bg: string; label: string }> = {
  quote: { border: COLORS.borderMuted, bg: COLORS.surfaceDark, label: "" },
  note: { border: COLORS.info, bg: COLORS.infoBg, label: "NOTE" },
  tip: { border: COLORS.success, bg: COLORS.successBgDeep, label: "TIP" },
  important: { border: COLORS.purple, bg: COLORS.purpleBg, label: "IMPORTANT" },
  warning: { border: COLORS.warningBright, bg: COLORS.warningBg, label: "WARNING" },
  caution: { border: COLORS.dangerBright, bg: COLORS.dangerBg, label: "CAUTION" },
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
    color: COLORS.textPrimary,
    fontSize: 20,
    fontWeight: "700",
    marginTop: 4,
  },
  h2: {
    color: COLORS.textBright,
    fontSize: 17,
    fontWeight: "700",
    marginTop: 6,
  },
  h3: {
    color: COLORS.textBody,
    fontSize: 16,
    fontWeight: "700",
    marginTop: 4,
  },
  h4: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: "700",
    marginTop: 2,
  },
  paragraph: {
    color: COLORS.textBody,
    fontSize: 15,
    lineHeight: 22,
  },
  boldText: {
    color: COLORS.textPrimary,
    fontWeight: "700",
  },
  italicText: {
    fontStyle: "italic",
  },
  codeInline: {
    backgroundColor: COLORS.surfaceElevated,
    color: COLORS.textBody,
    fontFamily: "monospace",
    fontSize: 13,
  },
  fileInlineChip: {
    backgroundColor: COLORS.surfaceDark,
    color: COLORS.infoSoft,
    fontFamily: "monospace",
    fontSize: 13,
  },
  linkText: {
    color: COLORS.info,
    textDecorationLine: "underline",
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.borderSubtle,
    marginVertical: 4,
  },
  codeBlock: {
    backgroundColor: COLORS.bgCode,
    borderColor: COLORS.borderSubtle,
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    gap: 6,
  },
  codeLang: {
    color: COLORS.textSubtle,
    fontFamily: "monospace",
    fontSize: 11,
    textTransform: "uppercase",
  },
  codeBlockText: {
    color: COLORS.textBody,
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
    color: COLORS.textBody,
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
    color: COLORS.info,
    fontSize: 14,
    fontWeight: "700",
    minWidth: 20,
    lineHeight: 22,
  },
  listItemText: {
    flex: 1,
    color: COLORS.textBody,
    fontSize: 15,
    lineHeight: 22,
  },
  tableScroll: {
    marginVertical: 2,
  },
  table: {
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: 8,
    overflow: "hidden",
    backgroundColor: COLORS.bgCode,
  },
  tableHeaderRow: {
    flexDirection: "row",
    backgroundColor: COLORS.surfaceDark,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
  },
  tableRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: COLORS.surfaceCard,
  },
  tableHeaderCell: {
    minWidth: 110,
    maxWidth: 220,
    paddingHorizontal: 10,
    paddingVertical: 7,
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: "700",
  },
  tableCell: {
    minWidth: 110,
    maxWidth: 220,
    paddingHorizontal: 10,
    paddingVertical: 7,
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
});
