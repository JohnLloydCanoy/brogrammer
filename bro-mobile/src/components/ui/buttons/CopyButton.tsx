import { useEffect, useRef, useState } from "react";
import {
  Clipboard,
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
  type UiThemeId,
} from "../../../constants/homeThemes";
import { COLORS } from "../../../theme";

export interface CopyButtonProps {
  text: string;
  label?: string;
  showLabel?: boolean;
  iconSize?: number;
  uiTheme?: UiThemeId;
  outlined?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

const COPIED_RESET_MS = 1500;

export function CopyButton({
  text,
  label = "Copy",
  showLabel = true,
  iconSize = 13,
  uiTheme = DEFAULT_UI_THEME,
  outlined = false,
  accessibilityLabel = "Copy",
  style,
}: CopyButtonProps) {
  const palette = resolveHomeTheme(uiTheme);
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  function handlePress() {
    if (!text) {
      return;
    }
    Clipboard.setString(text);
    setCopied(true);
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      setCopied(false);
      timerRef.current = null;
    }, COPIED_RESET_MS);
  }

  const fgColor = outlined
    ? copied
      ? palette.successText
      : palette.textSecondary
    : copied
      ? COLORS.success
      : COLORS.textMuted;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={copied ? "Copied" : accessibilityLabel}
      hitSlop={6}
      disabled={!text}
      onPress={handlePress}
      style={({ pressed }) => [
        styles.button,
        outlined
          ? [
              styles.outlinedButton,
              {
                borderColor: copied ? palette.success : palette.borderSubtle,
                backgroundColor: pressed && text ? palette.card : "transparent",
              },
            ]
          : pressed && text
            ? styles.pressed
            : undefined,
        style,
      ]}
    >
      <Ionicons
        name={copied ? "checkmark-outline" : "copy-outline"}
        size={iconSize}
        color={fgColor}
      />
      {showLabel ? (
        <Text
          style={[
            outlined ? styles.outlinedLabel : styles.label,
            { color: fgColor },
          ]}
        >
          {outlined ? (copied ? "COPIED" : label.toUpperCase()) : copied ? "Copied" : label}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  outlinedButton: {
    borderWidth: 1,
    borderRadius: 3,
    paddingVertical: 5,
    paddingHorizontal: 9,
    gap: 5,
  },
  label: {
    fontSize: 12,
    fontWeight: "600",
  },
  outlinedLabel: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.5,
  },
  pressed: {
    opacity: 0.72,
  },
});
