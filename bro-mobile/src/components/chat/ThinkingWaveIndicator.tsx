import { useEffect, useRef } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import {
  THINKING_BOUNCE_DURATION_MS,
  THINKING_BOUNCE_OFFSET_PX,
  THINKING_BOUNCE_STAGGER_MS,
  THINKING_SHAPES,
} from "../../constants/thinking";
import { COLORS } from "../../theme";

export interface ThinkingWaveIndicatorProps {
  activity?: string | null;
}

/** Single-line animated 3-sparkle wave shown in Chat mode while an AI CLI is working. */
export function ThinkingWaveIndicator({ activity }: ThinkingWaveIndicatorProps) {
  const shape = THINKING_SHAPES.gemini;
  const bounceAnims = useRef([
    new Animated.Value(0),
    new Animated.Value(0),
    new Animated.Value(0),
  ]).current;

  useEffect(() => {
    const loops = bounceAnims.map((anim, idx) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(idx * THINKING_BOUNCE_STAGGER_MS),
          Animated.timing(anim, {
            toValue: -THINKING_BOUNCE_OFFSET_PX,
            duration: THINKING_BOUNCE_DURATION_MS,
            useNativeDriver: true,
          }),
          Animated.timing(anim, {
            toValue: 0,
            duration: THINKING_BOUNCE_DURATION_MS,
            useNativeDriver: true,
          }),
          Animated.delay((bounceAnims.length - 1 - idx) * THINKING_BOUNCE_STAGGER_MS),
        ]),
      ),
    );
    loops.forEach((loop) => loop.start());
    return () => {
      loops.forEach((loop) => loop.stop());
    };
  }, [bounceAnims]);

  const label = activity ? `Thinking... ${activity}` : "Thinking...";

  return (
    <View style={styles.row} accessibilityRole="progressbar" accessibilityLabel={label}>
      <View style={styles.iconsRow}>
        {bounceAnims.map((anim, idx) => (
          <Animated.View key={idx} style={{ transform: [{ translateY: anim }] }}>
            <MaterialCommunityIcons
              name={shape.iconFamily === "material-community" ? shape.iconName : "star-four-points"}
              size={shape.size}
              color={shape.color}
            />
          </Animated.View>
        ))}
      </View>
      <Text style={styles.text} numberOfLines={1} ellipsizeMode="tail">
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
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  iconsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingTop: 2,
  },
  text: {
    flexShrink: 1,
    color: COLORS.textMuted,
    fontSize: 13,
    fontWeight: "500",
  },
});
