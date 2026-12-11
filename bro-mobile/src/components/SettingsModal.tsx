import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { getKeyboardAvoidingConfig } from "../services/layout";
import { formatQuotaReset } from "../services/models";
import {
  DEFAULT_CONVERSATION_RETENTION_HOURS,
  DEFAULT_GEMINI_FALLBACK_MODEL_ID,
  DEFAULT_GEMINI_MODEL_ID,
  parseRetentionHoursInput,
  testGeminiApiKey,
  type AppSettings,
  type GeminiKeyTestResult,
} from "../services/settings";
import type { WsConnectionStatus } from "../services/wsClient";
import type { UsageResponse, UsageWindow } from "../types/protocol";

export interface SettingsDrawerSessionContext {
  hostAddress: string;
  connectionStatus: WsConnectionStatus;
  statusColor: string;
  speakerMuted: boolean;
  onToggleSpeaker: () => void;
  usage: UsageResponse | null;
  usageLoading: boolean;
  usageError: string | null;
  onRefreshUsage: () => void;
  activeChatLabel: string;
  onOpenSessions: () => void;
  onRequestEndSession: () => void;
  taskRunning: boolean;
}

interface SettingsModalProps {
  visible: boolean;
  settings: AppSettings;
  loadError?: string | null;
  pairedSession?: SettingsDrawerSessionContext;
  onSave: (next: AppSettings) => Promise<void>;
  onClearApiKey: () => Promise<void>;
  onClearBackupApiKey: () => Promise<void>;
  onClose: () => void;
}

function quotaBarColor(percent: number): string {
  if (percent < 10) {
    return "#FB7185";
  }
  if (percent < 25) {
    return "#FBBF24";
  }
  return "#34D399";
}

function QuotaWindowRow({ label, win }: { label: string; win: UsageWindow | null }) {
  if (!win) {
    return null;
  }
  const color = quotaBarColor(win.remaining_percent);
  return (
    <View style={styles.quotaWindowBlock}>
      <View style={styles.quotaWindowHeader}>
        <Text style={styles.quotaWindowLabel}>{label}</Text>
        <Text style={[styles.quotaWindowPct, { color }]}>{win.remaining_percent}%</Text>
      </View>
      <View style={styles.quotaTrack}>
        <View
          style={[
            styles.quotaFill,
            {
              width: `${Math.max(0, Math.min(100, win.remaining_percent))}%`,
              backgroundColor: color,
            },
          ]}
        />
      </View>
      <Text style={styles.helperText}>
        {formatQuotaReset(win.reset_at, win.remaining_percent)}
      </Text>
    </View>
  );
}

function QuotaSection({
  usage,
  loading,
  error,
  onRefresh,
}: {
  usage: UsageResponse | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}) {
  return (
    <View style={styles.sessionSubCard}>
      <View style={styles.labelRow}>
        <Text style={styles.label}>Account Quota</Text>
        <Pressable onPress={onRefresh} disabled={loading}>
          <Text style={styles.inlineLinkText}>{loading ? "Loading..." : "Refresh"}</Text>
        </Pressable>
      </View>
      {error ? <Text style={styles.quotaErrorText}>{error}</Text> : null}
      {!usage && loading ? (
        <View style={styles.quotaLoadingRow}>
          <ActivityIndicator size="small" color="#38BDF8" />
          <Text style={styles.helperText}>Checking agy quota...</Text>
        </View>
      ) : !usage || usage.buckets.length === 0 ? (
        <Text style={styles.helperText}>No quota details available yet.</Text>
      ) : (
        usage.buckets.map((bucket) => (
          <View key={bucket.group} style={styles.quotaBucket}>
            <Text style={styles.quotaBucketTitle}>{bucket.group}</Text>
            <QuotaWindowRow label="5-Hour Remaining" win={bucket.five_hour} />
            <QuotaWindowRow label="Weekly Remaining" win={bucket.weekly} />
          </View>
        ))
      )}
    </View>
  );
}

