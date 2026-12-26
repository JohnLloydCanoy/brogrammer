import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { CloseButton } from "../ui";
import { getLivePromptBoxLayout } from "../../services/ui/layout";
import type { LiveSendMode } from "../../services/voice/speechCleaner";
import { computeCircularProgressAngles } from "../../services/voice/speechCleaner";
import type { LiveRightButtonMode } from "../../services/voice/voiceMicGate";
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

const ORB_SIZE = 72;
const RING_STROKE = 4;
const RING_SIZE = ORB_SIZE + 14;
const RING_HALF = RING_SIZE / 2;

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
      : isPaused && !isHoldRecording
        ? "pause"
        : "mic";
  const ringAngles = computeCircularProgressAngles(holdProgress);

  const committedText = committedDraft.trim();
  const interimText = liveInterim.trim();
  const editableText = draftValue ?? committedDraft;
  const hasEditableText = editableText.trim().length > 0;
  const isSafeMode = sendMode === "safe";
  const showSendRight = rightButtonMode === "send" && Boolean(onPressSend);
  const showSideControls = Boolean(onToggleSendMode || onPressCancel || showSendRight);
  const hasPromptText = committedText.length > 0 || interimText.length > 0;
  const showLiveCaret = (isSpeechActive || interimText.length > 0) && !isProcessing;

  return (
    <View
      style={[
        styles.dock,
        bottomInset > 0 ? { paddingBottom: 14 + bottomInset } : undefined,
      ]}
    >
      <View style={[styles.promptBox, { maxHeight: promptBoxLayout.boxMaxHeight }]}>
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
          {isSafeMode ? (
            <>
              <TextInput
                style={styles.safeInput}
                multiline
                scrollEnabled={false}
                editable={!isProcessing}
                autoCapitalize="none"
                autoCorrect
                placeholder="Speak or type your prompt…"
                placeholderTextColor={COLORS.textSubtle}
                value={editableText}
                onChangeText={onChangeDraft}
              />
              {interimText.length > 0 ? (
                <Text style={styles.safeInterimText}>
                  {interimText}
                  {showLiveCaret ? <Text style={styles.liveCaret}>{" ▍"}</Text> : null}
                </Text>
              ) : null}
            </>
          ) : hasPromptText ? (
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
              color={COLORS.textSubtle}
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
              <Ionicons name="close-circle" size={18} color={COLORS.textSubtle} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <Text numberOfLines={1} style={styles.statusText}>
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
                  styles.modeBtn,
                  isSafeMode ? styles.modeBtnSafe : undefined,
                  pressed ? styles.orbPressed : undefined,
                ]}
              >
                <Ionicons
                  name={isSafeMode ? "shield-checkmark-outline" : "flash-outline"}
                  size={19}
                  color={isSafeMode ? COLORS.accent : COLORS.textPrimary}
                />
              </Pressable>
            ) : null}
          </View>
        ) : null}
        <View style={styles.orbWrap}>
          {isHoldRecording ? (
            <View pointerEvents="none" style={styles.progressRingTrack}>
              <View style={styles.ringHalfRight}>
                <View
                  style={[
                    styles.ringHalfInnerRight,
                    { transform: [{ rotateZ: `${ringAngles.rightDeg}deg` }] },
                  ]}
                />
              </View>
              <View style={styles.ringHalfLeft}>
                <View
                  style={[
                    styles.ringHalfInnerLeft,
                    { transform: [{ rotateZ: `${ringAngles.leftDeg}deg` }] },
                  ]}
                />
              </View>
            </View>
          ) : (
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
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              isSpeaking
                ? "Assistant speaking. Speak or tap to interrupt and listen."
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
              isHoldRecording
                ? styles.orbRecording
                : isSpeaking
                  ? styles.orbSpeaking
                  : isPaused
                    ? styles.orbPaused
                    : isSpeechActive
                      ? styles.orbActiveSpeech
                      : undefined,
              pressed ? styles.orbPressed : undefined,
            ]}
          >
            <Ionicons
              name={iconName}
              size={30}
              color={isPaused && !isHoldRecording && !isSpeaking ? COLORS.textPrimary : COLORS.textOnAccent}
            />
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
                  isProcessing ? styles.sendBtnDisabled : undefined,
                  pressed && !isProcessing ? styles.orbPressed : undefined,
                ]}
              >
                <Ionicons name="arrow-up" size={18} color={COLORS.textOnAccent} />
              </Pressable>
            ) : onPressCancel ? (
              <CloseButton
                onPress={onPressCancel}
                accessibilityLabel={cancelAccessibilityLabel ?? "Cancel current command"}
              />
            ) : null}
          </View>
        ) : null}
      </View>

      <Text style={styles.hintText}>
        {isHoldRecording
          ? isSafeMode
            ? "Release to polish draft"
            : "Release to polish & send"
          : isSpeaking
            ? "Speak or tap orb to interrupt"
            : isPaused
              ? "Tap to resume · Hold to talk"
              : "Tap to pause · Hold to talk"}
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
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: COLORS.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.borderSubtle,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  promptScrollArea: {
    flex: 1,
  },
  promptActions: {
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 6,
    paddingTop: 2,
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
  safeInput: {
    color: COLORS.textPrimary,
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: "500",
    minHeight: 28,
    paddingHorizontal: 0,
    paddingVertical: 2,
    textAlignVertical: "top",
  },
  safeInterimText: {
    color: COLORS.accent,
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  modeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.borderSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  modeBtnSafe: {
    borderColor: COLORS.accent,
  },
  sendBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  sendBtnDisabled: {
    opacity: 0.45,
  },
  orbWrap: {
    width: ORB_SIZE + 36,
    height: ORB_SIZE + 36,
    alignItems: "center",
    justifyContent: "center",
  },
  progressRingTrack: {
    position: "absolute",
    width: RING_SIZE,
    height: RING_SIZE,
    borderRadius: RING_HALF,
    borderWidth: RING_STROKE,
    borderColor: COLORS.surfaceAlt,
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
    borderTopColor: COLORS.success,
    borderRightColor: COLORS.success,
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
    borderBottomColor: COLORS.success,
    borderLeftColor: COLORS.success,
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
  orbRecording: {
    backgroundColor: COLORS.success,
  },
  orbPaused: {
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.borderSubtle,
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
