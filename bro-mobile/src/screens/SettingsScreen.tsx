import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { Button, ModalSheet } from "../components/ui";
import { COLORS, COMMON_UI, RADII } from "../theme";
import type { WsConnectionStatus } from "../hooks/useBrogrammerSession";
import { formatQuotaReset } from "../services/models";
import {
  DEFAULT_CONVERSATION_RETENTION_HOURS,
  DEFAULT_GEMINI_FALLBACK_MODEL_ID,
  DEFAULT_GEMINI_MODEL_ID,
  parseRetentionHoursInput,
  type AppSettings,
  type GeminiKeyTestResult,
} from "../services/settings";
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

export interface SettingsScreenProps {
  visible: boolean;
  settings: AppSettings;
  loadError?: string | null;
  pairedSession?: SettingsDrawerSessionContext;
  onSave: (next: AppSettings) => Promise<void>;
  onTestApiKey: (apiKey: string, modelId?: string) => Promise<GeminiKeyTestResult>;
  onClearApiKey: () => Promise<void>;
  onClearBackupApiKey: () => Promise<void>;
  onClose: () => void;
}

function quotaBarColor(percent: number): string {
  if (percent < 10) {
    return COLORS.dangerLight;
  }
  if (percent < 25) {
    return COLORS.warningBright;
  }
  return COLORS.success;
}

