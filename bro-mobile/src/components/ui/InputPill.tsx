import type { ComponentRef, ReactNode, RefObject } from "react";
import {
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { COLORS } from "../../theme";

export interface InputPillProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  inputRef?: RefObject<ComponentRef<typeof TextInput> | null>;
  containerRef?: RefObject<ComponentRef<typeof View> | null>;
  maxLength?: number;
  autoCapitalize?: TextInputProps["autoCapitalize"];
  autoCorrect?: boolean;
  multiline?: boolean;
  returnKeyType?: TextInputProps["returnKeyType"];
  submitBehavior?: TextInputProps["submitBehavior"];
  onSubmitEditing?: TextInputProps["onSubmitEditing"];
  onKeyPress?: TextInputProps["onKeyPress"];
  showClear?: boolean;
  onClear?: () => void;
  onSend?: () => void;
  sendDisabled?: boolean;
  sendAccessibilityLabel?: string;
  leftSlot?: ReactNode;
  rightSlot?: ReactNode;
  style?: StyleProp<ViewStyle>;
}

export function InputPill({
  value,
  onChangeText,
  placeholder,
  inputRef,
  containerRef,
  maxLength,
  autoCapitalize = "none",
  autoCorrect = true,
  multiline = true,
  returnKeyType,
  submitBehavior,
  onSubmitEditing,
  onKeyPress,
  showClear = false,
  onClear,
  onSend,
  sendDisabled = false,
  sendAccessibilityLabel = "Send",
  leftSlot,
  rightSlot,
  style,
}: InputPillProps) {
  const canSend = !sendDisabled && value.trim().length > 0;

  return (
    <View ref={containerRef} collapsable={false} style={[styles.pillBar, style]}>
      {leftSlot}

      <TextInput
        ref={inputRef}
        style={styles.input}
        multiline={multiline}
        returnKeyType={returnKeyType}
        submitBehavior={submitBehavior}
        onSubmitEditing={onSubmitEditing}
        maxLength={maxLength}
        placeholder={placeholder}
        placeholderTextColor={COLORS.textMuted}
        autoCapitalize={autoCapitalize}
        autoCorrect={autoCorrect}
        value={value}
        onChangeText={onChangeText}
        onKeyPress={onKeyPress}
      />

      <View style={styles.rightControls}>
        {showClear && onClear ? (
          <Pressable
            style={styles.clearBtn}
            accessibilityRole="button"
            accessibilityLabel="Clear draft"
            onPress={onClear}
          >
            <Ionicons name="close" size={18} color={COLORS.textMuted} />
          </Pressable>
        ) : null}

        {rightSlot !== undefined ? (
          rightSlot
        ) : onSend ? (
          <Pressable
            style={[styles.sendCircleBtn, !canSend ? styles.disabled : undefined]}
            accessibilityRole="button"
            accessibilityLabel={sendAccessibilityLabel}
            disabled={!canSend}
            onPress={onSend}
          >
            <Ionicons name="arrow-up" size={18} color={COLORS.textOnAccent} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pillBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.surface,
    borderRadius: 28,
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 6,
  },
  input: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 15,
    minHeight: 38,
    maxHeight: 110,
    paddingHorizontal: 4,
    paddingVertical: 6,
    textAlignVertical: "center",
  },
  rightControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  clearBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  sendCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  disabled: {
    opacity: 0.45,
  },
});
