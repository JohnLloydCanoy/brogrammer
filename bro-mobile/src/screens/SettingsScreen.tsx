import { useEffect, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { PixelGridBackground } from "../components/home/PixelGridBackground";
import {
  PixelSwitch,
  SettingsDockHorizon,
  SettingsGorillaMark,
  SettingsMonoButton,
} from "../components/settings/SettingsPixelControls";
import { ModalSheet } from "../components/ui";
import {
  HOME_FONTS,
  resolveHomeTheme,
  UI_THEME_OPTIONS,
  type HomeThemePalette,
} from "../constants/homeThemes";
import { SURFACE_THEMES } from "../constants/surfaceThemes";
import type { WsConnectionStatus } from "../hooks/useBrogrammerSession";
import { useBottomInset } from "../hooks/useKeyboardVisible";
import type { UseLocalModelManagerResult } from "../hooks/useLocalModelManager";
import {
  DEFAULT_CONVERSATION_RETENTION_HOURS,
  parseRetentionHoursInput,
  type AppSettings,
} from "../services/core/settings";
import { LOCAL_LLM_UNAVAILABLE_MESSAGE } from "../services/speech/localLlm";

export interface SettingsDrawerSessionContext {
  hostAddress: string;
  connectionStatus: WsConnectionStatus;
  statusColor: string;
  speakerMuted: boolean;
  onToggleSpeaker: () => void;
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

type FocusedField = "displayName" | "retention" | null;

function formatMb(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

function ToggleRow({
  label,
  helper,
  value,
  onValueChange,
  palette,
  topBorder = false,
}: {
  label: string;
  helper: string;
  value: boolean;
  onValueChange: (next: boolean) => void;
  palette: HomeThemePalette;
  topBorder?: boolean;
}) {
  return (
    <View
      style={[
        styles.toggleRow,
        topBorder ? { borderTopWidth: 1, borderTopColor: palette.borderSubtle } : undefined,
      ]}
    >
      <View style={styles.toggleCopy}>
        <Text style={[styles.fieldLabel, { color: palette.textPrimary }]}>{label}</Text>
        <Text style={[styles.helperText, { color: palette.textMuted }]}>{helper}</Text>
      </View>
      <PixelSwitch
        value={value}
        onValueChange={onValueChange}
        accessibilityLabel={label}
        palette={palette}
      />
    </View>
  );
}

function PairedSessionSection({
  session,
  palette,
}: {
  session: SettingsDrawerSessionContext;
  palette: HomeThemePalette;
}) {
  return (
    <View style={styles.sectionGroup}>
      <Text style={[styles.sectionTitle, { color: palette.textMuted }]}>
        ACTIVE SESSION
      </Text>
      <View
        style={[
          styles.sessionPanel,
          { backgroundColor: palette.well, borderColor: palette.borderDefault },
        ]}
      >
        <View
          style={[styles.sessionHead, { borderBottomColor: palette.borderSubtle }]}
        >
          <View style={styles.connectionRow}>
            <View
              style={[styles.statusPixel, { backgroundColor: session.statusColor }]}
            />
            <View style={[styles.statusPill, { backgroundColor: palette.successMuted }]}>
              <Text style={[styles.statusPillText, { color: palette.successText }]}>
                {session.connectionStatus.toUpperCase()}
              </Text>
            </View>
            <Text
              style={[styles.connectionHost, { color: palette.textSecondary }]}
              numberOfLines={1}
            >
              {session.hostAddress}
            </Text>
          </View>
        </View>
        <ToggleRow
          label={session.speakerMuted ? "Speaker Muted" : "Speaker On"}
          helper="Toggle spoken voice feedback and reply readback."
          value={!session.speakerMuted}
          onValueChange={session.onToggleSpeaker}
          palette={palette}
        />
      </View>
    </View>
  );
}

function LocalAiModelSection({
  localModels,
  palette,
}: {
  localModels: UseLocalModelManagerResult;
  palette: HomeThemePalette;
}) {
  const isBusy =
    localModels.downloadState === "downloading" ||
    localModels.downloadState === "verifying" ||
    localModels.downloadState === "preparing_speech";
  const hasActiveModel = localModels.activeModelId !== null;
  const progressPercent =
    localModels.downloadState === "preparing_speech"
      ? 100
      : localModels.downloadState === "verifying"
        ? 92
        : Math.max(0, Math.min(100, localModels.progress?.percent ?? 0));

  return (
    <View style={styles.sectionGroup}>
      <Text style={[styles.sectionTitle, { color: palette.textMuted }]}>
        RESOURCES DOWNLOAD
      </Text>
      <Text style={[styles.helperText, { color: palette.textMuted }]}>
        Downloads the on-device AI model and prepares English speech recognition. Only
        one AI model is stored at a time.
      </Text>

      {!localModels.nativeAvailable ? (
        <View
          style={[
            styles.statusBox,
            { backgroundColor: palette.infoMuted, borderColor: palette.info },
          ]}
        >
          <Text style={[styles.helperText, { color: palette.infoText }]}>
            {LOCAL_LLM_UNAVAILABLE_MESSAGE}
          </Text>
        </View>
      ) : null}

      {localModels.downloadState === "confirming_cellular" ? (
        <View
          style={[
            styles.statusBox,
            { backgroundColor: palette.warningMuted, borderColor: palette.warning },
          ]}
        >
          <Text style={[styles.helperText, { color: palette.warningText }]}>
            You are on cellular data. Download these resources anyway?
          </Text>
          <View style={styles.btnRow}>
            <SettingsMonoButton
              label="Download anyway"
              variant="primary"
              flex={1}
              palette={palette}
              onPress={() => void localModels.confirmCellularDownload()}
            />
            <SettingsMonoButton
              label="Cancel"
              variant="secondary"
              flex={1}
              palette={palette}
              onPress={localModels.dismissCellularWarning}
            />
          </View>
        </View>
      ) : null}

      {isBusy ? (
        <View
          style={[
            styles.statusBox,
            { backgroundColor: palette.elevated, borderColor: palette.borderDefault },
          ]}
        >
          <View style={styles.progressHead}>
            <Text style={[styles.progressLabel, { color: palette.textPrimary }]}>
              {localModels.downloadState === "verifying"
                ? "Verifying resources..."
                : localModels.downloadState === "preparing_speech"
                  ? "Preparing English speech pack..."
                  : "Downloading resources..."}
            </Text>
            <Text style={[styles.progressPct, { color: palette.accentText }]}>
              {localModels.downloadState === "downloading" && localModels.progress
                ? `${localModels.progress.percent}% (${formatMb(localModels.progress.bytesWritten)} / ${formatMb(localModels.progress.totalBytes)})`
                : "..."}
            </Text>
          </View>
          <View style={[styles.progressTrack, { backgroundColor: palette.well }]}>
            <View
              style={[
                styles.progressFill,
                { width: `${progressPercent}%`, backgroundColor: palette.accent },
              ]}
            />
          </View>
          {localModels.downloadState === "downloading" ? (
            <SettingsMonoButton
              label="Cancel Download"
              variant="secondary"
              fullWidth
              palette={palette}
              onPress={localModels.cancelDownload}
            />
          ) : null}
        </View>
      ) : null}

      {!isBusy && localModels.speechPackStatus ? (
        <View
          style={[
            styles.statusBox,
            { backgroundColor: palette.successMuted, borderColor: palette.success },
          ]}
        >
          <Text style={[styles.helperText, { color: palette.successText }]}>
            {localModels.speechPackStatus}
          </Text>
        </View>
      ) : null}

      {localModels.downloadState === "error" && localModels.error ? (
        <View
          style={[
            styles.statusBox,
            { backgroundColor: palette.dangerMuted, borderColor: palette.dangerBorder },
          ]}
        >
          <Text style={[styles.helperText, { color: palette.dangerText }]}>
            {localModels.error}
          </Text>
          <SettingsMonoButton
            label="Retry"
            variant="secondary"
            fullWidth
            palette={palette}
            onPress={() => void localModels.retryDownload()}
          />
        </View>
      ) : null}

      <View style={styles.modelList}>
        {localModels.catalog.map((model) => {
          const isActive = localModels.activeModelId === model.id;
          return (
            <View
              key={model.id}
              style={[
                styles.modelRow,
                {
                  backgroundColor: isActive ? palette.card : palette.well,
                  borderColor: isActive ? palette.borderAccent : palette.borderSubtle,
                },
              ]}
            >
              <View style={styles.modelInfo}>
                <View style={styles.modelTitleRow}>
                  <Text style={[styles.modelName, { color: palette.textPrimary }]}>
                    {model.name}
                  </Text>
                  <View style={[styles.tagPill, { backgroundColor: palette.elevated }]}>
                    <Text style={[styles.tagText, { color: palette.textSecondary }]}>
                      {model.tag.toUpperCase()}
                    </Text>
                  </View>
                  {isActive ? (
                    <View
                      style={[styles.tagPill, { backgroundColor: palette.successMuted }]}
                    >
                      <Text style={[styles.tagText, { color: palette.successText }]}>
                        ACTIVE
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Text style={[styles.modelMeta, { color: palette.textMuted }]}>
                  {model.sizeLabel} · Q4_K_M
                </Text>
              </View>
              {isActive ? (
                <SettingsMonoButton
                  label="Delete"
                  variant="danger"
                  disabled={isBusy}
                  palette={palette}
                  onPress={() => void localModels.deleteActiveModel()}
                />
              ) : (
                <SettingsMonoButton
                  label={hasActiveModel ? "Switch" : "Download"}
                  variant="secondary"
                  disabled={isBusy}
                  palette={palette}
                  onPress={() => void localModels.requestDownload(model.id)}
                />
              )}
            </View>
          );
        })}
      </View>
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
  const [focusedField, setFocusedField] = useState<FocusedField>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const { bottomInset, safeArea } = useBottomInset();

  useEffect(() => {
    if (!visible) {
      return;
    }
    setDraft(settings);
    setRetentionInput(String(settings.conversationRetentionHours));
    setFocusedField(null);
    setSaveError(null);
  }, [visible, settings]);

  const palette = resolveHomeTheme(draft.uiTheme);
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
      backgroundColor={palette.canvas}
      onClose={onClose}
    >
      <View style={[styles.screen, { backgroundColor: palette.canvas }]}>
        <PixelGridBackground lineColor={palette.heroGrid} />

        {/* Minimal Transparent Header over Grid */}
        <View
          style={[
            styles.header,
            {
              paddingTop: safeArea.paddingTop,
              minHeight: 54 + safeArea.paddingTop,
              borderBottomColor: palette.borderSubtle,
            },
          ]}
        >
          <View style={styles.headerBrand}>
            <SettingsGorillaMark color={palette.gorillaFill} />
            <Text
              style={[styles.headerTitle, { color: palette.textPrimary }]}
              numberOfLines={1}
            >
              Profile &amp; Settings
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={onClose}
            style={({ pressed }) => [
              styles.closeBtn,
              pressed && !busy ? { backgroundColor: palette.card } : undefined,
              busy ? styles.disabled : undefined,
            ]}
          >
            <Ionicons name="close" size={20} color={palette.textPrimary} />
          </Pressable>
        </View>

        {/* Top Load / Save Error Banners */}
        {loadError || saveError ? (
          <View style={styles.topBanners}>
            {loadError ? (
              <View
                style={[
                  styles.errorBanner,
                  {
                    backgroundColor: palette.dangerMuted,
                    borderColor: palette.dangerBorder,
                  },
                ]}
              >
                <Text style={[styles.errorBannerText, { color: palette.dangerText }]}>
                  {loadError}
                </Text>
              </View>
            ) : null}
            {saveError ? (
              <View
                style={[
                  styles.errorBanner,
                  {
                    backgroundColor: palette.dangerMuted,
                    borderColor: palette.dangerBorder,
                  },
                ]}
              >
                <Text style={[styles.errorBannerText, { color: palette.dangerText }]}>
                  {saveError}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {pairedSession ? (
            <PairedSessionSection session={pairedSession} palette={palette} />
          ) : null}

          {/* App Settings */}
          <View style={styles.sectionGroup}>
            {pairedSession ? (
              <Text style={[styles.sectionTitle, { color: palette.textMuted }]}>
                APP SETTINGS
              </Text>
            ) : null}

            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, { color: palette.textPrimary }]}>
                Display Name / Nickname
              </Text>
              <TextInput
                style={[
                  styles.textInput,
                  {
                    backgroundColor:
                      focusedField === "displayName" ? palette.card : palette.well,
                    borderColor:
                      focusedField === "displayName"
                        ? palette.borderAccent
                        : palette.borderDefault,
                    color: palette.textPrimary,
                  },
                ]}
                placeholder="Optional (e.g. Alex)"
                placeholderTextColor={palette.textMuted}
                selectionColor={palette.accent}
                value={draft.displayName}
                onFocus={() => setFocusedField("displayName")}
                onBlur={() =>
                  setFocusedField((prev) => (prev === "displayName" ? null : prev))
                }
                onChangeText={(displayName) => patchDraft({ displayName })}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, { color: palette.textPrimary }]}>
                Theme
              </Text>
              <View style={styles.uiThemeGrid}>
                {UI_THEME_OPTIONS.map((option) => {
                  const selected = draft.uiTheme === option.id;
                  return (
                    <Pressable
                      key={option.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`${option.label} theme`}
                      onPress={() => patchDraft({ uiTheme: option.id })}
                      style={[
                        styles.uiThemeChip,
                        {
                          backgroundColor: selected ? palette.elevated : palette.well,
                          borderColor: selected
                            ? palette.borderAccent
                            : palette.borderDefault,
                          borderWidth: selected ? 1.5 : 1,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.uiSwatch,
                          {
                            backgroundColor: option.swatch,
                            borderColor: palette.borderStrong,
                          },
                        ]}
                      />
                      <Text
                        style={[
                          styles.uiThemeLabel,
                          {
                            color: selected
                              ? palette.textPrimary
                              : palette.textSecondary,
                            fontFamily: selected
                              ? HOME_FONTS.sansBold
                              : HOME_FONTS.sansSemiBold,
                          },
                        ]}
                      >
                        {option.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text style={[styles.helperText, { color: palette.textMuted }]}>
                Switches Home between Ink Grid and Kong Grid palettes.
              </Text>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, { color: palette.textPrimary }]}>
                Background
              </Text>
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
                        styles.surfaceChip,
                        {
                          backgroundColor: selected ? palette.elevated : palette.well,
                          borderColor: selected
                            ? palette.borderAccent
                            : palette.borderDefault,
                          borderWidth: selected ? 1.5 : 1,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.swatchDot,
                          {
                            backgroundColor: option.background,
                            borderColor: palette.borderStrong,
                          },
                        ]}
                      />
                      <Text
                        style={[
                          styles.surfaceLabel,
                          {
                            color: selected
                              ? palette.textPrimary
                              : palette.textSecondary,
                            fontFamily: selected
                              ? HOME_FONTS.sansBold
                              : HOME_FONTS.sansSemiBold,
                          },
                        ]}
                      >
                        {option.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text style={[styles.helperText, { color: palette.textMuted }]}>
                Updates both Chat and Terminal backgrounds immediately.
              </Text>
            </View>
          </View>

          <LocalAiModelSection localModels={localModels} palette={palette} />

          {/* Conversations */}
          <View style={styles.sectionGroup}>
            <Text style={[styles.sectionTitle, { color: palette.textMuted }]}>
              CONVERSATIONS
            </Text>
            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, { color: palette.textPrimary }]}>
                Conversation Auto-Delete (hours)
              </Text>
              <View style={styles.inputSuffixWrap}>
                <TextInput
                  style={[
                    styles.textInput,
                    styles.monoInput,
                    styles.suffixInputPadding,
                    {
                      backgroundColor:
                        focusedField === "retention" ? palette.card : palette.well,
                      borderColor:
                        focusedField === "retention"
                          ? palette.borderAccent
                          : palette.borderDefault,
                      color: palette.textPrimary,
                    },
                  ]}
                  placeholder={String(DEFAULT_CONVERSATION_RETENTION_HOURS)}
                  placeholderTextColor={palette.textMuted}
                  selectionColor={palette.accent}
                  keyboardType="number-pad"
                  value={retentionInput}
                  onFocus={() => setFocusedField("retention")}
                  onBlur={() =>
                    setFocusedField((prev) => (prev === "retention" ? null : prev))
                  }
                  onChangeText={setRetentionInput}
                />
                <Text
                  style={[styles.inputSuffix, { color: palette.textMuted }]}
                  pointerEvents="none"
                >
                  HRS
                </Text>
              </View>
              <Text style={[styles.helperText, { color: palette.textMuted }]}>
                Default: {DEFAULT_CONVERSATION_RETENTION_HOURS}h (0 disables auto-delete).
                Deletes chats idle longer than this.
              </Text>
              {onClearSavedHistory && savedConversationCount > 0 ? (
                <SettingsMonoButton
                  label={`Clear Saved History (${savedConversationCount})`}
                  variant="secondary"
                  size="md"
                  fullWidth
                  disabled={busy}
                  palette={palette}
                  onPress={() => void onClearSavedHistory()}
                />
              ) : null}
            </View>
          </View>

          {/* Voice & Speech */}
          <View style={styles.sectionGroup}>
            <Text style={[styles.sectionTitle, { color: palette.textMuted }]}>
              VOICE &amp; SPEECH
            </Text>
            <View
              style={[
                styles.toggleList,
                { backgroundColor: palette.well, borderColor: palette.borderSubtle },
              ]}
            >
              <ToggleRow
                label="Auto-Listen after Pairing"
                helper="Start hands-free listening automatically when paired."
                value={draft.autoListen}
                onValueChange={(autoListen) => patchDraft({ autoListen })}
                palette={palette}
              />
              <ToggleRow
                label="Spoken Reply Readback"
                helper="Summarize CLI replies on-device and read them aloud."
                value={draft.spokenReadback}
                onValueChange={(spokenReadback) => patchDraft({ spokenReadback })}
                palette={palette}
                topBorder
              />
              <ToggleRow
                label="Require Offline Speech"
                helper="Block voice if an Android offline English speech pack is unavailable. Turn off to allow standard Android speech recognition."
                value={draft.requireOfflineSpeech}
                onValueChange={(requireOfflineSpeech) =>
                  patchDraft({ requireOfflineSpeech })
                }
                palette={palette}
                topBorder
              />
            </View>
          </View>
        </ScrollView>

        {/* ClearDock-Inspired Sticky Footer */}
        <View style={styles.dockFooter}>
          <SettingsDockHorizon palette={palette} />
          <View
            style={[
              styles.footerRow,
              {
                backgroundColor: palette.dockFooterBg,
                borderTopColor: palette.borderSubtle,
                paddingBottom: Math.max(14, bottomInset),
              },
            ]}
          >
            <SettingsMonoButton
              label="Cancel"
              variant="secondary"
              size="dock"
              flex={0.9}
              disabled={busy}
              palette={palette}
              onPress={onClose}
            />
            <SettingsMonoButton
              label={saving ? "Saving..." : "Save Settings"}
              variant="primary"
              size="dock"
              flex={1.3}
              loading={saving}
              disabled={busy}
              palette={palette}
              onPress={() => void handleSave()}
            />
          </View>
        </View>
      </View>
    </ModalSheet>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: 16,
    paddingRight: 10,
    paddingBottom: 4,
    gap: 10,
    borderBottomWidth: 1,
  },
  headerBrand: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minWidth: 0,
  },
  headerTitle: {
    flexShrink: 1,
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 16,
    letterSpacing: -0.15,
  },
  closeBtn: {
    width: 48,
    height: 48,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  disabled: {
    opacity: 0.42,
  },
  topBanners: {
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  errorBanner: {
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorBannerText: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 12,
    lineHeight: 17,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    gap: 20,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 24,
  },
  sectionGroup: {
    gap: 10,
  },
  sectionTitle: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.9,
  },
  fieldGroup: {
    gap: 8,
  },
  fieldLabel: {
    fontFamily: HOME_FONTS.sansSemiBold,
    fontSize: 13,
  },
  helperText: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 12,
    lineHeight: 17,
  },
  sessionPanel: {
    borderWidth: 1,
    borderRadius: 4,
    overflow: "hidden",
  },
  sessionHead: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  connectionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  statusPixel: {
    width: 8,
    height: 8,
    borderRadius: 1,
  },
  statusPill: {
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 2,
  },
  statusPillText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.65,
    fontVariant: ["tabular-nums"],
  },
  connectionHost: {
    flex: 1,
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 12,
    fontVariant: ["tabular-nums"],
  },
  textInput: {
    width: "100%",
    minHeight: 46,
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 14,
  },
  monoInput: {
    fontFamily: HOME_FONTS.monoMedium,
    fontVariant: ["tabular-nums"],
  },
  inputSuffixWrap: {
    justifyContent: "center",
  },
  suffixInputPadding: {
    paddingRight: 52,
  },
  inputSuffix: {
    position: "absolute",
    right: 12,
    fontFamily: HOME_FONTS.monoSemiBold,
    fontSize: 11,
    letterSpacing: 0.65,
  },
  uiThemeGrid: {
    flexDirection: "row",
    gap: 8,
  },
  uiThemeChip: {
    flex: 1,
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 4,
  },
  uiSwatch: {
    width: 14,
    height: 14,
    borderRadius: 2,
    borderWidth: 1,
  },
  uiThemeLabel: {
    fontSize: 13,
  },
  themeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  surfaceChip: {
    minHeight: 38,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 4,
  },
  swatchDot: {
    width: 12,
    height: 12,
    borderRadius: 2,
    borderWidth: 1,
  },
  surfaceLabel: {
    fontSize: 12,
  },
  statusBox: {
    borderWidth: 1,
    borderRadius: 4,
    padding: 12,
    gap: 10,
  },
  btnRow: {
    flexDirection: "row",
    gap: 8,
  },
  progressHead: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    justifyContent: "space-between",
    columnGap: 8,
    rowGap: 4,
  },
  progressLabel: {
    fontFamily: HOME_FONTS.sansSemiBold,
    fontSize: 12,
  },
  progressPct: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    fontVariant: ["tabular-nums"],
  },
  progressTrack: {
    height: 6,
    borderRadius: 2,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
  },
  modelList: {
    gap: 8,
  },
  modelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderRadius: 4,
    padding: 12,
    gap: 10,
  },
  modelInfo: {
    flex: 1,
    gap: 4,
  },
  modelTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  modelName: {
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 13,
  },
  tagPill: {
    borderRadius: 2,
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  tagText: {
    fontFamily: HOME_FONTS.monoSemiBold,
    fontSize: 11,
    letterSpacing: 0.45,
    lineHeight: 13,
  },
  modelMeta: {
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 12,
    fontVariant: ["tabular-nums"],
  },
  toggleList: {
    borderWidth: 1,
    borderRadius: 4,
    overflow: "hidden",
  },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 12,
    minHeight: 58,
    gap: 12,
  },
  toggleCopy: {
    flex: 1,
    gap: 2,
  },
  dockFooter: {
    width: "100%",
  },
  footerRow: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
  },
});
