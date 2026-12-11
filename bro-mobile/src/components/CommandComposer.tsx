import { useMemo, useState, type ComponentRef, type RefObject } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  getMicButtonPresentation,
  shouldShowBottomMicBar,
  shouldShowDraftActions,
  trySubmitComposerDraft,
} from "../services/composerHelpers";
import {
  getMaxCommandChars,
  replaceTrailingToken,
  suggestContextFiles,
} from "../services/validation";
import type { RecorderStatus } from "../services/voiceLifecycle";
import type { MicStatusPill, VoiceFlowState } from "../services/voiceSignals";
import type { CommandMode } from "../types/protocol";

interface CommandComposerProps {
  mode: CommandMode;
  taskRunning: boolean;
  draft: string;
  onDraftChange: (next: string) => void;
  micPill: MicStatusPill;
  voiceFlowState?: VoiceFlowState;
  speaking?: boolean;
  contextFiles?: readonly string[];
  bottomInset?: number;
  voiceStatus?: RecorderStatus;
  voiceError?: string | null;
  voiceNotice?: string | null;
  keyboardVisible?: boolean;
  planCount?: number;
  onOpenPlans?: () => void;
  onOpenFileTree?: () => void;
  inputRef?: RefObject<ComponentRef<typeof TextInput> | null>;
  onToggleMic?: () => void;
  onSend: (cleanedText: string) => boolean;
  onCancelTask: () => void;
}

