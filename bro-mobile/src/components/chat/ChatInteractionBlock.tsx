import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
  type UiThemeId,
} from "../../constants/homeThemes";
import { computeMonospaceBlockMinWidth } from "../../services/session/planMarkdown";
import type { ChatInteraction } from "../../types/protocol";
import { SettingsMonoButton } from "../settings/SettingsPixelControls";

const TAP_LOCK_MS = 400;

function formatInteractionTitle(raw: string): string {
  return raw.replace(/`([^`]+)`/g, "$1");
}

export interface ChatInteractionBlockProps {
  interaction: ChatInteraction;
  uiTheme?: UiThemeId;
  disabled?: boolean;
  onSendSequences: (sequences: string[]) => void;
  onSubmitWriteIn: (text: string, masked: boolean) => void;
  onOpenInTerminal: () => void;
}

/** Renders host-normalized interactive Chat blocks with a 400ms anti-double-tap dim lock. */
export function ChatInteractionBlock({
  interaction,
  uiTheme = DEFAULT_UI_THEME,
  disabled = false,
  onSendSequences,
  onSubmitWriteIn,
  onOpenInTerminal,
}: ChatInteractionBlockProps) {
  const palette = resolveHomeTheme(uiTheme);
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
  const cardSurface = {
    backgroundColor: palette.card,
    borderColor: palette.borderDefault,
  };

  if (interaction.kind === "raw_fallback") {
    return (
      <View style={[styles.card, cardSurface]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: palette.textPrimary }]}>
            Interactive screen
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open in Terminal"
            onPress={onOpenInTerminal}
            style={({ pressed }) => [
              styles.terminalBtn,
              {
                backgroundColor: pressed ? palette.elevated : palette.well,
                borderColor: palette.borderAccent,
              },
            ]}
          >
            <Ionicons name="terminal-outline" size={13} color={palette.accentText} />
            <Text style={[styles.terminalBtnText, { color: palette.accentText }]}>
              OPEN IN TERMINAL
            </Text>
          </Pressable>
        </View>
        {interaction.text ? (
          <View
            style={[
              styles.fallbackWell,
              {
                backgroundColor: palette.well,
                borderColor: palette.borderSubtle,
              },
            ]}
          >
            <ScrollView
              horizontal
              directionalLockEnabled
              overScrollMode="never"
              keyboardShouldPersistTaps="handled"
              showsHorizontalScrollIndicator
            >
              <View
                style={
                  computeMonospaceBlockMinWidth(interaction.text) > 0
                    ? { minWidth: computeMonospaceBlockMinWidth(interaction.text) }
                    : undefined
                }
              >
                <Text selectable style={[styles.fallbackText, { color: palette.textSecondary }]}>
                  {interaction.text}
                </Text>
              </View>
            </ScrollView>
          </View>
        ) : null}
      </View>
    );
  }

  if (interaction.kind === "write_in") {
    const canSubmit = !busy && writeDraft.length > 0;
    return (
      <View style={[styles.card, cardSurface, tapLocked ? styles.locked : undefined]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: palette.textPrimary }]}>
            {formatInteractionTitle(interaction.title)}
          </Text>
          {interaction.dismiss_sequence ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel input"
              disabled={busy}
              onPress={() => runWithLock(() => onSendSequences([interaction.dismiss_sequence!]))}
              hitSlop={8}
            >
              <Ionicons name="close" size={18} color={palette.textMuted} />
            </Pressable>
          ) : null}
        </View>
        {interaction.prompt_text ? (
          <Text style={[styles.promptText, { color: palette.textSecondary }]}>
            {interaction.prompt_text}
          </Text>
        ) : null}
        <View style={styles.writeRow}>
          <TextInput
            value={writeDraft}
            onChangeText={setWriteDraft}
            placeholder={interaction.placeholder ?? "Type your response..."}
            placeholderTextColor={palette.textMuted}
            secureTextEntry={interaction.masked}
            autoCapitalize="none"
            autoCorrect={!interaction.masked}
            editable={!busy}
            style={[
              styles.writeInput,
              {
                backgroundColor: palette.well,
                color: palette.textPrimary,
                borderColor: palette.borderDefault,
              },
            ]}
            onSubmitEditing={() => {
              if (canSubmit) {
                const value = writeDraft;
                setWriteDraft("");
                runWithLock(() => onSubmitWriteIn(value, interaction.masked));
              }
            }}
          />
          <SettingsMonoButton
            label="Submit"
            variant="primary"
            size="sm"
            disabled={!canSubmit}
            onPress={() => {
              const value = writeDraft;
              setWriteDraft("");
              runWithLock(() => onSubmitWriteIn(value, interaction.masked));
            }}
            palette={palette}
          />
        </View>
      </View>
    );
  }

  if (interaction.kind === "choice") {
    return (
      <View style={[styles.card, cardSurface, tapLocked ? styles.locked : undefined]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: palette.textPrimary }]}>
            {formatInteractionTitle(interaction.title)}
          </Text>
          {interaction.dismiss_sequence ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close choices"
              disabled={busy}
              onPress={() => runWithLock(() => onSendSequences([interaction.dismiss_sequence!]))}
              hitSlop={8}
            >
              <Ionicons name="close" size={18} color={palette.textMuted} />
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
                {
                  backgroundColor: opt.selected ? palette.elevated : palette.well,
                  borderColor: opt.selected ? palette.borderAccent : palette.borderSubtle,
                },
                pressed && !busy ? styles.pressed : undefined,
              ]}
            >
              <Text
                style={[
                  styles.optionLabel,
                  { color: opt.selected ? palette.accentText : palette.textPrimary },
                ]}
                numberOfLines={3}
              >
                {opt.label}
              </Text>
              {opt.current ? (
                <View
                  style={[
                    styles.currentBadge,
                    {
                      backgroundColor: palette.well,
                      borderColor: palette.borderDefault,
                    },
                  ]}
                >
                  <Text style={[styles.currentBadgeText, { color: palette.textSecondary }]}>
                    CURRENT
                  </Text>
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
      <View style={[styles.card, cardSurface, tapLocked ? styles.locked : undefined]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: palette.textPrimary }]}>
            {formatInteractionTitle(interaction.title)}
          </Text>
          {interaction.dismiss_sequence ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel selection"
              disabled={busy}
              onPress={() => runWithLock(() => onSendSequences([interaction.dismiss_sequence!]))}
              hitSlop={8}
            >
              <Ionicons name="close" size={18} color={palette.textMuted} />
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
                {
                  backgroundColor: opt.highlighted ? palette.elevated : palette.well,
                  borderColor: opt.highlighted ? palette.borderAccent : palette.borderSubtle,
                },
                pressed && !busy ? styles.pressed : undefined,
              ]}
            >
              <View style={styles.optionLabelGroup}>
                <Ionicons
                  name={opt.checked ? "checkbox" : "square-outline"}
                  size={17}
                  color={opt.checked ? palette.accent : palette.textMuted}
                />
                <Text
                  style={[
                    styles.optionLabel,
                    { color: opt.highlighted ? palette.accentText : palette.textPrimary },
                  ]}
                  numberOfLines={3}
                >
                  {opt.label}
                </Text>
              </View>
            </Pressable>
          ))}
        </View>
        <View style={styles.footerActions}>
          {interaction.dismiss_sequence ? (
            <SettingsMonoButton
              label="Cancel"
              variant="secondary"
              size="sm"
              disabled={busy}
              onPress={() => runWithLock(() => onSendSequences([interaction.dismiss_sequence!]))}
              palette={palette}
            />
          ) : null}
          <SettingsMonoButton
            label="Confirm"
            variant="primary"
            size="sm"
            disabled={busy}
            onPress={() => runWithLock(() => onSendSequences([interaction.confirm_sequence]))}
            palette={palette}
          />
        </View>
      </View>
    );
  }

  // recurring_choice
  return (
    <View style={[styles.card, cardSurface, tapLocked ? styles.locked : undefined]}>
      <View style={styles.header}>
        <View style={styles.titleGroup}>
          <Text style={[styles.title, { color: palette.textPrimary }]}>
            {formatInteractionTitle(interaction.title)}
          </Text>
          {interaction.step_label ? (
            <Text style={[styles.stepLabel, { color: palette.textMuted }]}>
              {interaction.step_label}
            </Text>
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
            <Ionicons name="close" size={18} color={palette.textMuted} />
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
              {
                backgroundColor: opt.highlighted ? palette.elevated : palette.well,
                borderColor: opt.highlighted ? palette.borderAccent : palette.borderSubtle,
              },
              pressed && !busy ? styles.pressed : undefined,
            ]}
          >
            <View style={styles.optionLabelGroup}>
              <Ionicons
                name={opt.highlighted ? "chevron-forward" : "ellipse-outline"}
                size={opt.highlighted ? 14 : 8}
                color={opt.highlighted ? palette.accent : palette.textMuted}
              />
              <Text
                style={[
                  styles.optionLabel,
                  { color: opt.highlighted ? palette.accentText : palette.textPrimary },
                ]}
                numberOfLines={3}
              >
                {opt.label}
              </Text>
            </View>
            {opt.current ? (
              <View
                style={[
                  styles.currentBadge,
                  {
                    backgroundColor: palette.well,
                    borderColor: palette.borderDefault,
                  },
                ]}
              >
                <Text style={[styles.currentBadgeText, { color: palette.textSecondary }]}>
                  CURRENT
                </Text>
              </View>
            ) : null}
          </Pressable>
        ))}
      </View>

      {interaction.controls.length > 0 ? (
        <View style={[styles.controlsSection, { borderTopColor: palette.borderSubtle }]}>
          {interaction.controls.map((field) => (
            <View key={field.id} style={styles.controlRow}>
              <Text
                style={[styles.controlLabel, { color: palette.textMuted }]}
                numberOfLines={1}
              >
                {field.label}
              </Text>
              <View
                style={[
                  styles.stepper,
                  {
                    backgroundColor: palette.well,
                    borderColor: palette.borderDefault,
                  },
                ]}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Previous ${field.label}`}
                  disabled={busy}
                  onPress={() => runWithLock(() => onSendSequences(field.prev_sequences))}
                  hitSlop={6}
                  style={[
                    styles.stepperBtn,
                    {
                      backgroundColor: palette.card,
                      borderColor: palette.borderSubtle,
                    },
                  ]}
                >
                  <Ionicons name="chevron-back" size={14} color={palette.textPrimary} />
                </Pressable>
                <Text
                  style={[
                    styles.controlValue,
                    { color: field.focused ? palette.accentText : palette.textPrimary },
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
                  style={[
                    styles.stepperBtn,
                    {
                      backgroundColor: palette.card,
                      borderColor: palette.borderSubtle,
                    },
                  ]}
                >
                  <Ionicons name="chevron-forward" size={14} color={palette.textPrimary} />
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.footerActions}>
        {interaction.dismiss_sequence ? (
          <SettingsMonoButton
            label="Cancel"
            variant="secondary"
            size="sm"
            disabled={busy}
            onPress={() => runWithLock(() => onSendSequences([interaction.dismiss_sequence!]))}
            palette={palette}
          />
        ) : null}
        <SettingsMonoButton
          label="Apply"
          variant="primary"
          size="sm"
          disabled={busy}
          onPress={() => runWithLock(() => onSendSequences([interaction.confirm_sequence]))}
          palette={palette}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    alignSelf: "stretch",
    borderRadius: 4,
    borderWidth: 1,
    padding: 14,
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
    flexShrink: 1,
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 14,
    lineHeight: 19,
  },
  stepLabel: {
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 11,
  },
  promptText: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13,
    lineHeight: 18,
  },
  fallbackWell: {
    borderWidth: 1,
    borderRadius: 4,
    padding: 10,
  },
  fallbackText: {
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 12,
    lineHeight: 17,
  },
  terminalBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 4,
    borderWidth: 1,
    flexShrink: 0,
  },
  terminalBtnText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.4,
  },
  writeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  writeInput: {
    flex: 1,
    borderRadius: 4,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 9,
    fontFamily: HOME_FONTS.sansRegular,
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
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 4,
    borderWidth: 1,
  },
  optionLabelGroup: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  optionLabel: {
    flexShrink: 1,
    fontFamily: HOME_FONTS.sansSemiBold,
    fontSize: 13,
  },
  currentBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 3,
    borderWidth: 1,
    flexShrink: 0,
  },
  currentBadgeText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.3,
  },
  controlsSection: {
    gap: 8,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  controlRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  controlLabel: {
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 11,
    minWidth: 84,
  },
  stepper: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 4,
    borderWidth: 1,
    paddingHorizontal: 4,
    paddingVertical: 4,
    gap: 6,
  },
  stepperBtn: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 3,
    borderWidth: 1,
  },
  controlValue: {
    flex: 1,
    textAlign: "center",
    fontFamily: HOME_FONTS.monoSemiBold,
    fontSize: 12,
    fontVariant: ["tabular-nums"],
  },
  footerActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 8,
    paddingTop: 4,
  },
  pressed: {
    opacity: 0.72,
  },
});
