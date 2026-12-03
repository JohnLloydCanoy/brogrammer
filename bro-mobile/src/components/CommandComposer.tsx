import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useVoiceRecorder } from "../hooks/useVoiceRecorder";
import {
  MAX_COMMAND_CHARS,
  replaceTrailingToken,
  suggestContextFiles,
  validateCommand,
} from "../services/validation";
import type { CommandMode } from "../types/protocol";

interface CommandComposerProps {
  mode: CommandMode;
  taskRunning: boolean;
  contextFiles?: readonly string[];
  onSend: (cleanedText: string) => void;
  onCancelTask: () => void;
}

export function CommandComposer({
  mode,
  taskRunning,
  contextFiles = [],
  onSend,
  onCancelTask,
}: CommandComposerProps) {
  const [draft, setDraft] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  const recorder = useVoiceRecorder((transcribed) => {
    setValidationError(null);
    setDraft((prev) => {
      const merged = prev.trim() ? `${prev.trimEnd()} ${transcribed}` : transcribed;
      return merged.slice(0, MAX_COMMAND_CHARS);
    });
  });

  const suggestions = useMemo(
    () => suggestContextFiles(draft, contextFiles, 5),
    [draft, contextFiles],
  );

  const activeError = validationError ?? recorder.error;
  const elapsedSec = (recorder.elapsedMs / 1000).toFixed(1);
  const maxSec = (recorder.maxMs / 1000).toFixed(0);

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
    setDraft("");
  }

  function handleMicPress() {
    if (recorder.status === "recording") {
      void recorder.stop();
    } else if (recorder.status === "idle") {
      void recorder.start();
    }
  }

  return (
    <View style={styles.wrapper}>
      {activeError ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{activeError}</Text>
        </View>
      ) : null}

      {suggestions.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
        >
          {suggestions.map((file) => (
            <Pressable
              key={file}
              style={styles.chip}
              onPress={() => setDraft((prev) => replaceTrailingToken(prev, file))}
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
          maxLength={MAX_COMMAND_CHARS}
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
            setDraft(value);
          }}
        />
        <Text style={styles.counter}>
          {draft.length} / {MAX_COMMAND_CHARS}
        </Text>
      </View>

      <View style={styles.actions}>
        <Pressable
          style={[
            styles.micBtn,
            recorder.status === "recording" ? styles.micBtnRecording : undefined,
          ]}
          onPress={handleMicPress}
          disabled={recorder.status === "loading_model" || recorder.status === "transcribing"}
        >
          <Text style={styles.btnText}>
            {recorder.status === "loading_model"
              ? "Loading Whisper..."
              : recorder.status === "recording"
                ? `Stop (${elapsedSec}s / ${maxSec}s)`
                : recorder.status === "transcribing"
                  ? "Transcribing..."
                  : "Record Voice"}
          </Text>
        </Pressable>

        {recorder.status === "recording" ? (
          <Pressable style={styles.cancelRecBtn} onPress={recorder.cancel}>
            <Text style={styles.btnText}>Discard</Text>
          </Pressable>
        ) : taskRunning ? (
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
  cancelRecBtn: {
    minWidth: 92,
    backgroundColor: "#475569",
    borderRadius: 8,
    paddingVertical: 11,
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
