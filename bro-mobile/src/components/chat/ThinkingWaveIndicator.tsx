import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from "react-native";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
  type UiThemeId,
} from "../../constants/homeThemes";
import { reportClientError } from "../../services/core/clientLogger";

export interface ThinkingWaveIndicatorProps {
  activity?: string | null;
  uiTheme?: UiThemeId;
}

const BAR_COUNT = 5;
const BAR_STAGGER_MS = 120;
const BAR_HALF_DURATION_MS = 550;

/** 5-bar stepped pixel wave indicator shown in Chat mode while an AI CLI is working. */
export function ThinkingWaveIndicator({
  activity,
  uiTheme = DEFAULT_UI_THEME,
}: ThinkingWaveIndicatorProps) {
  const palette = resolveHomeTheme(uiTheme);
  const [reduceMotion, setReduceMotion] = useState(false);
  const anims = useRef(
    Array.from({ length: BAR_COUNT }, () => new Animated.Value(0)),
  ).current;

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) {
          setReduceMotion(enabled);
        }
      })
      .catch((err) => {
        reportClientError("ui", "reduceMotion", err, "warn");
      });
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled) => {
      setReduceMotion(enabled);
    });
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      anims.forEach((anim) => {
        anim.stopAnimation();
        anim.setValue(0.6);
      });
      return;
    }

    const loops = anims.map((anim, idx) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(idx * BAR_STAGGER_MS),
          Animated.timing(anim, {
            toValue: 1,
            duration: BAR_HALF_DURATION_MS,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(anim, {
            toValue: 0,
            duration: BAR_HALF_DURATION_MS,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.delay((BAR_COUNT - 1 - idx) * BAR_STAGGER_MS),
        ]),
      ),
    );
    loops.forEach((loop) => loop.start());
    return () => {
      loops.forEach((loop) => loop.stop());
    };
  }, [anims, reduceMotion]);

  const label = activity ? activity : "Thinking...";

  return (
    <View
      style={[
        styles.row,
        {
          backgroundColor: palette.well,
          borderColor: palette.borderSubtle,
        },
      ]}
      accessibilityRole="progressbar"
      accessibilityLabel={label}
    >
      <View style={styles.barsRow}>
        {anims.map((anim, idx) => (
          <Animated.View
            key={idx}
            style={[
              styles.bar,
              {
                backgroundColor: palette.accent,
                opacity: anim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.45, 1],
                }),
                transform: [
                  {
                    scaleY: anim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.3, 1],
                    }),
                  },
                ],
              },
            ]}
          />
        ))}
      </View>
      <Text
        style={[styles.text, { color: palette.textSecondary }]}
        numberOfLines={1}
        ellipsizeMode="tail"
      >
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    maxWidth: "96%",
    gap: 10,
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  barsRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 3,
    height: 14,
  },
  bar: {
    width: 4,
    height: 14,
  },
  text: {
    flexShrink: 1,
    fontFamily: HOME_FONTS.monoSemiBold,
    fontSize: 11,
    letterSpacing: 0.3,
  },
});
