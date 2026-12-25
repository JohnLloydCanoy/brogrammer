import { useEffect, useRef } from "react";
import { Animated, Easing, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { COLORS } from "../../theme";

export interface LiveVoiceDockProps {
  statusLabel: string;
  draftPreview: string;
  isListening: boolean;
  isSpeechActive: boolean;
  isProcessing: boolean;
  isSpeaking: boolean;
  bottomInset?: number;
  onPressOrb: () => void;
}

const ORB_SIZE = 72;

export function LiveVoiceDock({
  statusLabel,
  draftPreview,
  isListening,
  isSpeechActive,
  isProcessing,
  isSpeaking,
  bottomInset = 0,
  onPressOrb,
}: LiveVoiceDockProps) {
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const shouldPulse = isListening || isSpeechActive || isSpeaking;

  useEffect(() => {
    if (!shouldPulse) {
      pulseAnim.stopAnimation();
      pulseAnim.setValue(0);
      return;
    }

    const duration = isSpeechActive || isSpeaking ? 950 : 1500;
    const loop = Animated.loop(
      Animated.timing(pulseAnim, {
        toValue: 1,
        duration,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => {
      loop.stop();
    };
  }, [shouldPulse, isSpeechActive, isSpeaking, pulseAnim]);

  const haloScale = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, isSpeechActive || isSpeaking ? 1.48 : 1.35],
  });
  const haloOpacity = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.45, 0],
  });

  const iconName: keyof typeof Ionicons.glyphMap = isSpeaking
    ? "volume-high"
    : isProcessing
      ? "ellipsis-horizontal"
      : "mic";

  const previewText = draftPreview.trim() || statusLabel;

  return (
    <View
      style={[
        styles.dock,
        bottomInset > 0 ? { paddingBottom: 14 + bottomInset } : undefined,
      ]}
    >
      <Text
        numberOfLines={2}
        ellipsizeMode="tail"
        style={[
          styles.previewText,
          draftPreview.trim() ? styles.previewDraft : styles.previewStatus,
        ]}
      >
        {previewText}
      </Text>

      <View style={styles.orbWrap}>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.halo,
            isSpeaking ? styles.haloSpeaking : styles.haloListening,
            {
              transform: [{ scale: haloScale }],
              opacity: haloOpacity,
            },
          ]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Active live voice session. Tap to end live mode."
          onPress={onPressOrb}
          style={({ pressed }) => [
            styles.orb,
            isSpeaking
              ? styles.orbSpeaking
              : isSpeechActive
                ? styles.orbActiveSpeech
                : undefined,
            pressed ? styles.orbPressed : undefined,
          ]}
        >
          <Ionicons name={iconName} size={30} color={COLORS.textOnAccent} />
        </Pressable>
      </View>

      <Text style={styles.hintText}>Tap to end live</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  dock: {
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 16,
    backgroundColor: COLORS.bgCode,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.borderSubtle,
  },
  previewText: {
    textAlign: "center",
    fontSize: 13,
    lineHeight: 18,
    maxWidth: "92%",
  },
  previewDraft: {
    color: COLORS.textPrimary,
    fontWeight: "500",
  },
  previewStatus: {
    color: COLORS.textMuted,
  },
  orbWrap: {
    width: ORB_SIZE + 36,
    height: ORB_SIZE + 36,
    alignItems: "center",
    justifyContent: "center",
  },
  halo: {
    position: "absolute",
    width: ORB_SIZE,
    height: ORB_SIZE,
    borderRadius: ORB_SIZE / 2,
  },
  haloListening: {
    backgroundColor: COLORS.accent,
  },
  haloSpeaking: {
    backgroundColor: COLORS.success,
  },
  orb: {
    width: ORB_SIZE,
    height: ORB_SIZE,
    borderRadius: ORB_SIZE / 2,
    backgroundColor: COLORS.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  orbActiveSpeech: {
    backgroundColor: COLORS.success,
  },
  orbSpeaking: {
    backgroundColor: COLORS.success,
  },
  orbPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.96 }],
  },
  hintText: {
    color: COLORS.textSubtle,
    fontSize: 11,
    fontWeight: "600",
  },
});
