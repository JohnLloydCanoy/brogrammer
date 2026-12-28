import type { ComponentProps } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  BUTTON_SIZE_STYLES,
  RADII,
  getButtonVariantStyle,
  type ButtonSize,
  type ButtonVariant,
} from "../../../theme";

export interface ButtonProps {
  label?: string;
  icon?: ComponentProps<typeof Ionicons>["name"];
  iconSize?: number;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  flex?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

/** Shared rectangular action button backed by official Brogrammer UI tokens. */
export function Button({
  label,
  icon,
  iconSize = 18,
  onPress,
  variant = "primary",
  size = "md",
  disabled = false,
  loading = false,
  fullWidth = false,
  flex = false,
  accessibilityLabel,
  style,
}: ButtonProps) {
  const palette = getButtonVariantStyle(variant);
  const sizeStyle = BUTTON_SIZE_STYLES[size];
  const isDisabled = disabled || loading;

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [
        styles.base,
        {
          paddingVertical: sizeStyle.paddingVertical,
          paddingHorizontal: sizeStyle.paddingHorizontal,
          backgroundColor: palette.bg,
        },
        !label && icon ? styles.iconOnly : undefined,
        fullWidth ? styles.fullWidth : undefined,
        flex ? styles.flex : undefined,
        pressed && !isDisabled ? styles.pressed : undefined,
        isDisabled ? styles.disabled : undefined,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={palette.text} />
      ) : icon ? (
        <Ionicons name={icon} size={iconSize} color={palette.text} />
      ) : null}
      {label ? (
        <Text
          style={[
            styles.label,
            { fontSize: sizeStyle.fontSize, color: palette.text },
          ]}
        >
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: RADII.sm,
  },
  iconOnly: {
    width: 42,
    height: 42,
    paddingVertical: 0,
    paddingHorizontal: 0,
  },
  fullWidth: {
    width: "100%",
  },
  flex: {
    flex: 1,
  },
  pressed: {
    opacity: 0.82,
  },
  disabled: {
    opacity: 0.45,
  },
  label: {
    fontWeight: "700",
  },
});
