import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import {
  RADII,
  getButtonVariantStyle,
  type ButtonSize,
  type ButtonVariant,
} from "./tokens";

export interface ButtonProps {
  label: string;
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
        size === "sm" ? styles.sizeSm : styles.sizeMd,
        { backgroundColor: palette.bg, borderColor: palette.border },
        fullWidth ? styles.fullWidth : undefined,
        flex ? styles.flex : undefined,
        pressed && !isDisabled ? styles.pressed : undefined,
        isDisabled ? styles.disabled : undefined,
        style,
      ]}
    >
      {loading ? <ActivityIndicator size="small" color={palette.text} /> : null}
      <Text
        style={[
          styles.label,
          size === "sm" ? styles.labelSm : styles.labelMd,
          { color: palette.text },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: RADII.sm,
  },
  sizeSm: {
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  sizeMd: {
    paddingVertical: 11,
    paddingHorizontal: 14,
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
  labelSm: {
    fontSize: 13,
  },
  labelMd: {
    fontSize: 14,
  },
});
