import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { ChatInteraction } from "../../types/protocol";
import { COLORS, RADII, TYPOGRAPHY } from "../../theme";

const TAP_LOCK_MS = 400;

function formatInteractionTitle(raw: string): string {
  return raw.replace(/`([^`]+)`/g, "$1");
}

export interface ChatInteractionBlockProps {
  interaction: ChatInteraction;
  disabled?: boolean;
  onSendSequences: (sequences: string[]) => void;
  onSubmitWriteIn: (text: string, masked: boolean) => void;
  onOpenInTerminal: () => void;
}

/** Renders host-normalized interactive Chat blocks with a 400ms anti-double-tap dim lock. */
export function ChatInteractionBlock({
  interaction,
  disabled = false,
  onSendSequences,
  onSubmitWriteIn,
  onOpenInTerminal,
}: ChatInteractionBlockProps) {
  const [tapLocked, setTapLocked] = useState(false);
  const [writeDraft, setWriteDraft] = useState("");
  const lockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setWriteDraft("");
  }, [interaction.kind, interaction.kind === "write_in" ? interaction.prompt_text : ""]);

  useEffect(() => {
    return () => {
      if (lockTimerRef.current !== null) {
        clearTimeout(lockTimerRef.current);
      }
    };
  }, []);

  function runWithLock(action: () => void) {
    if (disabled || tapLocked) {
      return;
    }
    setTapLocked(true);
    action();
    if (lockTimerRef.current !== null) {
      clearTimeout(lockTimerRef.current);
    }
    lockTimerRef.current = setTimeout(() => {
      lockTimerRef.current = null;
      setTapLocked(false);
    }, TAP_LOCK_MS);
  }

  const busy = disabled || tapLocked;

  if (interaction.kind === "raw_fallback") {
    return (
      <View style={styles.card}>
        <View style={styles.header}>
          <Text style={styles.title}>Interactive screen</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open in Terminal"
            onPress={onOpenInTerminal}
            style={({ pressed }) => [styles.terminalBtn, pressed ? styles.pressed : undefined]}
          >
            <Ionicons name="terminal-outline" size={13} color={COLORS.accent} />
            <Text style={styles.terminalBtnText}>Open in Terminal</Text>
          </Pressable>
        </View>
        {interaction.text ? (
          <Text selectable style={styles.fallbackText}>
            {interaction.text}
          </Text>
        ) : null}
      </View>
    );
  }

  if (interaction.kind === "write_in") {
    const canSubmit = !busy && writeDraft.length > 0;
    return (
      <View style={[styles.card, tapLocked ? styles.locked : undefined]}>
        <View style={styles.header}>
          <Text style={styles.title}>{formatInteractionTitle(interaction.title)}</Text>
          {interaction.dismiss_sequence ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel input"
              disabled={busy}
              onPress={() => runWithLock(() => onSendSequences([interaction.dismiss_sequence!]))}
              hitSlop={8}
            >
              <Ionicons name="close" size={18} color={COLORS.textMuted} />
            </Pressable>
          ) : null}
        </View>
        {interaction.prompt_text ? (
          <Text style={styles.promptText}>{interaction.prompt_text}</Text>
        ) : null}
        <View style={styles.writeRow}>
          <TextInput
            value={writeDraft}
            onChangeText={setWriteDraft}
            placeholder={interaction.placeholder ?? "Type your response..."}
            placeholderTextColor={COLORS.textMuted}
            secureTextEntry={interaction.masked}
            autoCapitalize="none"
            autoCorrect={!interaction.masked}
            editable={!busy}
            style={styles.writeInput}
            onSubmitEditing={() => {
              if (canSubmit) {
                const value = writeDraft;
                setWriteDraft("");
                runWithLock(() => onSubmitWriteIn(value, interaction.masked));
              }
            }}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Submit input"
            disabled={!canSubmit}
            onPress={() => {
              const value = writeDraft;
              setWriteDraft("");
              runWithLock(() => onSubmitWriteIn(value, interaction.masked));
            }}
            style={({ pressed }) => [
              styles.applyBtn,
              !canSubmit ? styles.disabled : undefined,
              pressed && canSubmit ? styles.pressed : undefined,
            ]}
          >
            <Text style={styles.applyBtnText}>Submit</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (interaction.kind === "choice") {
    return (
      <View style={[styles.card, tapLocked ? styles.locked : undefined]}>
        <View style={styles.header}>
          <Text style={styles.title}>{formatInteractionTitle(interaction.title)}</Text>
          {interaction.dismiss_sequence ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close choices"
              disabled={busy}
              onPress={() => runWithLock(() => onSendSequences([interaction.dismiss_sequence!]))}
              hitSlop={8}
            >
              <Ionicons name="close" size={18} color={COLORS.textMuted} />
            </Pressable>
          ) : null}
        </View>
        <View style={styles.optionList}>
          {interaction.options.map((opt, idx) => (
            <Pressable
              key={`${opt.label}-${idx}`}
              accessibilityRole="button"
              accessibilityLabel={opt.label}
              disabled={busy}
              onPress={() => {
              if (opt.sequences.length === 0) {
                return;
              }
              runWithLock(() => onSendSequences(opt.sequences));
            }}
              style={({ pressed }) => [
                styles.optionRow,
                opt.selected ? styles.optionRowHighlighted : undefined,
                pressed && !busy ? styles.pressed : undefined,
              ]}
            >
              <Text
                style={[styles.optionLabel, opt.selected ? styles.optionLabelHighlighted : undefined]}
                numberOfLines={3}
              >
                {opt.label}
              </Text>
              {opt.current ? (
                <View style={styles.currentBadge}>
                  <Text style={styles.currentBadgeText}>Current</Text>
                </View>
              ) : null}
            </Pressable>
          ))}
        </View>
      </View>
    );
  }

  if (interaction.kind === "multi_choice") {
    return (
      <View style={[styles.card, tapLocked ? styles.locked : undefined]}>
        <View style={styles.header}>
          <Text style={styles.title}>{formatInteractionTitle(interaction.title)}</Text>
          {interaction.dismiss_sequence ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel selection"
              disabled={busy}
              onPress={() => runWithLock(() => onSendSequences([interaction.dismiss_sequence!]))}
              hitSlop={8}
            >
              <Ionicons name="close" size={18} color={COLORS.textMuted} />
            </Pressable>
          ) : null}
        </View>
        <View style={styles.optionList}>
          {interaction.options.map((opt, idx) => (
            <Pressable
              key={`${opt.label}-${idx}`}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: opt.checked, disabled: busy }}
              accessibilityLabel={opt.label}
              disabled={busy}
              onPress={() => runWithLock(() => onSendSequences(opt.toggle_sequences))}
              style={({ pressed }) => [
                styles.optionRow,
                opt.highlighted ? styles.optionRowHighlighted : undefined,
                pressed && !busy ? styles.pressed : undefined,
              ]}
            >
              <View style={styles.optionLabelGroup}>
                <Ionicons
                  name={opt.checked ? "checkbox" : "square-outline"}
                  size={17}
                  color={opt.checked ? COLORS.accent : COLORS.textMuted}
                />
                <Text style={styles.optionLabel} numberOfLines={3}>
                  {opt.label}
                </Text>
              </View>
            </Pressable>
          ))}
        </View>
        <View style={styles.footerActions}>
          {interaction.dismiss_sequence ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel selection"
              disabled={busy}
              onPress={() => runWithLock(() => onSendSequences([interaction.dismiss_sequence!]))}
              style={styles.cancelBtn}
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Confirm selection"
            disabled={busy}
            onPress={() => runWithLock(() => onSendSequences([interaction.confirm_sequence]))}
            style={styles.applyBtn}
          >
            <Text style={styles.applyBtnText}>Confirm</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  // recurring_choice
  return (
    <View style={[styles.card, tapLocked ? styles.locked : undefined]}>
      <View style={styles.header}>
        <View style={styles.titleGroup}>
          <Text style={styles.title}>{formatInteractionTitle(interaction.title)}</Text>
          {interaction.step_label ? (
            <Text style={styles.stepLabel}>{interaction.step_label}</Text>
          ) : null}
        </View>
        {interaction.dismiss_sequence ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close dialog"
            disabled={busy}
            onPress={() => runWithLock(() => onSendSequences([interaction.dismiss_sequence!]))}
            hitSlop={8}
          >
            <Ionicons name="close" size={18} color={COLORS.textMuted} />
          </Pressable>
        ) : null}
      </View>

      <View style={styles.optionList}>
        {interaction.options.map((opt, idx) => (
          <Pressable
            key={`${opt.label}-${idx}`}
            accessibilityRole="button"
            accessibilityLabel={opt.current ? `${opt.label}, current` : opt.label}
            disabled={busy}
            onPress={() => {
              if (opt.sequences.length === 0) {
                return;
              }
              runWithLock(() => onSendSequences(opt.sequences));
            }}
            style={({ pressed }) => [
              styles.optionRow,
              opt.highlighted ? styles.optionRowHighlighted : undefined,
              pressed && !busy ? styles.pressed : undefined,
            ]}
          >
            <View style={styles.optionLabelGroup}>
              <Ionicons
                name={opt.highlighted ? "chevron-forward" : "ellipse-outline"}
                size={opt.highlighted ? 14 : 8}
                color={opt.highlighted ? COLORS.accent : COLORS.textSubtle}
              />
              <Text
                style={[
                  styles.optionLabel,
                  opt.highlighted ? styles.optionLabelHighlighted : undefined,
                ]}
                numberOfLines={3}
              >
                {opt.label}
              </Text>
            </View>
            {opt.current ? (
              <View style={styles.currentBadge}>
                <Text style={styles.currentBadgeText}>Current</Text>
              </View>
            ) : null}
          </Pressable>
        ))}
      </View>

      {interaction.controls.length > 0 ? (
        <View style={styles.controlsSection}>
          {interaction.controls.map((field) => (
            <View key={field.id} style={styles.controlRow}>
              <Text style={styles.controlLabel} numberOfLines={1}>
                {field.label}
              </Text>
              <View style={styles.stepper}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Previous ${field.label}`}
                  disabled={busy}
                  onPress={() => runWithLock(() => onSendSequences(field.prev_sequences))}
                  hitSlop={6}
                  style={styles.stepperBtn}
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
                  disabled={busy}
                  onPress={() => runWithLock(() => onSendSequences(field.next_sequences))}
                  hitSlop={6}
                  style={styles.stepperBtn}
                >
                  <Ionicons name="chevron-forward" size={14} color={COLORS.textPrimary} />
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.footerActions}>
        {interaction.dismiss_sequence ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cancel dialog"
            disabled={busy}
            onPress={() => runWithLock(() => onSendSequences([interaction.dismiss_sequence!]))}
            style={styles.cancelBtn}
          >
            <Text style={styles.cancelBtnText}>Cancel</Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Apply selection"
          disabled={busy}
          onPress={() => runWithLock(() => onSendSequences([interaction.confirm_sequence]))}
          style={styles.applyBtn}
        >
          <Text style={styles.applyBtnText}>Apply</Text>
        </Pressable>
      </View>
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
  locked: {
    opacity: 0.65,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  titleGroup: {
    flex: 1,
    gap: 2,
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  stepLabel: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: "600",
  },
  promptText: {
    color: COLORS.textBody,
    fontSize: 12,
    lineHeight: 17,
  },
  fallbackText: {
    color: COLORS.textBody,
    fontFamily: TYPOGRAPHY.mono,
    fontSize: 11.5,
    lineHeight: 16,
  },
  terminalBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.bgCode,
    borderWidth: 1,
    borderColor: COLORS.accent,
  },
  terminalBtnText: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: "700",
  },
  writeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  writeInput: {
    flex: 1,
    backgroundColor: COLORS.bgCode,
    color: COLORS.textPrimary,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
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
