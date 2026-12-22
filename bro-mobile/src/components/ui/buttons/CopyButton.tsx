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
import { COLORS } from "../../../theme";

export interface CopyButtonProps {
  text: string;
  label?: string;
  showLabel?: boolean;
  iconSize?: number;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

const COPIED_RESET_MS = 1500;

export function CopyButton({
  text,
  label = "Copy",
  showLabel = true,
  iconSize = 13,
  accessibilityLabel = "Copy",
  style,
}: CopyButtonProps) {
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

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={copied ? "Copied" : accessibilityLabel}
      hitSlop={6}
      disabled={!text}
      onPress={handlePress}
      style={({ pressed }) => [
        styles.button,
        pressed && text ? styles.pressed : undefined,
        style,
      ]}
    >
      <Ionicons
        name={copied ? "checkmark-outline" : "copy-outline"}
        size={iconSize}
        color={copied ? COLORS.success : COLORS.textMuted}
      />
      {showLabel ? (
        <Text style={[styles.label, copied ? styles.copiedLabel : undefined]}>
          {copied ? "Copied" : label}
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
  label: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: "600",
  },
  copiedLabel: {
    color: COLORS.success,
  },
  pressed: {
    opacity: 0.72,
  },
});
