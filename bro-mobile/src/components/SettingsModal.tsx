import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { Button, COLORS, RADII } from "./ui";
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
        <Button
          label={loading ? "Loading..." : "Refresh"}
          variant="ghost"
          size="sm"
          disabled={loading}
          onPress={onRefresh}
        />
      </View>
      {error ? <Text style={styles.quotaErrorText}>{error}</Text> : null}
      {!usage && loading ? (
        <View style={styles.quotaLoadingRow}>
          <ActivityIndicator size="small" color={COLORS.accent} />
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
          trackColor={{ false: COLORS.surfaceAlt, true: COLORS.accent }}
          thumbColor={COLORS.textPrimary}
        />
      </View>

      <View style={styles.chatRow}>
        <View style={styles.toggleCopy}>
          <Text style={styles.label}>Active Chat</Text>
          <Text style={styles.helperText} numberOfLines={1}>
            {session.activeChatLabel}
          </Text>
        </View>
        <Button
          label="Switch"
          variant="secondary"
          size="sm"
          disabled={session.taskRunning}
          onPress={() => {
            onClose();
            session.onOpenSessions();
          }}
        />
      </View>

      <QuotaSection
        usage={session.usage}
        loading={session.usageLoading}
        error={session.usageError}
        onRefresh={session.onRefreshUsage}
      />

      <Button
        label="End Session"
        variant="danger"
        fullWidth
        onPress={() => {
          onClose();
          session.onRequestEndSession();
        }}
      />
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
            <Button label="Close" variant="ghost" size="sm" disabled={busy} onPress={onClose} />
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
                <Button
                  label={showApiKey ? "Hide" : "Show"}
                  variant="secondary"
                  size="sm"
                  onPress={() => setShowApiKey((prev) => !prev)}
                />
              </View>

              <View style={styles.keyActions}>
                <Button
                  label={testingKey ? "Testing..." : "Test Key"}
                  variant="secondary"
                  flex
                  loading={testingKey}
                  disabled={busy}
                  onPress={() => void handleTestKey()}
                />
                <Button
                  label="Clear Key"
                  variant="danger"
                  flex
                  disabled={busy}
                  onPress={() => void handleClearKey()}
                />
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
                <Button
                  label={showBackupApiKey ? "Hide" : "Show"}
                  variant="secondary"
                  size="sm"
                  onPress={() => setShowBackupApiKey((prev) => !prev)}
                />
              </View>

              <View style={styles.keyActions}>
                <Button
                  label={testingBackupKey ? "Testing..." : "Test Backup"}
                  variant="secondary"
                  flex
                  loading={testingBackupKey}
                  disabled={busy}
                  onPress={() => void handleTestBackupKey()}
                />
                <Button
                  label="Clear Backup"
                  variant="danger"
                  flex
                  disabled={busy}
                  onPress={() => void handleClearBackupKey()}
                />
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
                trackColor={{ false: COLORS.surfaceAlt, true: COLORS.accent }}
                thumbColor={COLORS.textPrimary}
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
                trackColor={{ false: COLORS.surfaceAlt, true: COLORS.accent }}
                thumbColor={COLORS.textPrimary}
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
                trackColor={{ false: COLORS.surfaceAlt, true: COLORS.accent }}
                thumbColor={COLORS.textPrimary}
              />
            </View>
          </ScrollView>

          <View style={styles.footer}>
            <Button
              label="Cancel"
              variant="secondary"
              flex
              disabled={busy}
              onPress={onClose}
            />
            <Button
              label={saving ? "Saving..." : "Save Settings"}
              variant="primary"
              flex
              loading={saving}
              disabled={busy}
              onPress={() => void handleSave()}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: COLORS.backdrop,
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: RADII.lg,
    borderTopRightRadius: RADII.lg,
    borderTopColor: COLORS.surfaceAlt,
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
    color: COLORS.textPrimary,
    fontSize: 18,
    fontWeight: "700",
  },
  errorBanner: {
    backgroundColor: "#3F1D2B",
    borderColor: "#F43F5E",
    borderWidth: 1,
    borderRadius: RADII.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  errorText: {
    color: COLORS.dangerSoft,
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
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: "600",
  },
  helperText: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  input: {
    backgroundColor: COLORS.bg,
    borderColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderRadius: RADII.sm,
    color: COLORS.textPrimary,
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
  keyActions: {
    flexDirection: "row",
    gap: 8,
    marginTop: 2,
  },
  statusBanner: {
    borderRadius: RADII.sm,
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
    color: COLORS.dangerSoft,
    fontSize: 12,
  },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: COLORS.bg,
    borderColor: COLORS.surfaceAlt,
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
  sectionTitle: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  sessionCard: {
    backgroundColor: COLORS.bg,
    borderColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: 12,
    gap: 10,
  },
  sessionSubCard: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.surfaceAlt,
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
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: "600",
  },
  chatRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: COLORS.surface,
    borderColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  quotaLoadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 4,
  },
  quotaErrorText: {
    color: COLORS.dangerSoft,
    fontSize: 12,
  },
  quotaBucket: {
    gap: 6,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: COLORS.surfaceAlt,
  },
  quotaBucketTitle: {
    color: COLORS.textPrimary,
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
    color: COLORS.textSecondary,
    fontSize: 11,
  },
  quotaWindowPct: {
    fontSize: 11,
    fontWeight: "700",
  },
  quotaTrack: {
    height: 5,
    borderRadius: 3,
    backgroundColor: COLORS.bg,
    overflow: "hidden",
  },
  quotaFill: {
    height: "100%",
    borderRadius: 3,
  },
});