function PairedSessionSection({
  session,
  onClose,
}: {
  session: SettingsDrawerSessionContext;
  onClose: () => void;
}) {
  return (
    <View style={styles.sessionCard}>
      <Text style={styles.sectionTitle}>Active Session</Text>

      <View style={styles.connectionRow}>
        <View style={[styles.statusDot, { backgroundColor: session.statusColor }]} />
        <Text style={styles.connectionText} numberOfLines={1}>
          {session.connectionStatus.toUpperCase()} • {session.hostAddress}
        </Text>
      </View>

      <View style={styles.toggleRow}>
        <View style={styles.toggleCopy}>
          <Text style={styles.label}>{session.speakerMuted ? "Speaker Muted" : "Speaker On"}</Text>
          <Text style={styles.helperText}>Toggle spoken voice feedback and reply readback.</Text>
        </View>
        <Switch
          value={!session.speakerMuted}
          onValueChange={session.onToggleSpeaker}
          trackColor={{ false: "#334155", true: "#0284C7" }}
          thumbColor="#F8FAFC"
        />
      </View>

      <View style={styles.chatRow}>
        <View style={styles.toggleCopy}>
          <Text style={styles.label}>Active Chat</Text>
          <Text style={styles.helperText} numberOfLines={1}>
            {session.activeChatLabel}
          </Text>
        </View>
        <Pressable
          style={[styles.switchChatBtn, session.taskRunning ? styles.disabledBtn : undefined]}
          onPress={() => {
            onClose();
            session.onOpenSessions();
          }}
          disabled={session.taskRunning}
        >
          <Text style={styles.switchChatText}>Switch</Text>
        </Pressable>
      </View>

      <QuotaSection
        usage={session.usage}
        loading={session.usageLoading}
        error={session.usageError}
        onRefresh={session.onRefreshUsage}
      />

      <Pressable
        style={styles.endSessionDrawerBtn}
        onPress={() => {
          onClose();
          session.onRequestEndSession();
        }}
      >
        <Text style={styles.endSessionDrawerText}>End Session</Text>
      </Pressable>
    </View>
  );
}