function QuotaWindowRow({ label, win }: { label: string; win: UsageWindow | null }) {
  if (!win) {
    return null;
  }
  const pct = Math.max(0, Math.min(100, Math.round(win.remaining_percent)));
  const reset = formatQuotaReset(win.reset_at);
  return (
    <View style={styles.quotaWindowBlock}>
      <View style={styles.quotaWindowHeader}>
        <Text style={styles.quotaWindowLabel}>
          {label}
          {reset ? ` (${reset})` : ""}
        </Text>
        <Text style={[styles.quotaWindowPct, { color: quotaBarColor(pct) }]}>{pct}%</Text>
      </View>
      <View style={styles.quotaTrack}>
        <View
          style={[
            styles.quotaFill,
            { width: `${pct}%`, backgroundColor: quotaBarColor(pct) },
          ]}
        />
      </View>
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

function ApiKeyField({
  label,
  enteredLabel,
  placeholder,
  value,
  showValue,
  testing,
  testLabel,
  clearLabel,
  busy,
  status,
  onChangeText,
  onToggleShow,
  onTest,
  onClear,
}: {
  label: string;
  enteredLabel: string;
  placeholder: string;
  value: string;
  showValue: boolean;
  testing: boolean;
  testLabel: string;
  clearLabel: string;
  busy: boolean;
  status: GeminiKeyTestResult | null;
  onChangeText: (value: string) => void;
  onToggleShow: () => void;
  onTest: () => void;
  onClear: () => void;
}) {
  return (
    <View style={styles.fieldGroup}>
      <View style={styles.labelRow}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.helperText}>
          {value.trim() ? enteredLabel : "Not configured"}
        </Text>
      </View>
      <View style={styles.keyRow}>
        <TextInput
          style={[styles.input, styles.keyInput]}
          placeholder={placeholder}
          placeholderTextColor={COLORS.textSubtle}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry={!showValue}
          value={value}
          onChangeText={onChangeText}
        />
        <Button
          label={showValue ? "Hide" : "Show"}
          variant="secondary"
          size="sm"
          onPress={onToggleShow}
        />
      </View>

      <View style={styles.keyActions}>
        <Button
          label={testing ? "Testing..." : testLabel}
          variant="secondary"
          flex
          loading={testing}
          disabled={busy}
          onPress={onTest}
        />
        <Button
          label={clearLabel}
          variant="danger"
          flex
          disabled={busy}
          onPress={onClear}
        />
      </View>

      {status ? (
        <View
          style={[
            styles.statusBanner,
            status.ok ? styles.statusOk : styles.statusFail,
          ]}
        >
          <Text style={status.ok ? styles.statusOkText : styles.statusFailText}>
            {status.message}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export function SettingsScreen({
  visible,
  settings,
  loadError = null,
  pairedSession,
  onSave,
  onTestApiKey,
  onClearApiKey,
  onClearBackupApiKey,
  onClose,
}: SettingsScreenProps) {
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

  const busy = saving || testingKey || testingBackupKey;

  async function handleTestKey() {
    setTestingKey(true);
    setKeyStatus(null);
    try {
      const result = await onTestApiKey(geminiApiKey, geminiModelId);
      setKeyStatus(result);
    } finally {
      setTestingKey(false);
    }
  }

  async function handleTestBackupKey() {
    setTestingBackupKey(true);
    setBackupKeyStatus(null);
    try {
      const result = await onTestApiKey(geminiBackupApiKey, geminiModelId);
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
    <ModalSheet
      visible={visible}
      variant="sheet"
      animationType="slide"
      avoidKeyboard
      title={pairedSession ? "Menu & Settings" : "Settings"}
      maxHeight="88%"
      contentStyle={styles.sheetPadding}
      showCloseButton
      closeDisabled={busy}
      onClose={onClose}
    >
      {loadError ? (
        <View style={COMMON_UI.errorBanner}>
          <Text style={COMMON_UI.errorText}>{loadError}</Text>
        </View>
      ) : null}

      {saveError ? (
        <View style={COMMON_UI.errorBanner}>
          <Text style={COMMON_UI.errorText}>{saveError}</Text>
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

        {pairedSession ? <Text style={COMMON_UI.sectionTitle}>App Settings</Text> : null}

        <View style={styles.fieldGroup}>
          <Text style={COMMON_UI.fieldLabel}>Display Name / Nickname</Text>
          <TextInput
            style={COMMON_UI.input}
            placeholder="Optional (e.g. Alex)"
            placeholderTextColor={COLORS.textSubtle}
            value={displayName}
            onChangeText={setDisplayName}
          />
        </View>

        <View style={styles.fieldGroup}>
          <Text style={COMMON_UI.fieldLabel}>Gemini Flash-Lite Model ID</Text>
          <TextInput
            style={COMMON_UI.input}
            placeholder={DEFAULT_GEMINI_MODEL_ID}
            placeholderTextColor={COLORS.textSubtle}
            autoCapitalize="none"
            autoCorrect={false}
            value={geminiModelId}
            onChangeText={setGeminiModelId}
          />
          <Text style={COMMON_UI.helperText}>Default: {DEFAULT_GEMINI_MODEL_ID}</Text>
        </View>

        <View style={styles.fieldGroup}>
          <Text style={COMMON_UI.fieldLabel}>Fallback Gemini Model ID</Text>
          <TextInput
            style={COMMON_UI.input}
            placeholder={DEFAULT_GEMINI_FALLBACK_MODEL_ID}
            placeholderTextColor={COLORS.textSubtle}
            autoCapitalize="none"
            autoCorrect={false}
            value={geminiFallbackModelId}
            onChangeText={setGeminiFallbackModelId}
          />
          <Text style={COMMON_UI.helperText}>
            Used automatically on 429/503. Default: {DEFAULT_GEMINI_FALLBACK_MODEL_ID}
          </Text>
        </View>

        <ApiKeyField
          label="Gemini API Key"
          enteredLabel="Key entered"
          placeholder="AIza..."
          value={geminiApiKey}
          showValue={showApiKey}
          testing={testingKey}
          testLabel="Test Key"
          clearLabel="Clear Key"
          busy={busy}
          status={keyStatus}
          onChangeText={(value) => {
            setKeyStatus(null);
            setGeminiApiKey(value);
          }}
          onToggleShow={() => setShowApiKey((prev) => !prev)}
          onTest={() => void handleTestKey()}
          onClear={() => void handleClearKey()}
        />

        <ApiKeyField
          label="Backup Gemini API Key (Optional)"
          enteredLabel="Backup entered"
          placeholder="AIza... (optional failover key)"
          value={geminiBackupApiKey}
          showValue={showBackupApiKey}
          testing={testingBackupKey}
          testLabel="Test Backup"
          clearLabel="Clear Backup"
          busy={busy}
          status={backupKeyStatus}
          onChangeText={(value) => {
            setBackupKeyStatus(null);
            setGeminiBackupApiKey(value);
          }}
          onToggleShow={() => setShowBackupApiKey((prev) => !prev)}
          onTest={() => void handleTestBackupKey()}
          onClear={() => void handleClearBackupKey()}
        />

        <View style={styles.fieldGroup}>
          <Text style={COMMON_UI.fieldLabel}>Conversation Auto-Delete (hours)</Text>
          <TextInput
            style={COMMON_UI.input}
            placeholder={String(DEFAULT_CONVERSATION_RETENTION_HOURS)}
            placeholderTextColor={COLORS.textSubtle}
            keyboardType="number-pad"
            value={retentionInput}
            onChangeText={setRetentionInput}
          />
          <Text style={COMMON_UI.helperText}>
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
    </ModalSheet>
  );
}

const styles = StyleSheet.create({
  sheetPadding: {
    gap: 12,
  },
  errorBanner: {
    backgroundColor: COLORS.dangerBg,
    borderColor: COLORS.dangerBorder,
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
    backgroundColor: COLORS.successBgDark,
    borderColor: COLORS.successAlt,
  },
  statusFail: {
    backgroundColor: COLORS.dangerBg,
    borderColor: COLORS.dangerBorder,
  },
  statusOkText: {
    color: COLORS.successText,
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
