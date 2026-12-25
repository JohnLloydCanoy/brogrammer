import type { ComponentProps } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { COLORS, RADII } from "../../theme";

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
}

function renderHighlightedLabel(
  label: string,
  highlightQuery: string,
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
      <Text style={styles.labelMatch}>{label.slice(matchIdx, matchIdx + matchLen)}</Text>
      {label.slice(matchIdx + matchLen)}
    </>
  );
}

/** Reusable autocomplete tray rendered above the composer pill for `/`, `@`, or similar triggers. */
export function SuggestionTray({
  items,
  highlightQuery = "",
  highlightPrefix,
  emptyText = null,
  errorText = null,
  footerAction,
  maxHeight = 210,
}: SuggestionTrayProps) {
  return (
    <View style={styles.tray}>
      {items.length === 0 && emptyText ? (
        <Text style={styles.emptyText}>{emptyText}</Text>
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
          renderItem={({ item }) => (
            <Pressable
              style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : undefined]}
              accessibilityRole="button"
              accessibilityLabel={item.accessibilityLabel ?? `Insert ${item.label}`}
              onPress={item.onPress}
            >
              <Text style={styles.label} numberOfLines={1}>
                {renderHighlightedLabel(item.label, highlightQuery, highlightPrefix)}
              </Text>
              {item.description ? (
                <Text style={styles.description} numberOfLines={1}>
                  {item.description}
                </Text>
              ) : null}
              {item.meta ? <Text style={styles.meta}>{item.meta}</Text> : null}
            </Pressable>
          )}
        />
      )}

      {errorText ? (
        <Text style={styles.errorHint} numberOfLines={2}>
          {errorText}
        </Text>
      ) : null}

      {footerAction ? (
        <Pressable
          style={styles.footerRow}
          accessibilityRole="button"
          accessibilityLabel={footerAction.accessibilityLabel ?? footerAction.label}
          onPress={footerAction.onPress}
        >
          {footerAction.icon ? (
            <Ionicons name={footerAction.icon} size={15} color={COLORS.accent} />
          ) : null}
          <Text style={styles.footerText}>{footerAction.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tray: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.md,
    paddingVertical: 4,
    paddingHorizontal: 6,
    gap: 2,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 7,
    gap: 8,
    borderRadius: RADII.sm,
  },
  rowPressed: {
    backgroundColor: COLORS.surfaceAlt,
  },
  label: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: "700",
    flexShrink: 1,
  },
  labelMatch: {
    color: COLORS.accent,
  },
  description: {
    flex: 1,
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  meta: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  errorHint: {
    color: COLORS.dangerSoft,
    fontSize: 11,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  emptyText: {
    color: COLORS.textMuted,
    fontSize: 12,
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  footerRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderTopColor: COLORS.surfaceAlt,
    borderTopWidth: 1,
    gap: 6,
  },
  footerText: {
    color: COLORS.accent,
    fontSize: 12,
    fontWeight: "600",
  },
});