export function SettingsModal({
  visible,
  settings,
  loadError = null,
  pairedSession,
  onSave,
  onClearApiKey,
  onClearBackupApiKey,
  onClose,
}: SettingsModalProps) {
  const [displayName, setDisplayName] = useState(settings.displayName);
  const [geminiModelId, setGeminiModelId] = useState(settings.geminiModelId);
  const [geminiFallbackModelId, setGeminiFallbackModelId] = useState(
    settings.geminiFallbackModelId,
  );
  const [geminiApiKey, setGeminiApiKey] = useState(settings.geminiApiKey);
  const [geminiBackupApiKey, setGeminiBackupApiKey] = useState(settings.geminiBackupApiKey);
  const [autoListen, setAutoListen] = useState(settings.autoListen);
  const [spokenReadback, setSpokenReadback] = useState(settings.spokenReadback);
  const [autoReviseBeforeSend, setAutoReviseBeforeSend] = useState(
    settings.autoReviseBeforeSend,
  );
  const [retentionInput, setRetentionInput] = useState(
    String(settings.conversationRetentionHours),
  );
  const [showApiKey, setShowApiKey] = useState(false);
  const [showBackupApiKey, setShowBackupApiKey] = useState(false);
  const [testingKey, setTestingKey] = useState(false);
  const [testingBackupKey, setTestingBackupKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [keyStatus, setKeyStatus] = useState<GeminiKeyTestResult | null>(null);
  const [backupKeyStatus, setBackupKeyStatus] = useState<GeminiKeyTestResult | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) {
      return;
    }
    setDisplayName(settings.displayName);
    setGeminiModelId(settings.geminiModelId);
    setGeminiFallbackModelId(settings.geminiFallbackModelId);
    setGeminiApiKey(settings.geminiApiKey);
    setGeminiBackupApiKey(settings.geminiBackupApiKey);
    setAutoListen(settings.autoListen);
    setSpokenReadback(settings.spokenReadback);
    setAutoReviseBeforeSend(settings.autoReviseBeforeSend);
    setRetentionInput(String(settings.conversationRetentionHours));
    setShowApiKey(false);
    setShowBackupApiKey(false);
    setKeyStatus(null);
    setBackupKeyStatus(null);
    setSaveError(null);
  }, [visible, settings]);

  const keyboardConfig = getKeyboardAvoidingConfig(Platform.OS);
  const busy = saving || testingKey || testingBackupKey;

  async function handleTestKey() {
    setTestingKey(true);
    setKeyStatus(null);
    try {
      const result = await testGeminiApiKey(geminiApiKey, geminiModelId);
      setKeyStatus(result);
    } finally {
      setTestingKey(false);
    }
  }

  async function handleTestBackupKey() {
    setTestingBackupKey(true);
    setBackupKeyStatus(null);
    try {
      const result = await testGeminiApiKey(geminiBackupApiKey, geminiModelId);
      setBackupKeyStatus(result);
    } finally {
      setTestingBackupKey(false);
    }
  }

  async function handleClearKey() {
    setSaving(true);
    setSaveError(null);
    setKeyStatus(null);
    try {
      await onClearApiKey();
      setGeminiApiKey("");
      setKeyStatus({ ok: true, message: "Stored Gemini API key cleared." });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Could not clear Gemini API key.");
    } finally {
      setSaving(false);
    }
  }

  async function handleClearBackupKey() {
    setSaving(true);
    setSaveError(null);
    setBackupKeyStatus(null);
    try {
      await onClearBackupApiKey();
      setGeminiBackupApiKey("");
      setBackupKeyStatus({ ok: true, message: "Stored Backup Gemini API key cleared." });
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : "Could not clear Backup Gemini API key.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleSave() {
    const retention = parseRetentionHoursInput(retentionInput);
    if (!retention.ok) {
      setSaveError(retention.error);
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      await onSave({
        displayName,
        geminiApiKey,
        geminiBackupApiKey,
        geminiModelId,
        geminiFallbackModelId,
        autoListen,
        spokenReadback,
        autoReviseBeforeSend,
        conversationRetentionHours: retention.hours,
      });
      onClose();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Could not save settings.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={keyboardConfig.behavior}
        keyboardVerticalOffset={keyboardConfig.keyboardVerticalOffset}
      >
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>{pairedSession ? "Menu & Settings" : "Settings"}</Text>
            <Pressable onPress={onClose} style={styles.closeBtn} disabled={busy}>
              <Text style={styles.closeText}>Close</Text>
            </Pressable>
          </View>

          {loadError ? (
            <View style={styles.errorBanner}>
              <Text style={styles.errorText}>{loadError}</Text>
            </View>
          ) : null}

          {saveError ? (
            <View style={styles.errorBanner}>
              <Text style={styles.errorText}>{saveError}</Text>
            </View>
          ) : null}

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {pairedSession ? (
              <PairedSessionSection session={pairedSession} onClose={onClose} />
            ) : null}

            {pairedSession ? <Text style={styles.sectionTitle}>App Settings</Text> : null}

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Display Name / Nickname</Text>
              <TextInput
                style={styles.input}
                placeholder="Optional (e.g. Alex)"
                placeholderTextColor="#64748B"
                value={displayName}
                onChangeText={setDisplayName}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Gemini Flash-Lite Model ID</Text>
              <TextInput
                style={styles.input}
                placeholder={DEFAULT_GEMINI_MODEL_ID}
                placeholderTextColor="#64748B"
                autoCapitalize="none"
                autoCorrect={false}
                value={geminiModelId}
                onChangeText={setGeminiModelId}
              />
              <Text style={styles.helperText}>Default: {DEFAULT_GEMINI_MODEL_ID}</Text>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Fallback Gemini Model ID</Text>
              <TextInput
                style={styles.input}
                placeholder={DEFAULT_GEMINI_FALLBACK_MODEL_ID}
                placeholderTextColor="#64748B"
                autoCapitalize="none"
                autoCorrect={false}
                value={geminiFallbackModelId}
                onChangeText={setGeminiFallbackModelId}
              />
              <Text style={styles.helperText}>
                Used automatically on 429/503. Default: {DEFAULT_GEMINI_FALLBACK_MODEL_ID}
              </Text>
            </View>

            <View style={styles.fieldGroup}>
              <View style={styles.labelRow}>
                <Text style={styles.label}>Gemini API Key</Text>
                <Text style={styles.helperText}>
                  {geminiApiKey.trim() ? "Key entered" : "Not configured"}
                </Text>
              </View>
              <View style={styles.keyRow}>
                <TextInput
                  style={[styles.input, styles.keyInput]}
                  placeholder="AIza..."
                  placeholderTextColor="#64748B"
                  autoCapitalize="none"
                  autoCorrect={false}
                  secureTextEntry={!showApiKey}
                  value={geminiApiKey}
                  onChangeText={(value) => {
                    setKeyStatus(null);
                    setGeminiApiKey(value);
                  }}
                />
                <Pressable
                  style={styles.revealBtn}
                  onPress={() => setShowApiKey((prev) => !prev)}
                >
                  <Text style={styles.revealBtnText}>{showApiKey ? "Hide" : "Show"}</Text>
                </Pressable>
              </View>

              <View style={styles.keyActions}>
                <Pressable
                  style={[styles.actionBtn, styles.testBtn, busy ? styles.disabledBtn : undefined]}
                  onPress={() => void handleTestKey()}
                  disabled={busy}
                >
                  <Text style={styles.actionBtnText}>
                    {testingKey ? "Testing..." : "Test Key"}
                  </Text>
                </Pressable>
                <Pressable
                  style={[
                    styles.actionBtn,
                    styles.clearBtn,
                    busy ? styles.disabledBtn : undefined,
                  ]}
                  onPress={() => void handleClearKey()}
                  disabled={busy}
                >
                  <Text style={styles.clearBtnText}>Clear Key</Text>
                </Pressable>
              </View>

              {keyStatus ? (
                <View
                  style={[
                    styles.statusBanner,
                    keyStatus.ok ? styles.statusOk : styles.statusFail,
                  ]}
                >
                  <Text
                    style={keyStatus.ok ? styles.statusOkText : styles.statusFailText}
                  >
                    {keyStatus.message}
                  </Text>
                </View>
              ) : null}
            </View>

            <View style={styles.fieldGroup}>
              <View style={styles.labelRow}>
                <Text style={styles.label}>Backup Gemini API Key (Optional)</Text>
                <Text style={styles.helperText}>
                  {geminiBackupApiKey.trim() ? "Backup entered" : "Not configured"}
                </Text>
              </View>
              <View style={styles.keyRow}>
                <TextInput
                  style={[styles.input, styles.keyInput]}
                  placeholder="AIza... (optional failover key)"
                  placeholderTextColor="#64748B"
                  autoCapitalize="none"
                  autoCorrect={false}
                  secureTextEntry={!showBackupApiKey}
                  value={geminiBackupApiKey}
                  onChangeText={(value) => {
                    setBackupKeyStatus(null);
                    setGeminiBackupApiKey(value);
                  }}
                />
                <Pressable
                  style={styles.revealBtn}
                  onPress={() => setShowBackupApiKey((prev) => !prev)}
                >
                  <Text style={styles.revealBtnText}>{showBackupApiKey ? "Hide" : "Show"}</Text>
                </Pressable>
              </View>

              <View style={styles.keyActions}>
                <Pressable
                  style={[styles.actionBtn, styles.testBtn, busy ? styles.disabledBtn : undefined]}
                  onPress={() => void handleTestBackupKey()}
                  disabled={busy}
                >
                  <Text style={styles.actionBtnText}>
                    {testingBackupKey ? "Testing..." : "Test Backup"}
                  </Text>
                </Pressable>
                <Pressable
                  style={[
                    styles.actionBtn,
                    styles.clearBtn,
                    busy ? styles.disabledBtn : undefined,
                  ]}
                  onPress={() => void handleClearBackupKey()}
                  disabled={busy}
                >
                  <Text style={styles.clearBtnText}>Clear Backup</Text>
                </Pressable>
              </View>

              {backupKeyStatus ? (
                <View
                  style={[
                    styles.statusBanner,
                    backupKeyStatus.ok ? styles.statusOk : styles.statusFail,
                  ]}
                >
                  <Text
                    style={backupKeyStatus.ok ? styles.statusOkText : styles.statusFailText}
                  >
                    {backupKeyStatus.message}
                  </Text>
                </View>
              ) : null}
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Conversation Auto-Delete (hours)</Text>
              <TextInput
                style={styles.input}
                placeholder={String(DEFAULT_CONVERSATION_RETENTION_HOURS)}
                placeholderTextColor="#64748B"
                keyboardType="number-pad"
                value={retentionInput}
                onChangeText={setRetentionInput}
              />
              <Text style={styles.helperText}>
                Default: {DEFAULT_CONVERSATION_RETENTION_HOURS}h (0 disables auto-delete). Deletes
                chats idle longer than this.
              </Text>
            </View>

            <View style={styles.toggleRow}>
              <View style={styles.toggleCopy}>
                <Text style={styles.label}>Auto-Listen after Pairing</Text>
                <Text style={styles.helperText}>
                  Start hands-free listening automatically when paired.
                </Text>
              </View>
              <Switch
                value={autoListen}
                onValueChange={setAutoListen}
                trackColor={{ false: "#334155", true: "#0284C7" }}
                thumbColor="#F8FAFC"
              />
            </View>

            <View style={styles.toggleRow}>
              <View style={styles.toggleCopy}>
                <Text style={styles.label}>Spoken Reply Readback</Text>
                <Text style={styles.helperText}>
                  Summarize CLI replies and read them aloud.
                </Text>
              </View>
              <Switch
                value={spokenReadback}
                onValueChange={setSpokenReadback}
                trackColor={{ false: "#334155", true: "#0284C7" }}
                thumbColor="#F8FAFC"
              />
            </View>

            <View style={styles.toggleRow}>
              <View style={styles.toggleCopy}>
                <Text style={styles.label}>Auto-Revise Voice Prompts</Text>
                <Text style={styles.helperText}>
                  Clean Agent dictation and filter Shell chatter via Gemini Flash-Lite.
                </Text>
              </View>
              <Switch
                value={autoReviseBeforeSend}
                onValueChange={setAutoReviseBeforeSend}
                trackColor={{ false: "#334155", true: "#0284C7" }}
                thumbColor="#F8FAFC"
              />
            </View>
          </ScrollView>

          <View style={styles.footer}>
            <Pressable
              style={[styles.footerBtn, styles.cancelBtn]}
              onPress={onClose}
              disabled={busy}
            >
              <Text style={styles.footerBtnText}>Cancel</Text>
            </Pressable>
            <Pressable
              style={[
                styles.footerBtn,
                styles.saveBtn,
                busy ? styles.disabledBtn : undefined,
              ]}
              onPress={() => void handleSave()}
              disabled={busy}
            >
              <Text style={styles.footerBtnText}>{saving ? "Saving..." : "Save Settings"}</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.72)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: "#111827",
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderTopColor: "#1E293B",
    borderTopWidth: 1,
    maxHeight: "88%",
    padding: 16,
    gap: 12,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: {
    color: "#F8FAFC",
    fontSize: 18,
    fontWeight: "700",
  },
  closeBtn: {
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  closeText: {
    color: "#94A3B8",
    fontSize: 13,
    fontWeight: "600",
  },
  errorBanner: {
    backgroundColor: "#3F1D2B",
    borderColor: "#F43F5E",
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  errorText: {
    color: "#FDA4AF",
    fontSize: 12,
  },
  scroll: {
    flexGrow: 0,
  },
  scrollContent: {
    gap: 14,
    paddingBottom: 8,
  },
  fieldGroup: {
    gap: 6,
  },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  label: {
    color: "#E2E8F0",
    fontSize: 13,
    fontWeight: "600",
  },
  helperText: {
    color: "#64748B",
    fontSize: 11,
  },
  input: {
    backgroundColor: "#0B0F17",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 8,
    color: "#F8FAFC",
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  keyRow: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
  },
  keyInput: {
    flex: 1,
  },
  revealBtn: {
    backgroundColor: "#1E293B",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  revealBtnText: {
    color: "#CBD5E1",
    fontSize: 12,
    fontWeight: "600",
  },
  keyActions: {
    flexDirection: "row",
    gap: 8,
    marginTop: 2,
  },
  actionBtn: {
    flex: 1,
    borderRadius: 8,
    paddingVertical: 9,
    alignItems: "center",
    borderWidth: 1,
  },
  testBtn: {
    backgroundColor: "#0F172A",
    borderColor: "#0284C7",
  },
  clearBtn: {
    backgroundColor: "#1E293B",
    borderColor: "#475569",
  },
  actionBtnText: {
    color: "#38BDF8",
    fontSize: 13,
    fontWeight: "600",
  },
  clearBtnText: {
    color: "#FCA5A5",
    fontSize: 13,
    fontWeight: "600",
  },
  statusBanner: {
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  statusOk: {
    backgroundColor: "#052E16",
    borderColor: "#16A34A",
  },
  statusFail: {
    backgroundColor: "#3F1D2B",
    borderColor: "#F43F5E",
  },
  statusOkText: {
    color: "#86EFAC",
    fontSize: 12,
  },
  statusFailText: {
    color: "#FDA4AF",
    fontSize: 12,
  },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#0B0F17",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 12,
  },
  toggleCopy: {
    flex: 1,
    gap: 2,
  },
  footer: {
    flexDirection: "row",
    gap: 10,
    paddingTop: 4,
  },
  footerBtn: {
    flex: 1,
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: "center",
  },
  cancelBtn: {
    backgroundColor: "#334155",
  },
  saveBtn: {
    backgroundColor: "#0284C7",
  },
  footerBtnText: {
    color: "#F8FAFC",
    fontSize: 14,
    fontWeight: "700",
  },
  disabledBtn: {
    opacity: 0.5,
  },
  sectionTitle: {
    color: "#94A3B8",
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  sessionCard: {
    backgroundColor: "#0F172A",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  sessionSubCard: {
    backgroundColor: "#0B0F17",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    gap: 8,
  },
  connectionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  connectionText: {
    flex: 1,
    color: "#E2E8F0",
    fontSize: 12,
    fontWeight: "600",
  },
  chatRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#0B0F17",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  switchChatBtn: {
    backgroundColor: "#1E293B",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  switchChatText: {
    color: "#38BDF8",
    fontSize: 12,
    fontWeight: "600",
  },
  inlineLinkText: {
    color: "#38BDF8",
    fontSize: 12,
    fontWeight: "600",
  },
  quotaLoadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 4,
  },
  quotaErrorText: {
    color: "#FDA4AF",
    fontSize: 12,
  },
  quotaBucket: {
    gap: 6,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: "#1E293B",
  },
  quotaBucketTitle: {
    color: "#E2E8F0",
    fontSize: 12,
    fontWeight: "700",
  },
  quotaWindowBlock: {
    gap: 4,
  },
  quotaWindowHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  quotaWindowLabel: {
    color: "#CBD5E1",
    fontSize: 11,
  },
  quotaWindowPct: {
    fontSize: 11,
    fontWeight: "700",
  },
  quotaTrack: {
    height: 5,
    borderRadius: 3,
    backgroundColor: "#1E293B",
    overflow: "hidden",
  },
  quotaFill: {
    height: "100%",
    borderRadius: 3,
  },
  endSessionDrawerBtn: {
    backgroundColor: "#450A0A",
    borderColor: "#991B1B",
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: "center",
  },
  endSessionDrawerText: {
    color: "#FECACA",
    fontSize: 13,
    fontWeight: "700",
  },
});
