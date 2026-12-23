import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { Button, ModalSheet } from "../components/ui";
import { SURFACE_THEMES } from "../constants/surfaceThemes";
import type { WsConnectionStatus } from "../hooks/useBrogrammerSession";
import type { UseLocalModelManagerResult } from "../hooks/useLocalModelManager";
import { LOCAL_LLM_UNAVAILABLE_MESSAGE } from "../services/speech/localLlm";
import { formatQuotaReset } from "../services/session/models";
import {
  DEFAULT_CONVERSATION_RETENTION_HOURS,
  parseRetentionHoursInput,
  type AppSettings,
} from "../services/core/settings";
import { COLORS, COMMON_UI, RADII } from "../theme";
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
  onRequestEndSession: () => void;
  taskRunning: boolean;
}

export interface SettingsScreenProps {
  visible: boolean;
  settings: AppSettings;
  localModels: UseLocalModelManagerResult;
  loadError?: string | null;
  pairedSession?: SettingsDrawerSessionContext;
  savedConversationCount?: number;
  onClearSavedHistory?: () => Promise<void> | void;
  onSave: (next: AppSettings) => Promise<void>;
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

function ToggleRow({
  label,
  helper,
  value,
  onValueChange,
}: {
  label: string;
  helper: string;
  value: boolean;
  onValueChange: (next: boolean) => void;
}) {
  return (
    <View style={styles.toggleRow}>
      <View style={styles.toggleCopy}>
        <Text style={COMMON_UI.fieldLabel}>{label}</Text>
        <Text style={COMMON_UI.helperText}>{helper}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: COLORS.surfaceAlt, true: COLORS.accent }}
        thumbColor={COLORS.textPrimary}
      />
    </View>
  );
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
        <View style={[styles.quotaFill, { width: `${pct}%`, backgroundColor: quotaBarColor(pct) }]} />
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
        <Text style={COMMON_UI.fieldLabel}>Account Quota</Text>
        <Button
          label={loading ? "Loading..." : "Refresh"}
          variant="ghost"
          size="sm"
          disabled={loading}
          onPress={onRefresh}
        />
      </View>
      {error ? <Text style={COMMON_UI.errorText}>{error}</Text> : null}
      {!usage && loading ? (
        <View style={styles.quotaLoadingRow}>
          <ActivityIndicator size="small" color={COLORS.accent} />
          <Text style={COMMON_UI.helperText}>Checking agy quota...</Text>
        </View>
      ) : !usage || usage.buckets.length === 0 ? (
        <Text style={COMMON_UI.helperText}>No quota details available yet.</Text>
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
    <View style={[COMMON_UI.card, styles.sessionCard]}>
      <Text style={COMMON_UI.sectionTitle}>Active Session</Text>

      <View style={styles.connectionRow}>
        <View style={[styles.statusDot, { backgroundColor: session.statusColor }]} />
        <Text style={styles.connectionText} numberOfLines={1}>
          {session.connectionStatus.toUpperCase()} • {session.hostAddress}
        </Text>
      </View>

      <ToggleRow
        label={session.speakerMuted ? "Speaker Muted" : "Speaker On"}
        helper="Toggle spoken voice feedback and reply readback."
        value={!session.speakerMuted}
        onValueChange={session.onToggleSpeaker}
      />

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

function formatMb(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

function LocalAiModelSection({
  localModels,
}: {
  localModels: UseLocalModelManagerResult;
}) {
  const isBusy =
    localModels.downloadState === "downloading" ||
    localModels.downloadState === "verifying" ||
    localModels.downloadState === "preparing_speech";
  const hasActiveModel = localModels.activeModelId !== null;

  return (
    <View style={styles.fieldGroup}>
      <Text style={COMMON_UI.sectionTitle}>Resources Download</Text>
      <Text style={COMMON_UI.helperText}>
        Downloads the on-device AI model and prepares English speech recognition. Only
        one AI model is stored at a time.
      </Text>

      {!localModels.nativeAvailable ? (
        <View style={styles.statusBanner}>
          <Text style={COMMON_UI.helperText}>{LOCAL_LLM_UNAVAILABLE_MESSAGE}</Text>
        </View>
      ) : null}

      {localModels.downloadState === "confirming_cellular" ? (
        <View style={styles.cellularBanner}>
          <Text style={COMMON_UI.helperText}>
            You are on cellular data. Download these resources anyway?
          </Text>
          <View style={styles.keyActions}>
            <Button
              label="Download anyway"
              variant="primary"
              size="sm"
              flex
              onPress={() => void localModels.confirmCellularDownload()}
            />
            <Button
              label="Cancel"
              variant="secondary"
              size="sm"
              flex
              onPress={localModels.dismissCellularWarning}
            />
          </View>
        </View>
      ) : null}

      {isBusy ? (
        <View style={styles.progressCard}>
          <View style={styles.quotaWindowHeader}>
            <Text style={styles.quotaWindowLabel}>
              {localModels.downloadState === "verifying"
                ? "Verifying resources..."
                : localModels.downloadState === "preparing_speech"
                  ? "Preparing English speech pack..."
                  : "Downloading resources..."}
            </Text>
            <Text style={styles.quotaWindowPct}>
              {localModels.downloadState === "preparing_speech"
                ? "..."
                : localModels.progress
                  ? `${localModels.progress.percent}% (${formatMb(localModels.progress.bytesWritten)} / ${formatMb(localModels.progress.totalBytes)})`
                  : "..."}
            </Text>
          </View>
          <View style={styles.quotaTrack}>
            <View
              style={[
                styles.quotaFill,
                {
                  width: `${
                    localModels.downloadState === "preparing_speech"
                      ? 100
                      : localModels.progress?.percent ?? 0
                  }%`,
                  backgroundColor: COLORS.accent,
                },
              ]}
            />
          </View>
          {localModels.downloadState === "downloading" ? (
            <Button
              label="Cancel Download"
              variant="secondary"
              size="sm"
              onPress={localModels.cancelDownload}
            />
          ) : null}
        </View>
      ) : null}

      {!isBusy && localModels.speechPackStatus ? (
        <View style={styles.statusBanner}>
          <Text style={COMMON_UI.helperText}>{localModels.speechPackStatus}</Text>
        </View>
      ) : null}

      {localModels.downloadState === "error" && localModels.error ? (
        <View style={[styles.statusBanner, styles.statusFail]}>
          <Text style={COMMON_UI.errorText}>{localModels.error}</Text>
          <Button
            label="Retry"
            variant="secondary"
            size="sm"
            onPress={() => void localModels.retryDownload()}
          />
        </View>
      ) : null}

      {localModels.catalog.map((model) => {
        const isActive = localModels.activeModelId === model.id;
        return (
          <View key={model.id} style={styles.modelRow}>
            <View style={styles.modelInfo}>
              <View style={styles.modelTitleRow}>
                <Text style={styles.modelName}>{model.name}</Text>
                <View style={styles.tagPill}>
                  <Text style={styles.tagText}>{model.tag}</Text>
                </View>
                {isActive ? (
                  <View style={[styles.tagPill, styles.activePill]}>
                    <Text style={styles.activePillText}>Active</Text>
                  </View>
                ) : null}
              </View>
              <Text style={COMMON_UI.helperText}>
                {model.sizeLabel} · Q4_K_M
              </Text>
            </View>
            {isActive ? (
              <Button
                label="Delete"
                variant="danger"
                size="sm"
                disabled={isBusy}
                onPress={() => void localModels.deleteActiveModel()}
              />
            ) : (
              <Button
                label={hasActiveModel ? "Switch" : "Download"}
                variant="secondary"
                size="sm"
                disabled={isBusy}
                onPress={() => void localModels.requestDownload(model.id)}
              />
            )}
          </View>
        );
      })}
    </View>
  );
}

export function SettingsScreen({
  visible,
  settings,
  localModels,
  loadError = null,
  pairedSession,
  savedConversationCount = 0,
  onClearSavedHistory,
  onSave,
  onClose,
}: SettingsScreenProps) {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [retentionInput, setRetentionInput] = useState(
    String(settings.conversationRetentionHours),
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) {
      return;
    }
    setDraft(settings);
    setRetentionInput(String(settings.conversationRetentionHours));
    setSaveError(null);
  }, [visible, settings]);

  const busy = saving;

  function patchDraft(partial: Partial<AppSettings>) {
    setDraft((prev) => ({ ...prev, ...partial }));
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
      await onSave({ ...draft, conversationRetentionHours: retention.hours });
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
      variant="fullscreen"
      animationType="slide"
      avoidKeyboard
      title="Profile & Settings"
      showCloseButton
      closeDisabled={busy}
      onClose={onClose}
    >
      {loadError ? (
        <View style={[COMMON_UI.errorBanner, styles.bannerSpacing]}>
          <Text style={COMMON_UI.errorText}>{loadError}</Text>
        </View>
      ) : null}

      {saveError ? (
        <View style={[COMMON_UI.errorBanner, styles.bannerSpacing]}>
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
            value={draft.displayName}
            onChangeText={(displayName) => patchDraft({ displayName })}
          />
        </View>

        <View style={styles.fieldGroup}>
          <Text style={COMMON_UI.fieldLabel}>Background</Text>
          <View style={styles.themeRow}>
            {SURFACE_THEMES.map((option) => {
              const selected = draft.surfaceTheme === option.id;
              return (
                <Pressable
                  key={option.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${option.label} background`}
                  onPress={() => patchDraft({ surfaceTheme: option.id })}
                  style={[
                    styles.themeChip,
                    selected ? styles.themeChipSelected : undefined,
                  ]}
                >
                  <View
                    style={[styles.themeDot, { backgroundColor: option.background }]}
                  />
                  <Text
                    style={[
                      styles.themeLabel,
                      selected ? styles.themeLabelSelected : undefined,
                    ]}
                  >
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={COMMON_UI.helperText}>
            Updates both Chat and Terminal backgrounds immediately.
          </Text>
        </View>

        <LocalAiModelSection localModels={localModels} />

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
          {onClearSavedHistory && savedConversationCount > 0 ? (
            <Button
              label={`Clear Saved History (${savedConversationCount})`}
              variant="secondary"
              size="sm"
              disabled={busy}
              onPress={() => void onClearSavedHistory()}
            />
          ) : null}
        </View>

        <ToggleRow
          label="Auto-Listen after Pairing"
          helper="Start hands-free listening automatically when paired."
          value={draft.autoListen}
          onValueChange={(autoListen) => patchDraft({ autoListen })}
        />

        <ToggleRow
          label="Spoken Reply Readback"
          helper="Summarize CLI replies on-device and read them aloud."
          value={draft.spokenReadback}
          onValueChange={(spokenReadback) => patchDraft({ spokenReadback })}
        />

        <ToggleRow
          label="Require Offline Speech"
          helper="Block voice if an Android offline English speech pack is unavailable. Turn off to allow standard Android speech recognition."
          value={draft.requireOfflineSpeech}
          onValueChange={(requireOfflineSpeech) =>
            patchDraft({ requireOfflineSpeech })
          }
        />
      </ScrollView>

      <View style={[COMMON_UI.actionRow, styles.footer]}>
        <Button label="Cancel" variant="secondary" flex disabled={busy} onPress={onClose} />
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
  bannerSpacing: {
    marginHorizontal: 16,
    marginTop: 10,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    gap: 14,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 16,
  },
  fieldGroup: {
    gap: 6,
  },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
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
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  statusOk: {
    backgroundColor: COLORS.successBgDark,
  },
  statusFail: {
    backgroundColor: COLORS.dangerBg,
  },
  statusOkText: {
    color: COLORS.successText,
    fontSize: 12,
  },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: COLORS.bg,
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
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 18,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderSubtle,
    backgroundColor: COLORS.bg,
  },
  sessionCard: {
    gap: 10,
  },
  sessionSubCard: {
    backgroundColor: COLORS.surface,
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
  quotaLoadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 4,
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
  cellularBanner: {
    backgroundColor: COLORS.surface,
    borderRadius: 10,
    padding: 10,
    gap: 8,
    borderWidth: 1,
    borderColor: COLORS.warningBright,
  },
  progressCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 10,
    padding: 10,
    gap: 8,
  },
  modelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: COLORS.bg,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  modelInfo: {
    flex: 1,
    gap: 2,
  },
  modelTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  modelName: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: "700",
  },
  tagPill: {
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  tagText: {
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: "600",
  },
  activePill: {
    backgroundColor: COLORS.successBgDeep,
  },
  activePillText: {
    color: COLORS.success,
    fontSize: 10,
    fontWeight: "700",
  },
  themeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  themeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  themeChipSelected: {
    borderColor: COLORS.accent,
  },
  themeDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: COLORS.borderMuted,
  },
  themeLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: "600",
  },
  themeLabelSelected: {
    color: COLORS.textPrimary,
    fontWeight: "700",
  },
});
