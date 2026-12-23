import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { ParsedTuiDialog } from "../../services/session/tuiDialogParser";
import { COLORS, RADII, TYPOGRAPHY } from "../../theme";

export interface TuiDialogCardProps {
  dialog: ParsedTuiDialog;
  disabled?: boolean;
  onSendSequences: (sequences: string[]) => void;
  onDismiss: () => void;
}

/** Inline interactive card rendered in Chat mode for active structured CLI dialogs. */
export function TuiDialogCard({
  dialog,
  disabled = false,
  onSendSequences,
  onDismiss,
}: TuiDialogCardProps) {
  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>{dialog.title}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close dialog"
          disabled={disabled}
          onPress={onDismiss}
          hitSlop={8}
          style={({ pressed }) => [
            styles.closeBtn,
            disabled ? styles.disabled : undefined,
            pressed && !disabled ? styles.pressed : undefined,
          ]}
        >
          <Ionicons name="close" size={18} color={COLORS.textMuted} />
        </Pressable>
      </View>

      <View style={styles.optionList}>
        {dialog.options.map((option, idx) => (
          <Pressable
            key={`${option.label}-${idx}`}
            accessibilityRole="button"
            accessibilityLabel={option.isCurrent ? `${option.label}, current` : option.label}
            accessibilityState={{ selected: option.isHighlighted, disabled }}
            disabled={disabled}
            onPress={() => onSendSequences(option.sequences)}
            style={({ pressed }) => [
              styles.optionRow,
              option.isHighlighted ? styles.optionRowHighlighted : undefined,
              disabled ? styles.disabled : undefined,
              pressed && !disabled ? styles.pressed : undefined,
            ]}
          >
            <View style={styles.optionLabelGroup}>
              <Ionicons
                name={option.isHighlighted ? "chevron-forward" : "ellipse-outline"}
                size={option.isHighlighted ? 14 : 8}
                color={option.isHighlighted ? COLORS.accent : COLORS.textSubtle}
              />
              <Text
                style={[
                  styles.optionLabel,
                  option.isHighlighted ? styles.optionLabelHighlighted : undefined,
                ]}
                numberOfLines={1}
              >
                {option.label}
              </Text>
            </View>
            {option.isCurrent ? (
              <View style={styles.currentBadge}>
                <Text style={styles.currentBadgeText}>Current</Text>
              </View>
            ) : null}
          </Pressable>
        ))}
      </View>

      {dialog.controls.length > 0 ? (
        <View style={styles.controlsSection}>
          {dialog.controls.map((field) => (
            <View key={field.id} style={styles.controlRow}>
              <Text style={styles.controlLabel} numberOfLines={1}>
                {field.label}
              </Text>
              <View style={styles.stepper}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Previous ${field.label}`}
                  disabled={disabled}
                  onPress={() => onSendSequences(field.prevSequences)}
                  hitSlop={6}
                  style={({ pressed }) => [
                    styles.stepperBtn,
                    disabled ? styles.disabled : undefined,
                    pressed && !disabled ? styles.pressed : undefined,
                  ]}
                >
                  <Ionicons name="chevron-back" size={14} color={COLORS.textPrimary} />
                </Pressable>
                <Text
                  style={[
                    styles.controlValue,
                    field.focused ? styles.controlValueFocused : undefined,
                  ]}
                  numberOfLines={1}
                >
                  {field.value}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Next ${field.label}`}
                  disabled={disabled}
                  onPress={() => onSendSequences(field.nextSequences)}
                  hitSlop={6}
                  style={({ pressed }) => [
                    styles.stepperBtn,
                    disabled ? styles.disabled : undefined,
                    pressed && !disabled ? styles.pressed : undefined,
                  ]}
                >
                  <Ionicons name="chevron-forward" size={14} color={COLORS.textPrimary} />
                </Pressable>
              </View>
            </View>
          ))}

          <View style={styles.footerActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel dialog"
              disabled={disabled}
              onPress={onDismiss}
              style={({ pressed }) => [
                styles.cancelBtn,
                disabled ? styles.disabled : undefined,
                pressed && !disabled ? styles.pressed : undefined,
              ]}
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Apply selection"
              disabled={disabled}
              onPress={() => onSendSequences([dialog.confirmSequence])}
              style={({ pressed }) => [
                styles.applyBtn,
                disabled ? styles.disabled : undefined,
                pressed && !disabled ? styles.pressed : undefined,
              ]}
            >
              <Text style={styles.applyBtnText}>Apply</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    alignSelf: "stretch",
    backgroundColor: COLORS.surface,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    gap: 10,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  closeBtn: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: RADII.sm,
  },
  optionList: {
    gap: 6,
  },
  optionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.bgCode,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  optionRowHighlighted: {
    borderColor: COLORS.accent,
  },
  optionLabelGroup: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  optionLabel: {
    flexShrink: 1,
    color: COLORS.textBody,
    fontSize: 13,
    fontWeight: "600",
  },
  optionLabelHighlighted: {
    color: COLORS.accent,
    fontWeight: "700",
  },
  currentBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceAlt,
  },
  currentBadgeText: {
    color: COLORS.textPrimary,
    fontSize: 10,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.3,
  },
  controlsSection: {
    gap: 8,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
  },
  controlRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  controlLabel: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: "600",
    minWidth: 84,
  },
  stepper: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: COLORS.bgCode,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingHorizontal: 4,
    paddingVertical: 3,
    gap: 6,
  },
  stepperBtn: {
    width: 26,
    height: 26,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 6,
    backgroundColor: COLORS.surface,
  },
  controlValue: {
    flex: 1,
    textAlign: "center",
    color: COLORS.textBody,
    fontFamily: TYPOGRAPHY.mono,
    fontSize: 12,
    fontWeight: "600",
  },
  controlValueFocused: {
    color: COLORS.accent,
    fontWeight: "700",
  },
  footerActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 8,
    paddingTop: 4,
  },
  cancelBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.bgCode,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  cancelBtnText: {
    color: COLORS.textBody,
    fontSize: 12,
    fontWeight: "600",
  },
  applyBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.accent,
  },
  applyBtnText: {
    color: COLORS.textOnAccent,
    fontSize: 12,
    fontWeight: "700",
  },
  pressed: {
    opacity: 0.72,
  },
  disabled: {
    opacity: 0.45,
  },
});
