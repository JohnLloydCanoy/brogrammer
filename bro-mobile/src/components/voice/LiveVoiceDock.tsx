import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
  type UiThemeId,
} from "../../constants/homeThemes";
import { getLivePromptBoxLayout } from "../../services/ui/layout";
import type { LiveSendMode } from "../../services/voice/speechCleaner";
import { computeCircularProgressAngles } from "../../services/voice/speechCleaner";
import type { LiveRightButtonMode } from "../../services/voice/voiceMicGate";

export interface LiveVoiceDockProps {
  statusLabel: string;
  committedDraft: string;
  liveInterim: string;
  isListening: boolean;
  isSpeechActive: boolean;
  isProcessing: boolean;
  isPolishing?: boolean;
  streamingPolishText?: string | null;
  isSpeaking: boolean;
  bottomInset?: number;
  uiTheme?: UiThemeId;
  onPressOrb: () => void;
  onPressCancel?: () => void;
  cancelAccessibilityLabel?: string;
  sendMode?: LiveSendMode;
  onToggleSendMode?: () => void;
  draftValue?: string;
  onChangeDraft?: (text: string) => void;
  onClearDraft?: () => void;
  rightButtonMode?: LiveRightButtonMode;
  onPressSend?: () => void;
  isPaused?: boolean;
  isHoldRecording?: boolean;
  holdProgress?: number;
  onLongPressOrb?: () => void;
  onReleaseOrb?: () => void;
}

const ORB_SIZE = 60;
const RING_STROKE = 3;
const RING_SIZE = 78;
const RING_HALF = RING_SIZE / 2;

