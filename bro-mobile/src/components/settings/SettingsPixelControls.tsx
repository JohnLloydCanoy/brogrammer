import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import Svg, { Rect } from "react-native-svg";
import { HOME_FONTS, type HomeThemePalette } from "../../constants/homeThemes";
import { LOOK_FACE_RECTS, LOOK_OUTLINE_RECTS } from "../../services/ui/homeHeroLoop";
import {
  buildSettingsHorizonRects,
  SETTINGS_HORIZON_HEIGHT,
  SETTINGS_HORIZON_ROWS,
} from "../../services/ui/settingsHorizon";

export function SettingsGorillaMark({
  color,
  width = 20,
  height = 22,
}: {
  color: string;
  width?: number;
  height?: number;
}) {
  return (
    <Svg width={width} height={height} viewBox="0 0 16 18" accessible={false}>
      {LOOK_OUTLINE_RECTS.map((rect) => (
        <Rect
          key={`o-${rect.x}-${rect.y}-${rect.width}-${rect.height}`}
          x={rect.x}
          y={rect.y}
          width={rect.width}
          height={rect.height}
          fill={color}
        />
      ))}
      {LOOK_FACE_RECTS.map((rect) => (
        <Rect
          key={`f-${rect.x}-${rect.y}-${rect.width}-${rect.height}`}
          x={rect.x}
          y={rect.y}
          width={rect.width}
          height={rect.height}
          fill={color}
        />
      ))}
    </Svg>
  );
}

export interface PixelSwitchProps {
  value: boolean;
  onValueChange: (next: boolean) => void;
  accessibilityLabel: string;
  disabled?: boolean;
  palette: HomeThemePalette;
}

export function PixelSwitch({
  value,
  onValueChange,
  accessibilityLabel,
  disabled = false,
  palette,
}: PixelSwitchProps) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      hitSlop={8}
      onPress={() => onValueChange(!value)}
      style={[
        styles.switchTrack,
        {
          borderColor: value ? palette.accent : palette.borderStrong,
          backgroundColor: value ? palette.accent : palette.highlight,
          justifyContent: value ? "flex-end" : "flex-start",
          opacity: disabled ? 0.42 : 1,
        },
      ]}
    >
      <View
        style={[
          styles.switchThumb,
          { backgroundColor: value ? palette.switchThumbOn : palette.switchThumbOff },
        ]}
      />
    </Pressable>
  );
}

export interface SettingsMonoButtonProps {
  label: string;
  variant: "primary" | "secondary" | "danger";
  size?: "sm" | "md" | "dock";
  fullWidth?: boolean;
  flex?: number;
  disabled?: boolean;
  loading?: boolean;
  onPress: () => void;
  palette: HomeThemePalette;
}

export function SettingsMonoButton({
  label,
  variant,
  size = "sm",
  fullWidth = false,
  flex,
  disabled = false,
  loading = false,
  onPress,
  palette,
}: SettingsMonoButtonProps) {
  const isDisabled = disabled || loading;
  const minHeight = size === "dock" ? 48 : size === "md" ? 44 : 40;
  const fontSize = size === "dock" ? 12 : 11;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => {
        let backgroundColor = "transparent";
        let borderColor = "transparent";
        let borderWidth = 0;

        if (variant === "primary") {
          backgroundColor =
            pressed && !isDisabled ? palette.accentPressed : palette.accent;
        } else if (variant === "secondary") {
          borderWidth = 1.5;
          borderColor = pressed && !isDisabled ? palette.borderStrong : palette.borderDefault;
          backgroundColor = pressed && !isDisabled ? palette.elevated : "transparent";
        } else {
          borderWidth = 1;
          borderColor = palette.dangerBorder;
          backgroundColor = pressed && !isDisabled ? palette.danger : palette.dangerMuted;
        }

        return [
          styles.buttonBase,
          {
            minHeight,
            borderRadius: 4,
            borderWidth,
            borderColor,
            backgroundColor,
            opacity: isDisabled ? 0.42 : 1,
          },
          fullWidth ? styles.fullWidth : undefined,
          flex !== undefined ? { flex } : undefined,
        ];
      }}
    >
      {({ pressed }) => {
        const textColor =
          variant === "primary"
            ? palette.onAccent
            : variant === "secondary"
              ? palette.textPrimary
              : pressed && !isDisabled
                ? palette.onDanger
                : palette.dangerText;

        return (
          <View style={styles.buttonContent}>
            {loading ? <ActivityIndicator size="small" color={textColor} /> : null}
            <Text
              numberOfLines={1}
              style={[styles.buttonLabel, { fontSize, color: textColor }]}
            >
              {label.toUpperCase()}
            </Text>
          </View>
        );
      }}
    </Pressable>
  );
}

export function SettingsDockHorizon({
  palette,
  backgroundColor,
}: {
  palette: HomeThemePalette;
  backgroundColor?: string;
}) {
  const { width } = useWindowDimensions();
  const { cols, accentRects } = buildSettingsHorizonRects(width);

  return (
    <View
      style={[
        styles.horizonWrap,
        { backgroundColor: backgroundColor ?? palette.canvas },
      ]}
      pointerEvents="none"
    >
      <Svg
        width={width}
        height={SETTINGS_HORIZON_HEIGHT}
        viewBox={`0 0 ${cols} ${SETTINGS_HORIZON_ROWS}`}
        preserveAspectRatio="none"
      >
        <Rect x={0} y={1} width={cols} height={1} fill={palette.borderSubtle} />
        {accentRects.map((rect, idx) => (
          <Rect
            key={`${idx}-${rect.x}-${rect.y}`}
            x={rect.x}
            y={rect.y}
            width={rect.width}
            height={rect.height}
            fill={palette.borderDefault}
          />
        ))}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  switchTrack: {
    width: 46,
    height: 26,
    borderRadius: 4,
    borderWidth: 1,
    padding: 3,
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 0,
  },
  switchThumb: {
    width: 18,
    height: 18,
    borderRadius: 2,
  },
  buttonBase: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  fullWidth: {
    width: "100%",
  },
  buttonContent: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  buttonLabel: {
    fontFamily: HOME_FONTS.monoBold,
    letterSpacing: 0.7,
    fontVariant: ["tabular-nums"],
  },
  horizonWrap: {
    height: SETTINGS_HORIZON_HEIGHT,
    width: "100%",
  },
});
