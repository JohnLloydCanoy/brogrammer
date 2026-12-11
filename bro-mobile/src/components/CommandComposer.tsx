import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import {
  getMaxCommandChars,
  replaceTrailingToken,
  suggestContextFiles,
  validateCommand,
} from "../services/validation";
import type { RecorderStatus } from "../services/voiceLifecycle";
import type { CommandMode } from "../types/protocol";

interface CommandComposerProps {
  mode: CommandMode;
  taskRunning: boolean;
  draft: string;
  onDraftChange: (next: string) => void;
  contextFiles?: readonly string[];
  bottomInset?: number;
  voiceStatus?: RecorderStatus;
  voiceError?: string | null;
  voiceNotice?: string | null;
  keyboardVisible?: boolean;
  onToggleMic?: () => void;
  onSend: (cleanedText: string) => void;
  onCancelTask: () => void;
}

export function CommandComposer({
  mode,
  taskRunning,
  draft,
  onDraftChange,
  contextFiles = [],
  bottomInset = 0,
  voiceStatus = "idle",
  voiceError = null,
  voiceNotice = null,
  keyboardVisible = false,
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
  const micActive =
    voiceStatus === "listening" || voiceStatus === "recording" || voiceStatus === "transcribing";
  const micAccessibilityLabel =
    voiceStatus === "loading_model"
      ? "Loading Mic"
      : micActive
        ? "Pause Mic"
        : voiceStatus === "paused"
          ? "Resume Mic"
          : "Start Mic";
  const micShortLabel =
    voiceStatus === "loading_model"
      ? "..."
      : micActive
        ? "Pause"
        : voiceStatus === "paused"
          ? "Resume"
          : "Mic";

  function handleSend() {
    if (taskRunning) {
      return;
    }
    const result = validateCommand(draft, mode);
    if (!result.valid) {
      setValidationError(result.error ?? "Invalid input.");
      return;
    }
    setValidationError(null);
    onSend(result.cleaned);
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
          {keyboardVisible && !taskRunning ? (
            <Pressable
              style={[styles.inlineSendBtn, !draft.trim() ? styles.disabledBtn : undefined]}
              onPress={handleSend}
              disabled={!draft.trim()}
            >
              <Text style={styles.inlineSendText}>Send</Text>
            </Pressable>
          ) : null}
          <Text style={[styles.counter, isOverLimit ? styles.counterOverLimit : undefined]}>
            {draft.length} / {maxChars}
          </Text>
        </View>
      </View>

      <View style={styles.actions}>
        <Pressable
          style={[
            styles.circularMicBtn,
            micActive ? styles.circularMicBtnActive : undefined,
            !onToggleMic || voiceStatus === "loading_model" ? styles.disabledBtn : undefined,
          ]}
          accessibilityRole="button"
          accessibilityLabel={micAccessibilityLabel}
          onPress={onToggleMic}
          disabled={!onToggleMic || voiceStatus === "loading_model"}
        >
          <Text style={styles.circularMicText}>{micShortLabel}</Text>
        </Pressable>

        {taskRunning ? (
          <Pressable style={styles.cancelTaskBtn} onPress={onCancelTask}>
            <Text style={styles.btnText}>Cancel Task</Text>
          </Pressable>
        ) : null}
      </View>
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
    justifyContent: "flex-end",
    gap: 10,
    marginTop: 4,
  },
  inlineSendBtn: {
    backgroundColor: "#0284C7",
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
    textAlign: "right",
  },
  counterOverLimit: {
    color: "#FB7185",
    fontWeight: "600",
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
  },
  circularMicBtn: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "#1D4ED8",
    borderColor: "#60A5FA",
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  circularMicBtnActive: {
    backgroundColor: "#DC2626",
    borderColor: "#FCA5A5",
  },
  circularMicText: {
    color: "#F8FAFC",
    fontSize: 13,
    fontWeight: "700",
  },
  cancelTaskBtn: {
    backgroundColor: "#B91C1C",
    borderRadius: 999,
    paddingVertical: 10,
    paddingHorizontal: 16,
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
