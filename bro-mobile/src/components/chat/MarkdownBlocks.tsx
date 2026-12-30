import { memo } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
  type HomeThemePalette,
  type UiThemeId,
} from "../../constants/homeThemes";
import { isNativeSelectionEnabledForToken } from "../../types/fileSelection";
import {
  computeMonospaceBlockMinWidth,
  computeTableColumnWidths,
  type CalloutVariant,
  type InlineSpan,
  type PlanBlock,
} from "../../services/session/planMarkdown";
import { CopyButton } from "../ui/buttons/CopyButton";

function resolveCalloutColors(
  variant: CalloutVariant,
  palette: HomeThemePalette,
): { border: string; bg: string; labelColor: string; label: string } {
  switch (variant) {
    case "note":
      return {
        border: palette.info,
        bg: palette.infoMuted,
        labelColor: palette.infoText,
        label: "NOTE",
      };
    case "tip":
      return {
        border: palette.success,
        bg: palette.successMuted,
        labelColor: palette.successText,
        label: "TIP",
      };
    case "important":
      return {
        border: palette.borderAccent,
        bg: palette.elevated,
        labelColor: palette.accentText,
        label: "IMPORTANT",
      };
    case "warning":
      return {
        border: palette.warning,
        bg: palette.warningMuted,
        labelColor: palette.warningText,
        label: "WARNING",
      };
    case "caution":
      return {
        border: palette.dangerBorder,
        bg: palette.dangerMuted,
        labelColor: palette.dangerText,
        label: "CAUTION",
      };
    default:
      return {
        border: palette.borderDefault,
        bg: palette.well,
        labelColor: palette.textMuted,
        label: "",
      };
  }
}

