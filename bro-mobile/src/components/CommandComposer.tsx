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
        <Text style={[styles.counter, isOverLimit ? styles.counterOverLimit : undefined]}>
          {draft.length} / {maxChars}
        </Text>
      </View>

      <View style={styles.actions}>
        <Pressable
          style={[styles.micBtn, micActive ? styles.micBtnRecording : undefined]}
          onPress={onToggleMic}
          disabled={!onToggleMic || voiceStatus === "loading_model"}
        >
          <Text style={styles.btnText}>
            {voiceStatus === "loading_model"
              ? "Loading Mic..."
              : micActive
                ? "Pause Mic"
                : voiceStatus === "paused"
                  ? "Resume Mic"
                  : "Start Mic"}
          </Text>
        </Pressable>

        {taskRunning ? (
          <Pressable style={styles.cancelTaskBtn} onPress={onCancelTask}>
            <Text style={styles.btnText}>Cancel</Text>
          </Pressable>
        ) : (
          <Pressable
            style={[styles.sendBtn, !draft.trim() ? styles.disabledBtn : undefined]}
            onPress={handleSend}
            disabled={!draft.trim()}
          >
            <Text style={styles.btnText}>Send</Text>
          </Pressable>
        )}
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
    gap: 8,
  },
  micBtn: {
    flex: 1,
    backgroundColor: "#1D4ED8",
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: "center",
  },
  micBtnRecording: {
    backgroundColor: "#DC2626",
  },
  sendBtn: {
    minWidth: 92,
    backgroundColor: "#0284C7",
    borderRadius: 8,
    paddingVertical: 11,
    paddingHorizontal: 18,
    alignItems: "center",
  },
  cancelTaskBtn: {
    minWidth: 92,
    backgroundColor: "#B91C1C",
    borderRadius: 8,
    paddingVertical: 11,
    paddingHorizontal: 18,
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
