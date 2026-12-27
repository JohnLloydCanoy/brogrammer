import type { ComponentProps } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
  type UiThemeId,
} from "../../constants/homeThemes";

export interface SuggestionTrayItem {
  key: string;
  label: string;
  description?: string;
  meta?: string;
  accessibilityLabel?: string;
  onPress: () => void;
}

export interface SuggestionTrayFooterAction {
  label: string;
  icon?: ComponentProps<typeof Ionicons>["name"];
  accessibilityLabel?: string;
  onPress: () => void;
}

export interface SuggestionTrayProps {
  items: readonly SuggestionTrayItem[];
  highlightQuery?: string;
  highlightPrefix?: string;
  emptyText?: string | null;
  errorText?: string | null;
  footerAction?: SuggestionTrayFooterAction;
  maxHeight?: number;
  uiTheme?: UiThemeId;
}

function renderHighlightedLabel(
  label: string,
  highlightQuery: string,
  highlightColor: string,
  highlightPrefix?: string,
) {
  const lowerLabel = label.toLowerCase();
  const rawLower = highlightQuery.toLowerCase();
  const prefixed = highlightPrefix
    ? highlightQuery.startsWith(highlightPrefix)
      ? highlightQuery
      : `${highlightPrefix}${highlightQuery}`
    : highlightQuery;
  const prefixedLower = prefixed.toLowerCase();

  const prefixIdx = prefixedLower ? lowerLabel.indexOf(prefixedLower) : -1;
  const matchIdx =
    prefixIdx >= 0 ? prefixIdx : rawLower ? lowerLabel.indexOf(rawLower) : -1;
  const matchLen = prefixIdx >= 0 ? prefixed.length : highlightQuery.length;

  if (matchIdx < 0 || matchLen <= 0) {
    return label;
  }
  return (
    <>
      {label.slice(0, matchIdx)}
      <Text style={{ color: highlightColor }}>
        {label.slice(matchIdx, matchIdx + matchLen)}
      </Text>
      {label.slice(matchIdx + matchLen)}
    </>
  );
}

/** Reusable autocomplete tray rendered above the composer for `/`, `@`, or similar triggers. */
export function SuggestionTray({
  items,
  highlightQuery = "",
  highlightPrefix,
  emptyText = null,
  errorText = null,
  footerAction,
  maxHeight = 210,
  uiTheme = DEFAULT_UI_THEME,
}: SuggestionTrayProps) {
  const palette = resolveHomeTheme(uiTheme);

  return (
    <View
      style={[
        styles.tray,
        {
          backgroundColor: palette.elevated,
          borderColor: palette.borderDefault,
        },
      ]}
    >
      {items.length === 0 && emptyText ? (
        <Text style={[styles.emptyText, { color: palette.textMuted }]}>
          {emptyText}
        </Text>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.key}
          style={{ maxHeight }}
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator
          initialNumToRender={12}
          maxToRenderPerBatch={16}
          windowSize={5}
          renderItem={({ item, index }) => (
            <Pressable
              style={({ pressed }) => [
                styles.row,
                index > 0
                  ? { borderTopWidth: 1, borderTopColor: palette.borderSubtle }
                  : undefined,
                pressed ? { backgroundColor: palette.card } : undefined,
              ]}
              accessibilityRole="button"
              accessibilityLabel={item.accessibilityLabel ?? `Insert ${item.label}`}
              onPress={item.onPress}
            >
              <Text
                style={[styles.label, { color: palette.accentText }]}
                numberOfLines={1}
              >
                {renderHighlightedLabel(
                  item.label,
                  highlightQuery,
                  palette.textPrimary,
                  highlightPrefix,
                )}
              </Text>
              {item.description ? (
                <Text
                  style={[styles.description, { color: palette.textSecondary }]}
                  numberOfLines={1}
                >
                  {item.description}
                </Text>
              ) : null}
              {item.meta ? (
                <Text style={[styles.meta, { color: palette.textMuted }]}>
                  {item.meta}
                </Text>
              ) : null}
            </Pressable>
          )}
        />
      )}

      {errorText ? (
        <Text
          style={[styles.errorHint, { color: palette.dangerText }]}
          numberOfLines={2}
        >
          {errorText}
        </Text>
      ) : null}

      {footerAction ? (
        <Pressable
          style={({ pressed }) => [
            styles.footerRow,
            {
              backgroundColor: pressed ? palette.card : palette.well,
              borderTopColor: palette.borderSubtle,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel={footerAction.accessibilityLabel ?? footerAction.label}
          onPress={footerAction.onPress}
        >
          {footerAction.icon ? (
            <Ionicons name={footerAction.icon} size={14} color={palette.textSecondary} />
          ) : null}
          <Text style={[styles.footerText, { color: palette.textSecondary }]}>
            {footerAction.label.toUpperCase()}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tray: {
    borderWidth: 1,
    borderRadius: 4,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  label: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 12,
    flexShrink: 0,
  },
  description: {
    flex: 1,
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 11.5,
    textAlign: "right",
  },
  meta: {
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 11,
    fontVariant: ["tabular-nums"],
  },
  errorHint: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 11,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  emptyText: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  footerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderTopWidth: 1,
    gap: 6,
  },
  footerText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.5,
  },
});