export function CommandComposer({
  mode,
  taskRunning,
  draft,
  onDraftChange,
  micPill,
  voiceFlowState = "normal",
  speaking = false,
  contextFiles = [],
  bottomInset = 0,
  voiceStatus = "idle",
  voiceError = null,
  voiceNotice = null,
  keyboardVisible = false,
  planCount = 0,
  onOpenPlans,
  onOpenFileTree,
  inputRef,
  onToggleMic,
  onSend,
  onCancelTask,
}: CommandComposerProps) {
  const [validationError, setValidationError] = useState<string | null>(null);
  const maxChars = getMaxCommandChars(mode);
  const isOverLimit = draft.length > maxChars;

  const suggestions = useMemo(
    () => suggestContextFiles(draft, contextFiles, 5),
    [draft, contextFiles],
  );

  const activeError = validationError ?? voiceError;
  const showDraftActions = shouldShowDraftActions(draft, taskRunning);
  const showBottomMicBar = shouldShowBottomMicBar(keyboardVisible);
  const micView = getMicButtonPresentation({
    micPill,
    voiceStatus,
    flowState: voiceFlowState,
    speaking,
    hasToggleHandler: Boolean(onToggleMic),
  });

  function handleSend() {
    const outcome = trySubmitComposerDraft({ draft, mode, taskRunning, onSend });
    setValidationError(outcome.error);
    if (outcome.shouldClearDraft) {
      onDraftChange("");
    }
  }

  function handleClearDraft() {
    setValidationError(null);
    onDraftChange("");
  }

  return (
    <View style={[styles.wrapper, bottomInset > 0 ? { paddingBottom: 12 + bottomInset } : undefined]}>
      {activeError ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{activeError}</Text>
        </View>
      ) : voiceNotice ? (
        <View style={styles.noticeBanner}>
          <Text style={styles.noticeText}>{voiceNotice}</Text>
        </View>
      ) : null}

      {suggestions.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.chipRow}
        >
          {suggestions.map((file) => (
            <Pressable
              key={file}
              style={styles.chip}
              onPress={() => onDraftChange(replaceTrailingToken(draft, file))}
            >
              <Text style={styles.chipText}>{file}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      <View style={styles.inputBox}>
        <TextInput
          ref={inputRef}
          style={styles.input}
          multiline
          maxLength={maxChars}
          placeholder={
            mode === "shell"
              ? "Speak or type a shell command (e.g. git status)..."
              : "Speak or type an agent request..."
          }
          placeholderTextColor="#64748B"
          autoCapitalize="none"
          autoCorrect={mode === "agent"}
          value={draft}
          onChangeText={(value) => {
            setValidationError(null);
            onDraftChange(value);
          }}
        />
        <View style={styles.inputFooter}>
          <View style={styles.inputFooterLeft}>
            {onOpenFileTree ? (
              <Pressable
                style={styles.fileTreeBtn}
                accessibilityRole="button"
                accessibilityLabel="Browse project files"
                onPress={onOpenFileTree}
              >
                <Ionicons name="folder-open-outline" size={14} color="#7DD3FC" />
                <Text style={styles.fileTreeBtnText}>@</Text>
              </Pressable>
            ) : null}
            <Text style={[styles.counter, isOverLimit ? styles.counterOverLimit : undefined]}>
              {draft.length} / {maxChars}
            </Text>
          </View>
          <View style={styles.inputFooterActions}>
            {showDraftActions ? (
              <>
                <Pressable
                  style={styles.clearDraftBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Clear draft"
                  onPress={handleClearDraft}
                >
                  <Ionicons name="close" size={16} color="#CBD5E1" />
                </Pressable>
                <Pressable
                  style={styles.inlineSendBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Send prompt"
                  onPress={handleSend}
                >
                  <Text style={styles.inlineSendText}>Send</Text>
                </Pressable>
              </>
            ) : taskRunning && !showBottomMicBar ? (
              <Pressable
                style={styles.inlineCancelBtn}
                accessibilityRole="button"
                accessibilityLabel="Cancel running task"
                onPress={onCancelTask}
              >
                <Text style={styles.inlineSendText}>Cancel</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>

      {showBottomMicBar ? (
        <View style={styles.bottomBar}>
          <View style={styles.sideSlotLeft}>
            {mode === "agent" && onOpenPlans ? (
              <View style={styles.sideActionWrap}>
                <Pressable
                  style={[
                    styles.circularPlansBtn,
                    planCount > 0 ? styles.circularPlansBtnActive : undefined,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={
                    planCount > 0
                      ? `Open conversation plans (${planCount})`
                      : "Open conversation plans"
                  }
                  onPress={onOpenPlans}
                >
                  <Ionicons
                    name="document-text-outline"
                    size={21}
                    color={planCount > 0 ? "#38BDF8" : "#CBD5E1"}
                  />
                  {planCount > 0 ? (
                    <View style={styles.plansBadge}>
                      <Text style={styles.plansBadgeText}>
                        {planCount > 9 ? "9+" : String(planCount)}
                      </Text>
                    </View>
                  ) : null}
                </Pressable>
                <Text style={styles.sideSlotLabel}>Plans</Text>
              </View>
            ) : null}
          </View>
          <View style={styles.centerMicSlot}>
            <Pressable
              style={[
                styles.circularMicBtn,
                { backgroundColor: micView.bgColor, borderColor: micView.ringColor },
                micView.disabled ? styles.disabledBtn : undefined,
              ]}
              accessibilityRole="button"
              accessibilityLabel={micView.accessibilityLabel}
              onPress={onToggleMic}
              disabled={micView.disabled}
            >
              <Ionicons name={micView.iconName} size={26} color={micView.accentColor} />
            </Pressable>
            <Text style={[styles.micStatusLabel, { color: micView.accentColor }]} numberOfLines={1}>
              {micView.label}
            </Text>
          </View>
          <View style={styles.sideSlotRight}>
            {taskRunning ? (
              <Pressable
                style={styles.cancelTaskBtn}
                accessibilityRole="button"
                accessibilityLabel="Cancel running task"
                onPress={onCancelTask}
              >
                <Text style={styles.btnText}>Cancel</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    backgroundColor: "#111827",
    borderTopColor: "#1E293B",
    borderTopWidth: 1,
    padding: 12,
    gap: 8,
  },
  errorBanner: {
    backgroundColor: "#3F1D2B",
    borderColor: "#F43F5E",
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  errorText: {
    color: "#FDA4AF",
    fontSize: 12,
  },
  noticeBanner: {
    backgroundColor: "#0F172A",
    borderColor: "#38BDF8",
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  noticeText: {
    color: "#BAE6FD",
    fontSize: 12,
  },
  chipRow: {
    gap: 6,
  },
  chip: {
    backgroundColor: "#1E293B",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  chipText: {
    color: "#7DD3FC",
    fontSize: 12,
  },
  inputBox: {
    backgroundColor: "#0B0F17",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 4,
  },
  input: {
    color: "#F8FAFC",
    fontSize: 14,
    minHeight: 44,
    maxHeight: 110,
    textAlignVertical: "top",
  },
  inputFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginTop: 4,
  },
  inputFooterLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  fileTreeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "#1E293B",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  fileTreeBtnText: {
    color: "#7DD3FC",
    fontSize: 12,
    fontWeight: "700",
  },
  inputFooterActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  clearDraftBtn: {
    backgroundColor: "#1E293B",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 6,
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  inlineSendBtn: {
    backgroundColor: "#0284C7",
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  inlineCancelBtn: {
    backgroundColor: "#B91C1C",
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  inlineSendText: {
    color: "#F8FAFC",
    fontSize: 12,
    fontWeight: "600",
  },
  counter: {
    color: "#64748B",
    fontSize: 11,
  },
  counterOverLimit: {
    color: "#FB7185",
    fontWeight: "600",
  },
  bottomBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingTop: 2,
  },
  sideSlotLeft: {
    flex: 1,
    alignItems: "flex-start",
    justifyContent: "center",
  },
  sideActionWrap: {
    alignItems: "center",
    gap: 4,
  },
  circularPlansBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#1E293B",
    borderColor: "#334155",
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  circularPlansBtnActive: {
    borderColor: "#38BDF8",
  },
  plansBadge: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: "#0284C7",
    borderColor: "#111827",
    borderWidth: 1.5,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  plansBadgeText: {
    color: "#F8FAFC",
    fontSize: 10,
    fontWeight: "700",
  },
  sideSlotLabel: {
    color: "#94A3B8",
    fontSize: 11,
    fontWeight: "600",
  },
  centerMicSlot: {
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  sideSlotRight: {
    flex: 1,
    alignItems: "flex-end",
    justifyContent: "center",
  },
  circularMicBtn: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 2.5,
    alignItems: "center",
    justifyContent: "center",
  },
  micStatusLabel: {
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.2,
  },
  cancelTaskBtn: {
    backgroundColor: "#B91C1C",
    borderRadius: 999,
    paddingVertical: 10,
    paddingHorizontal: 14,
    alignItems: "center",
  },
  disabledBtn: {
    opacity: 0.45,
  },
  btnText: {
    color: "#F8FAFC",
    fontSize: 14,
    fontWeight: "600",
  },
});
