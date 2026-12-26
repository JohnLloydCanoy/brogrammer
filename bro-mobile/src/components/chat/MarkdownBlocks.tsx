import { memo } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { CHAT_COLORS, COLORS } from "../../theme";
import { isNativeSelectionEnabledForToken } from "../../types/fileSelection";
import type { CalloutVariant, InlineSpan, PlanBlock } from "../../services/session/planMarkdown";
import { CopyButton } from "../ui/buttons/CopyButton";

const CALLOUT_ACCENTS: Record<CalloutVariant, { border: string; bg: string; label: string }> = {
  quote: { border: COLORS.borderMuted, bg: COLORS.surfaceDark, label: "" },
  note: { border: COLORS.info, bg: COLORS.infoBg, label: "NOTE" },
  tip: { border: COLORS.success, bg: COLORS.successBgDeep, label: "TIP" },
  important: { border: COLORS.purple, bg: COLORS.purpleBg, label: "IMPORTANT" },
  warning: { border: COLORS.warningBright, bg: COLORS.warningBg, label: "WARNING" },
  caution: { border: COLORS.dangerBright, bg: COLORS.dangerBg, label: "CAUTION" },
};

function renderInlineSpans(
  spans: readonly InlineSpan[],
  keyPrefix: string,
  onFileChipPress?: (key: string, filePath: string) => void,
  projectFiles?: readonly string[],
) {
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
      const canTap = Boolean(span.isFilePath && onFileChipPress);
      const allowNativeSelect =
        span.isFilePath && projectFiles && projectFiles.length > 0
          ? isNativeSelectionEnabledForToken(span.text, projectFiles)
          : undefined;
      const chipStyle = span.isFilePath ? styles.fileInlineChip : styles.codeInline;
      const textStyle = span.isFilePath ? styles.fileInlineChipText : styles.codeInlineText;
      if (canTap) {
        return (
          <Pressable
            key={key}
            style={chipStyle}
            accessibilityRole="button"
            accessibilityLabel={span.text}
            accessibilityHint="Tap to mention file"
            onPress={() => onFileChipPress?.(key, span.text)}
          >
            <Text style={textStyle} selectable={allowNativeSelect}>
              {span.text}
            </Text>
          </Pressable>
        );
      }
      return (
        <Text
          key={key}
          style={span.isFilePath ? styles.fileInlinePlain : styles.codeInlinePlain}
          selectable={allowNativeSelect}
        >
          {span.text}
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
  onFileChipPress?: (key: string, filePath: string) => void,
  projectFiles?: readonly string[],
) {
  return (
    <ScrollView key={key} horizontal showsHorizontalScrollIndicator={false} style={styles.tableScroll}>
      <View style={styles.table}>
        <View style={styles.tableHeaderRow}>
          {block.headers.map((cell, colIdx) => (
            <Text key={`${key}-h-${colIdx}`} selectable style={styles.tableHeaderCell}>
              {renderInlineSpans(cell, `${key}-h-${colIdx}`, onFileChipPress, projectFiles)}
            </Text>
          ))}
        </View>
        {block.rows.map((row, rowIdx) => (
          <View key={`${key}-r-${rowIdx}`} style={styles.tableRow}>
            {row.map((cell, colIdx) => (
              <Text key={`${key}-r-${rowIdx}-${colIdx}`} selectable style={styles.tableCell}>
                {renderInlineSpans(
                  cell,
                  `${key}-r-${rowIdx}-${colIdx}`,
                  onFileChipPress,
                  projectFiles,
                )}
              </Text>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function renderMarkdownBlock(
  block: PlanBlock,
  index: number,
  onFileChipPress?: (key: string, filePath: string) => void,
  projectFiles?: readonly string[],
) {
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
        {renderInlineSpans(block.spans, key, onFileChipPress, projectFiles)}
      </Text>
    );
  }
  if (block.type === "divider") {
    return <View key={key} style={styles.divider} />;
  }
  if (block.type === "code_block") {
    if (!block.code.trim()) {
      return null;
    }
    return (
      <View key={key} style={styles.codeBlock}>
        <View style={styles.codeHeader}>
          <Text style={styles.codeLang}>{block.language ?? ""}</Text>
          <CopyButton
            text={block.code}
            showLabel={false}
            iconSize={14}
            accessibilityLabel="Copy code snippet"
          />
        </View>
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
          {renderInlineSpans(block.spans, key, onFileChipPress, projectFiles)}
        </Text>
      </View>
    );
  }
  if (block.type === "bullet_list") {
    return (
      <View key={key} style={styles.listGroup}>
        {block.items.map((item, itemIdx) => (
          <View key={`${key}-b-${itemIdx}`} style={styles.listRow}>
            {item.checked === undefined ? (
              <View style={styles.bulletCircleWrap}>
                <View style={styles.bulletCircle} />
              </View>
            ) : (
              <Text style={styles.listMarker}>{item.checked ? "[x]" : "[ ]"}</Text>
            )}
            <Text selectable style={styles.listItemText}>
              {renderInlineSpans(
                item.spans,
                `${key}-b-${itemIdx}`,
                onFileChipPress,
                projectFiles,
              )}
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
            <Text style={styles.numberMarker}>{item.number}.</Text>
            <Text selectable style={styles.listItemText}>
              {renderInlineSpans(
                item.spans,
                `${key}-n-${itemIdx}`,
                onFileChipPress,
                projectFiles,
              )}
            </Text>
          </View>
        ))}
      </View>
    );
  }
  if (block.type === "table") {
    return renderTableBlock(block, key, onFileChipPress, projectFiles);
  }
  return (
    <Text key={key} selectable style={styles.paragraph}>
      {renderInlineSpans(block.spans, key, onFileChipPress, projectFiles)}
    </Text>
  );
}

export const MarkdownBlocks = memo(function MarkdownBlocks({
  blocks,
  projectFiles,
  onMentionFile,
}: {
  blocks: readonly PlanBlock[];
  projectFiles?: readonly string[];
  onMentionFile?: (filePath: string) => void;
}) {
  if (blocks.length === 0) {
    return null;
  }

  function handleFileChipPress(_key: string, filePath: string) {
    onMentionFile?.(filePath);
  }

  return (
    <View style={styles.container}>
      {blocks.map((block, idx) =>
        renderMarkdownBlock(
          block,
          idx,
          onMentionFile ? handleFileChipPress : undefined,
          projectFiles,
        ),
      )}
    </View>
  );
});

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
    backgroundColor: CHAT_COLORS.inlineCodeBg,
    borderRadius: 5,
    paddingHorizontal: 5,
    paddingVertical: 1,
    transform: [{ translateY: 2 }],
  },
  codeInlineText: {
    color: CHAT_COLORS.inlineCodeText,
    fontFamily: "monospace",
    fontSize: 13,
    lineHeight: 16,
  },
  codeInlinePlain: {
    backgroundColor: CHAT_COLORS.inlineCodeBg,
    color: CHAT_COLORS.inlineCodeText,
    fontFamily: "monospace",
    fontSize: 13,
  },
  fileInlineChip: {
    backgroundColor: CHAT_COLORS.fileChipBg,
    borderRadius: 5,
    paddingHorizontal: 5,
    paddingVertical: 1,
    transform: [{ translateY: 2 }],
  },
  fileInlineChipText: {
    color: CHAT_COLORS.fileChipText,
    fontFamily: "monospace",
    fontSize: 13,
    lineHeight: 16,
  },
  fileInlinePlain: {
    backgroundColor: CHAT_COLORS.fileChipBg,
    color: CHAT_COLORS.fileChipText,
    fontFamily: "monospace",
    fontSize: 13,
  },
  linkText: {
    color: CHAT_COLORS.link,
    textDecorationLine: "underline",
  },
  divider: {
    height: 1,
    backgroundColor: CHAT_COLORS.divider,
    marginVertical: 4,
  },
  codeBlock: {
    backgroundColor: CHAT_COLORS.codeBg,
    borderRadius: 8,
    padding: 10,
    gap: 6,
  },
  codeHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  codeLang: {
    color: CHAT_COLORS.subtle,
    fontFamily: "monospace",
    fontSize: 11,
    textTransform: "uppercase",
  },
  codeBlockText: {
    color: CHAT_COLORS.body,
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
  bulletCircleWrap: {
    width: 16,
    height: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  bulletCircle: {
    width: 6,
    height: 6,
    borderRadius: 3,
    borderWidth: 1.5,
    borderColor: CHAT_COLORS.bullet,
  },
  listMarker: {
    color: CHAT_COLORS.bullet,
    fontSize: 14,
    fontWeight: "700",
    minWidth: 20,
    lineHeight: 22,
  },
  numberMarker: {
    color: CHAT_COLORS.numberMarker,
    fontSize: 14,
    fontWeight: "700",
    minWidth: 20,
    lineHeight: 22,
  },
  listItemText: {
    flexShrink: 1,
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
