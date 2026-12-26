import { useEffect, useRef, type ComponentRef } from "react";
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { CloseButton } from "../ui";
import { COLORS } from "../../theme";

export interface LiveVoiceDockProps {
  statusLabel: string;
  committedDraft: string;
  liveInterim: string;
  isListening: boolean;
  isSpeechActive: boolean;
  isProcessing: boolean;
  isSpeaking: boolean;
  bottomInset?: number;
  onPressOrb: () => void;
  onPressCancel?: () => void;
  cancelAccessibilityLabel?: string;
  speakerMuted?: boolean;
  onToggleMute?: () => void;
}

const ORB_SIZE = 72;

export function LiveVoiceDock({
  statusLabel,
  committedDraft,
  liveInterim,
  isListening,
  isSpeechActive,
  isProcessing,
  isSpeaking,
  bottomInset = 0,
  onPressOrb,
  onPressCancel,
  cancelAccessibilityLabel,
  speakerMuted = false,
  onToggleMute,
}: LiveVoiceDockProps) {
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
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

  const committedText = committedDraft.trim();
  const interimText = liveInterim.trim();
  const hasPromptText = committedText.length > 0 || interimText.length > 0;
  const showLiveCaret = (isSpeechActive || interimText.length > 0) && !isProcessing;

  return (
    <View
      style={[
        styles.dock,
        bottomInset > 0 ? { paddingBottom: 14 + bottomInset } : undefined,
      ]}
    >
      <View style={styles.promptBox}>
        <ScrollView
          ref={scrollRef}
          style={styles.promptScroll}
          contentContainerStyle={styles.promptScrollContent}
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
          onContentSizeChange={() => {
            scrollRef.current?.scrollToEnd({ animated: false });
          }}
        >
          {hasPromptText ? (
            <Text style={styles.promptText}>
              {committedText}
              {committedText && interimText ? " " : null}
              {interimText ? <Text style={styles.interimText}>{interimText}</Text> : null}
              {showLiveCaret ? <Text style={styles.liveCaret}>{" ▍"}</Text> : null}
            </Text>
          ) : (
            <Text style={styles.placeholderText}>Speak your prompt or command…</Text>
          )}
        </ScrollView>
      </View>

      <Text numberOfLines={1} style={styles.statusText}>
        {statusLabel}
      </Text>

      <View style={styles.orbRow}>
        {onToggleMute || onPressCancel ? (
          <View style={styles.sideSlot}>
            {onToggleMute ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={speakerMuted ? "Unmute spoken replies" : "Mute spoken replies"}
                accessibilityState={{ selected: speakerMuted }}
                onPress={onToggleMute}
                hitSlop={6}
                style={({ pressed }) => [
                  styles.muteBtn,
                  speakerMuted ? styles.muteBtnMuted : undefined,
                  pressed ? styles.orbPressed : undefined,
                ]}
              >
                <Ionicons
                  name={speakerMuted ? "volume-mute-outline" : "volume-high-outline"}
                  size={19}
                  color={speakerMuted ? COLORS.textSubtle : COLORS.textPrimary}
                />
              </Pressable>
            ) : null}
          </View>
        ) : null}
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
            accessibilityLabel={
              isSpeaking
                ? "Assistant speaking. Speak or tap to interrupt and listen."
                : "Active live voice session. Tap to end live mode."
            }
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
        {onToggleMute || onPressCancel ? (
          <View style={styles.sideSlot}>
            {onPressCancel ? (
              <CloseButton
                onPress={onPressCancel}
                accessibilityLabel={cancelAccessibilityLabel ?? "Cancel current command"}
              />
            ) : null}
          </View>
        ) : null}
      </View>

      <Text style={styles.hintText}>
        {isSpeaking ? "Speak or tap orb to interrupt" : "Tap to end live"}
      </Text>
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
  promptBox: {
    width: "100%",
    minHeight: 46,
    maxHeight: 92,
    backgroundColor: COLORS.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.borderSubtle,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    justifyContent: "center",
  },
  promptScroll: {
    maxHeight: 76,
  },
  promptScrollContent: {
    flexGrow: 1,
    justifyContent: "center",
  },
  promptText: {
    color: COLORS.textPrimary,
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: "500",
  },
  interimText: {
    color: COLORS.accent,
  },
  liveCaret: {
    color: COLORS.accent,
    fontWeight: "700",
  },
  placeholderText: {
    color: COLORS.textSubtle,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
  },
  statusText: {
    textAlign: "center",
    color: COLORS.textMuted,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
  },
  orbRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 18,
  },
  sideSlot: {
    width: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  muteBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.borderSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  muteBtnMuted: {
    opacity: 0.72,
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