export function LiveVoiceDock({
  statusLabel,
  committedDraft,
  liveInterim,
  isListening,
  isSpeechActive,
  isProcessing,
  isPolishing = false,
  streamingPolishText = null,
  isSpeaking,
  bottomInset = 0,
  uiTheme = DEFAULT_UI_THEME,
  onPressOrb,
  onPressCancel,
  cancelAccessibilityLabel,
  sendMode = "auto",
  onToggleSendMode,
  draftValue,
  onChangeDraft,
  onClearDraft,
  rightButtonMode = "cancel",
  onPressSend,
  isPaused = false,
  isHoldRecording = false,
  holdProgress = 0,
  onLongPressOrb,
  onReleaseOrb,
}: LiveVoiceDockProps) {
  const palette = resolveHomeTheme(uiTheme);
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [expanded, setExpanded] = useState(false);
  const promptBoxLayout = getLivePromptBoxLayout(expanded);
  const shouldPulse =
    !isPaused && !isHoldRecording && (isListening || isSpeechActive || isSpeaking);

  useEffect(() => {
    if (!shouldPulse) {
      pulseAnim.stopAnimation();
      pulseAnim.setValue(0);
      return;
    }

    const duration = isSpeechActive || isSpeaking ? 950 : 1600;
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
    outputRange: [0.82, 1.16],
  });
  const haloOpacity = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.65, 0],
  });

  const iconName: keyof typeof Ionicons.glyphMap = isSpeaking
    ? "volume-high"
    : isProcessing
      ? "ellipsis-horizontal"
      : isPaused && !isHoldRecording
        ? "pause"
        : "mic";
  const ringAngles = computeCircularProgressAngles(holdProgress);

  const polishingActive = isPolishing || isProcessing;
  const committedText = (streamingPolishText ?? committedDraft).trim();
  const interimText = liveInterim.trim();
  const editableText = streamingPolishText ?? draftValue ?? committedDraft;
  const hasEditableText = editableText.trim().length > 0;
  const isSafeMode = sendMode === "safe";
  const showSendRight = rightButtonMode === "send" && Boolean(onPressSend);
  const showSideControls = Boolean(onToggleSendMode || onPressCancel || showSendRight);
  const hasPromptText = committedText.length > 0 || interimText.length > 0;
  const showLiveCaret = isSpeechActive || interimText.length > 0 || polishingActive;
  const showPolishingBadge = polishingActive && (hasPromptText || hasEditableText);

  const orbBg = isHoldRecording || isSpeaking || isSpeechActive
    ? palette.success
    : isPaused
      ? palette.well
      : palette.accent;
  const orbIconColor =
    isPaused && !isHoldRecording && !isSpeaking ? palette.textPrimary : palette.onAccent;

  return (
    <View
      style={[
        styles.dock,
        {
          backgroundColor: palette.chatDockBg,
          borderTopColor: palette.borderSubtle,
          paddingBottom: Math.max(10, bottomInset + 10),
        },
      ]}
    >
      <View
        style={[
          styles.promptBox,
          {
            maxHeight: promptBoxLayout.boxMaxHeight,
            backgroundColor: palette.well,
            borderColor: polishingActive ? palette.borderAccent : palette.borderDefault,
          },
        ]}
      >
        <ScrollView
          ref={scrollRef}
          style={[styles.promptScrollArea, { maxHeight: promptBoxLayout.scrollMaxHeight }]}
          contentContainerStyle={styles.promptScrollContent}
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={expanded}
          onContentSizeChange={() => {
            scrollRef.current?.scrollToEnd({ animated: false });
          }}
        >
          {showPolishingBadge ? (
            <Text style={[styles.polishingBadge, { color: palette.accentText }]}>
              POLISHING
            </Text>
          ) : null}
          {isSafeMode ? (
            <>
              <TextInput
                style={[styles.safeInput, { color: palette.textPrimary }]}
                multiline
                scrollEnabled={false}
                editable={!isProcessing}
                autoCapitalize="none"
                autoCorrect
                placeholder="Speak or type your prompt…"
                placeholderTextColor={palette.textMuted}
                value={editableText}
                onChangeText={onChangeDraft}
              />
              {interimText.length > 0 ? (
                <Text style={[styles.safeInterimText, { color: palette.accentText }]}>
                  {interimText}
                  {showLiveCaret ? (
                    <Text style={[styles.liveCaret, { color: palette.accent }]}>{" ▍"}</Text>
                  ) : null}
                </Text>
              ) : null}
            </>
          ) : hasPromptText ? (
            <Text style={[styles.promptText, { color: palette.textPrimary }]}>
              {committedText}
              {committedText && interimText ? " " : null}
              {interimText ? (
                <Text style={{ color: palette.accentText }}>{interimText}</Text>
              ) : null}
              {showLiveCaret ? (
                <Text style={[styles.liveCaret, { color: palette.accent }]}>{" ▍"}</Text>
              ) : null}
            </Text>
          ) : (
            <Text style={[styles.placeholderText, { color: palette.textMuted }]}>
              Speak your prompt or command…
            </Text>
          )}
        </ScrollView>

        <View style={styles.promptActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={expanded ? "Collapse voice transcript" : "Expand voice transcript"}
            accessibilityState={{ expanded }}
            hitSlop={6}
            onPress={() => setExpanded((prev) => !prev)}
            style={({ pressed }) => [
              styles.promptActionBtn,
              pressed ? styles.orbPressed : undefined,
            ]}
          >
            <Ionicons
              name={expanded ? "contract-outline" : "expand-outline"}
              size={16}
              color={palette.textMuted}
            />
          </Pressable>
          {isSafeMode && hasEditableText && onClearDraft ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear voice draft"
              hitSlop={6}
              onPress={onClearDraft}
              style={({ pressed }) => [
                styles.promptActionBtn,
                pressed ? styles.orbPressed : undefined,
              ]}
            >
              <Ionicons name="close-circle" size={18} color={palette.textMuted} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <Text numberOfLines={1} style={[styles.statusText, { color: palette.textSecondary }]}>
        {statusLabel}
      </Text>

      <View style={styles.orbRow}>
        {showSideControls ? (
          <View style={styles.sideSlot}>
            {onToggleSendMode ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  isSafeMode
                    ? "Safe mode on. Tap to switch to auto-send mode"
                    : "Auto-send mode on. Tap to switch to safe mode"
                }
                accessibilityState={{ selected: isSafeMode }}
                onPress={onToggleSendMode}
                hitSlop={6}
                style={({ pressed }) => [
                  styles.sideBtn,
                  {
                    backgroundColor: palette.well,
                    borderColor: isSafeMode ? palette.borderAccent : palette.borderDefault,
                  },
                  pressed ? styles.orbPressed : undefined,
                ]}
              >
                <Ionicons
                  name={isSafeMode ? "shield-checkmark-outline" : "flash-outline"}
                  size={18}
                  color={isSafeMode ? palette.accentText : palette.textPrimary}
                />
              </Pressable>
            ) : null}
          </View>
        ) : null}
        <View style={styles.orbWrap}>
          {isHoldRecording ? (
            <View
              pointerEvents="none"
              style={[styles.progressRingTrack, { borderColor: palette.borderDefault }]}
            >
              <View style={styles.ringHalfRight}>
                <View
                  style={[
                    styles.ringHalfInnerRight,
                    {
                      borderTopColor: palette.success,
                      borderRightColor: palette.success,
                      transform: [{ rotateZ: `${ringAngles.rightDeg}deg` }],
                    },
                  ]}
                />
              </View>
              <View style={styles.ringHalfLeft}>
                <View
                  style={[
                    styles.ringHalfInnerLeft,
                    {
                      borderBottomColor: palette.success,
                      borderLeftColor: palette.success,
                      transform: [{ rotateZ: `${ringAngles.leftDeg}deg` }],
                    },
                  ]}
                />
              </View>
            </View>
          ) : (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.haloRing,
                {
                  borderColor: isSpeaking ? palette.success : palette.accent,
                  transform: [{ scale: haloScale }],
                  opacity: haloOpacity,
                },
              ]}
            />
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              isSpeaking
                ? "Assistant speaking. Tap or hold to interrupt and listen."
                : isHoldRecording
                  ? "Recording hold-to-talk prompt. Release to finish."
                  : isPaused
                    ? "Live voice paused. Tap to resume or hold to talk."
                    : "Live voice listening. Tap to pause or hold to talk."
            }
            delayLongPress={260}
            onPress={onPressOrb}
            onLongPress={onLongPressOrb}
            onPressOut={onReleaseOrb}
            style={({ pressed }) => [
              styles.orb,
              {
                backgroundColor: orbBg,
                borderWidth: isPaused && !isHoldRecording && !isSpeaking ? 1.5 : 0,
                borderColor: palette.borderDefault,
              },
              pressed ? styles.orbPressed : undefined,
            ]}
          >
            <Ionicons name={iconName} size={24} color={orbIconColor} />
          </Pressable>
        </View>
        {showSideControls ? (
          <View style={styles.sideSlot}>
            {showSendRight && onPressSend ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Send voice prompt"
                disabled={isProcessing}
                onPress={onPressSend}
                hitSlop={6}
                style={({ pressed }) => [
                  styles.sendBtn,
                  {
                    backgroundColor: palette.accent,
                    opacity: isProcessing ? 0.45 : 1,
                  },
                  pressed && !isProcessing ? styles.orbPressed : undefined,
                ]}
              >
                <Ionicons name="arrow-up" size={18} color={palette.onAccent} />
              </Pressable>
            ) : onPressCancel ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={cancelAccessibilityLabel ?? "Cancel current command"}
                onPress={onPressCancel}
                hitSlop={6}
                style={({ pressed }) => [
                  styles.sideBtn,
                  {
                    backgroundColor: palette.well,
                    borderColor: palette.borderDefault,
                  },
                  pressed ? styles.orbPressed : undefined,
                ]}
              >
                <Ionicons name="close" size={18} color={palette.textPrimary} />
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dock: {
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  promptBox: {
    width: "100%",
    minHeight: 44,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  promptScrollArea: {
    flex: 1,
  },
  promptActions: {
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 6,
  },
  promptActionBtn: {
    alignItems: "center",
    justifyContent: "center",
  },
  promptScrollContent: {
    flexGrow: 1,
    justifyContent: "center",
  },
  promptText: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13,
    lineHeight: 18,
  },
  polishingBadge: {
    fontFamily: HOME_FONTS.monoSemiBold,
    fontSize: 9.5,
    letterSpacing: 0.7,
    marginBottom: 2,
  },
  liveCaret: {
    fontWeight: "700",
  },
  placeholderText: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
  },
  statusText: {
    textAlign: "center",
    fontFamily: HOME_FONTS.monoSemiBold,
    fontSize: 11,
    letterSpacing: 0.4,
  },
  orbRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 20,
    paddingVertical: 2,
  },
  sideSlot: {
    width: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  safeInput: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13,
    lineHeight: 18,
    minHeight: 24,
    paddingHorizontal: 0,
    paddingVertical: 0,
    textAlignVertical: "top",
  },
  safeInterimText: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  sideBtn: {
    width: 40,
    height: 40,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  orbWrap: {
    width: RING_SIZE,
    height: RING_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
  progressRingTrack: {
    position: "absolute",
    width: RING_SIZE,
    height: RING_SIZE,
    borderRadius: RING_HALF,
    borderWidth: RING_STROKE,
  },
  ringHalfRight: {
    position: "absolute",
    top: -RING_STROKE,
    right: -RING_STROKE,
    width: RING_HALF,
    height: RING_SIZE,
    overflow: "hidden",
  },
  ringHalfInnerRight: {
    position: "absolute",
    top: 0,
    left: -RING_HALF,
    width: RING_SIZE,
    height: RING_SIZE,
    borderRadius: RING_HALF,
    borderWidth: RING_STROKE,
    borderBottomColor: "transparent",
    borderLeftColor: "transparent",
  },
  ringHalfLeft: {
    position: "absolute",
    top: -RING_STROKE,
    left: -RING_STROKE,
    width: RING_HALF,
    height: RING_SIZE,
    overflow: "hidden",
  },
  ringHalfInnerLeft: {
    position: "absolute",
    top: 0,
    left: 0,
    width: RING_SIZE,
    height: RING_SIZE,
    borderRadius: RING_HALF,
    borderWidth: RING_STROKE,
    borderTopColor: "transparent",
    borderRightColor: "transparent",
  },
  haloRing: {
    position: "absolute",
    width: RING_SIZE,
    height: RING_SIZE,
    borderRadius: RING_HALF,
    borderWidth: 1.5,
    backgroundColor: "transparent",
  },
  orb: {
    width: ORB_SIZE,
    height: ORB_SIZE,
    borderRadius: ORB_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  orbPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.96 }],
  },
});