function renderInlineSpans(
  spans: readonly InlineSpan[],
  keyPrefix: string,
  palette: HomeThemePalette,
  onFileChipPress?: (key: string, filePath: string) => void,
  projectFiles?: readonly string[],
) {
  return spans.map((span, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (span.type === "bold") {
      return (
        <Text key={key} style={[styles.boldText, { color: palette.textPrimary }]}>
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
      const chipBg = span.isFilePath ? palette.infoMuted : palette.well;
      const chipFg = span.isFilePath ? palette.infoText : palette.accentText;
      if (canTap) {
        return (
          <Pressable
            key={key}
            style={[
              styles.codeInline,
              { backgroundColor: chipBg, borderColor: palette.borderSubtle },
            ]}
            accessibilityRole="button"
            accessibilityLabel={span.text}
            accessibilityHint="Tap to mention file"
            onPress={() => onFileChipPress?.(key, span.text)}
          >
            <Text style={[styles.codeInlineText, { color: chipFg }]} selectable={allowNativeSelect}>
              {span.text}
            </Text>
          </Pressable>
        );
      }
      return (
        <Text
          key={key}
          style={[styles.codeInlinePlain, { backgroundColor: chipBg, color: chipFg }]}
          selectable={allowNativeSelect}
        >
          {span.text}
        </Text>
      );
    }
    if (span.type === "link") {
      return (
        <Text key={key} style={[styles.linkText, { color: palette.infoText }]}>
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
  palette: HomeThemePalette,
  onFileChipPress?: (key: string, filePath: string) => void,
  projectFiles?: readonly string[],
) {
  const colWidths = computeTableColumnWidths(block.headers, block.rows);
  const lastColIdx = block.headers.length - 1;
  return (
    <ScrollView
      key={key}
      horizontal
      directionalLockEnabled
      overScrollMode="never"
      keyboardShouldPersistTaps="handled"
      showsHorizontalScrollIndicator
      style={styles.tableScroll}
    >
      <View
        style={[
          styles.table,
          {
            borderColor: palette.borderDefault,
            backgroundColor: palette.well,
          },
        ]}
      >
        <View
          style={[
            styles.tableHeaderRow,
            {
              backgroundColor: palette.card,
              borderBottomColor: palette.borderDefault,
            },
          ]}
        >
          {block.headers.map((cell, colIdx) => (
            <Text
              key={`${key}-h-${colIdx}`}
              selectable
              style={[
                styles.tableHeaderCell,
                {
                  width: colWidths[colIdx],
                  color: palette.textPrimary,
                },
                colIdx < lastColIdx
                  ? { borderRightWidth: 1, borderRightColor: palette.borderSubtle }
                  : undefined,
              ]}
            >
              {renderInlineSpans(cell, `${key}-h-${colIdx}`, palette, onFileChipPress, projectFiles)}
            </Text>
          ))}
        </View>
        {block.rows.map((row, rowIdx) => (
          <View
            key={`${key}-r-${rowIdx}`}
            style={[styles.tableRow, { borderBottomColor: palette.borderSubtle }]}
          >
            {row.map((cell, colIdx) => (
              <Text
                key={`${key}-r-${rowIdx}-${colIdx}`}
                selectable
                style={[
                  styles.tableCell,
                  {
                    width: colWidths[colIdx],
                    color: palette.textSecondary,
                  },
                  colIdx < lastColIdx
                    ? { borderRightWidth: 1, borderRightColor: palette.borderSubtle }
                    : undefined,
                ]}
              >
                {renderInlineSpans(
                  cell,
                  `${key}-r-${rowIdx}-${colIdx}`,
                  palette,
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
  palette: HomeThemePalette,
  uiTheme: UiThemeId,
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
      <Text key={key} selectable style={[headingStyle, { color: palette.textPrimary }]}>
        {renderInlineSpans(block.spans, key, palette, onFileChipPress, projectFiles)}
      </Text>
    );
  }
  if (block.type === "divider") {
    return <View key={key} style={[styles.divider, { backgroundColor: palette.borderSubtle }]} />;
  }
  if (block.type === "code_block") {
    if (!block.code.trim()) {
      return null;
    }
    const minWidth = computeMonospaceBlockMinWidth(block.code);
    return (
      <View
        key={key}
        style={[
          styles.codeBlock,
          {
            backgroundColor: palette.well,
            borderColor: palette.borderSubtle,
          },
        ]}
      >
        <View style={styles.codeHeader}>
          <Text style={[styles.codeLang, { color: palette.textMuted }]}>
            {block.language ?? ""}
          </Text>
          <CopyButton
            text={block.code}
            showLabel={false}
            iconSize={14}
            uiTheme={uiTheme}
            accessibilityLabel="Copy code snippet"
          />
        </View>
        <ScrollView
          horizontal
          directionalLockEnabled
          overScrollMode="never"
          keyboardShouldPersistTaps="handled"
          showsHorizontalScrollIndicator
        >
          <View style={minWidth > 0 ? { minWidth } : undefined}>
            <Text selectable style={[styles.codeBlockText, { color: palette.textPrimary }]}>
              {block.code}
            </Text>
          </View>
        </ScrollView>
      </View>
    );
  }
  if (block.type === "callout") {
    const accent = resolveCalloutColors(block.variant, palette);
    return (
      <View
        key={key}
        style={[
          styles.calloutBox,
          { borderColor: accent.border, backgroundColor: accent.bg },
        ]}
      >
        {accent.label ? (
          <Text style={[styles.calloutLabel, { color: accent.labelColor }]}>
            {accent.label}
          </Text>
        ) : null}
        <Text selectable style={[styles.calloutText, { color: palette.textPrimary }]}>
          {renderInlineSpans(block.spans, key, palette, onFileChipPress, projectFiles)}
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
                <View style={[styles.bulletSquare, { borderColor: palette.borderStrong }]} />
              </View>
            ) : (
              <Text style={[styles.listMarker, { color: palette.accentText }]}>
                {item.checked ? "[x]" : "[ ]"}
              </Text>
            )}
            <Text selectable style={[styles.listItemText, { color: palette.textSecondary }]}>
              {renderInlineSpans(
                item.spans,
                `${key}-b-${itemIdx}`,
                palette,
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
            <Text style={[styles.numberMarker, { color: palette.accentText }]}>
              {item.number}.
            </Text>
            <Text selectable style={[styles.listItemText, { color: palette.textSecondary }]}>
              {renderInlineSpans(
                item.spans,
                `${key}-n-${itemIdx}`,
                palette,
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
    return renderTableBlock(block, key, palette, onFileChipPress, projectFiles);
  }
  return (
    <Text key={key} selectable style={[styles.paragraph, { color: palette.textSecondary }]}>
      {renderInlineSpans(block.spans, key, palette, onFileChipPress, projectFiles)}
    </Text>
  );
}

export const MarkdownBlocks = memo(function MarkdownBlocks({
  blocks,
  projectFiles,
  uiTheme = DEFAULT_UI_THEME,
  onMentionFile,
}: {
  blocks: readonly PlanBlock[];
  projectFiles?: readonly string[];
  uiTheme?: UiThemeId;
  onMentionFile?: (filePath: string) => void;
}) {
  if (blocks.length === 0) {
    return null;
  }
  const palette = resolveHomeTheme(uiTheme);

  function handleFileChipPress(_key: string, filePath: string) {
    onMentionFile?.(filePath);
  }

  return (
    <View style={styles.container}>
      {blocks.map((block, idx) =>
        renderMarkdownBlock(
          block,
          idx,
          palette,
          uiTheme,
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
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 18,
    lineHeight: 24,
    marginTop: 4,
  },
  h2: {
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 15,
    lineHeight: 21,
    marginTop: 6,
  },
  h3: {
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 4,
  },
  h4: {
    fontFamily: HOME_FONTS.sansSemiBold,
    fontSize: 13.5,
    lineHeight: 19,
    marginTop: 2,
  },
  paragraph: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13.5,
    lineHeight: 20,
  },
  boldText: {
    fontFamily: HOME_FONTS.sansBold,
  },
  italicText: {
    fontStyle: "italic",
  },
  codeInline: {
    borderWidth: 1,
    borderRadius: 3,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  codeInlineText: {
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 12,
    lineHeight: 16,
  },
  codeInlinePlain: {
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 12,
  },
  linkText: {
    textDecorationLine: "underline",
  },
  divider: {
    height: 1,
    marginVertical: 4,
  },
  codeBlock: {
    borderWidth: 1,
    borderRadius: 4,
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
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  codeBlockText: {
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 11.5,
    lineHeight: 17,
    fontVariant: ["tabular-nums"],
  },
  calloutBox: {
    borderWidth: 1,
    borderRadius: 4,
    padding: 10,
    gap: 4,
  },
  calloutLabel: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.6,
  },
  calloutText: {
    fontFamily: HOME_FONTS.sansRegular,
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
  bulletCircleWrap: {
    width: 16,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  bulletSquare: {
    width: 6,
    height: 6,
    borderWidth: 1.5,
  },
  listMarker: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 12,
    minWidth: 22,
    lineHeight: 20,
  },
  numberMarker: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 12,
    minWidth: 20,
    lineHeight: 20,
  },
  listItemText: {
    flexShrink: 1,
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13.5,
    lineHeight: 20,
  },
  tableScroll: {
    marginVertical: 2,
  },
  table: {
    borderWidth: 1,
    borderRadius: 4,
    overflow: "hidden",
  },
  tableHeaderRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
  },
  tableRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
  },
  tableHeaderCell: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.4,
  },
  tableCell: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 12,
    lineHeight: 17,
  },
});
