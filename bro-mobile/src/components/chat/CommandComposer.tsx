import { useEffect, useMemo, useRef, useState, type ComponentRef, type RefObject } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { COLORS, COMMON_UI, RADII } from "../../theme";
import { ActionMenu, type ActionMenuAnchor, type ActionMenuItem } from "../ui";
import { getVisibleComposerPlusActions } from "../../constants/composerActions";
import {
  COMPOSER_MIC_CONTROL,
  COMPOSER_RIGHT_ACTION_BY_ID,
  resolvePrimaryComposerControl,
  shouldShowClearControl,
} from "../../constants/composerControls";
import {
  getMicButtonPresentation,
  getPlansButtonAccessibilityLabel,
  shouldShowCharCounter,
  shouldShowVoiceStatusRow,
  trySubmitComposerDraft,
} from "../../services/composerHelpers";
import {
  getMaxCommandChars,
  replaceTrailingToken,
  suggestContextFiles,
} from "../../services/validation";
import {
  applySlashCommandToDraft,
  extractLeadingSlashQuery,
  filterSlashCommands,
  formatSlashSourceLabel,
} from "../../services/slashCommands";
import type { RecorderStatus } from "../../services/voiceLifecycle";
import {
  resolveComposerBanner,
  type ComposerBannerActionKind,
} from "../../services/voiceMicGate";
import type { MicStatusPill, VoiceFlowState } from "../../services/voiceSignals";
import type { CommandMode, SlashCommandItem } from "../../types/protocol";

interface CommandComposerProps {
  mode: CommandMode;
  taskRunning: boolean;
  draft: string;
  onDraftChange: (next: string) => void;
  micPill: MicStatusPill;
  voiceFlowState?: VoiceFlowState;
  speaking?: boolean;
  contextFiles?: readonly string[];
  slashCommands?: readonly SlashCommandItem[];
  slashCommandsError?: string | null;
  onRefreshSlashCommands?: () => void;
  bottomInset?: number;
  voiceStatus?: RecorderStatus;
  voiceError?: string | null;
  voiceNotice?: string | null;
  modelLoadError?: string | null;
  offlinePackMissing?: boolean;
  offlinePackReason?: "unsupported" | "pack_missing" | null;
  offlinePackStatus?: string | null;
  planCount?: number;
  onOpenPlans?: () => void;
  onOpenSlashCommands?: (initialTab?: "browse" | "create") => void;
  onOpenFileTree?: () => void;
  onInstallOfflineSpeechPack?: () => void;
  onOpenModelSettings?: () => void;
  onCancelConfirmation?: () => void;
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
  slashCommands = [],
  slashCommandsError = null,
  onRefreshSlashCommands,
  bottomInset = 0,
  voiceStatus = "idle",
  voiceError = null,
  voiceNotice = null,
  modelLoadError = null,
  offlinePackMissing = false,
  offlinePackReason = null,
  offlinePackStatus = null,
  planCount = 0,
  onOpenPlans,
  onOpenSlashCommands,
  onOpenFileTree,
  onInstallOfflineSpeechPack,
  onOpenModelSettings,
  onCancelConfirmation,
  inputRef,
  onToggleMic,
  onSend,
  onCancelTask,
}: CommandComposerProps) {
  const [validationError, setValidationError] = useState<string | null>(null);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [plusAnchor, setPlusAnchor] = useState<ActionMenuAnchor | null>(null);
  const plusBtnRef = useRef<ComponentRef<typeof View> | null>(null);
  const maxChars = getMaxCommandChars(mode);
  const isOverLimit = draft.length > maxChars;

  useEffect(() => {
    setPlusMenuOpen(false);
  }, [mode]);

  const visiblePlusOptions = useMemo(
    () =>
      getVisibleComposerPlusActions(mode, {
        files: Boolean(onOpenFileTree),
        plans: Boolean(onOpenPlans),
      }),
    [mode, onOpenFileTree, onOpenPlans],
  );

  const plusMenuItems = useMemo<ActionMenuItem[]>(
    () =>
      visiblePlusOptions.map((option) => {
        if (option.id === "plans") {
          return {
            id: option.id,
            label: option.label,
            icon: option.icon,
            badgeCount: planCount,
            accessibilityLabel: getPlansButtonAccessibilityLabel(planCount),
            onPress: () => onOpenPlans?.(),
          };
        }
        return {
          id: option.id,
          label: option.label,
          icon: option.icon,
          accessibilityLabel: "Browse project files",
          onPress: () => onOpenFileTree?.(),
        };
      }),
    [visiblePlusOptions, planCount, onOpenPlans, onOpenFileTree],
  );

  function handleTogglePlusMenu() {
    if (plusMenuOpen) {
      setPlusMenuOpen(false);
      return;
    }
    if (plusBtnRef.current) {
      plusBtnRef.current.measureInWindow((x, y, width, height) => {
        setPlusAnchor({ x, y, width, height });
        setPlusMenuOpen(true);
      });
      return;
    }
    setPlusAnchor(null);
    setPlusMenuOpen(true);
  }

  const slashQuery = useMemo(
    () => (mode === "agent" ? extractLeadingSlashQuery(draft) : null),
    [mode, draft],
  );
  const slashOpenRef = useRef(false);
  useEffect(() => {
    const isOpen = slashQuery !== null;
    if (isOpen && !slashOpenRef.current) {
      onRefreshSlashCommands?.();
    }
    slashOpenRef.current = isOpen;
  }, [slashQuery, onRefreshSlashCommands]);

  const slashSuggestions = useMemo(
    () => (slashQuery !== null ? filterSlashCommands(draft, slashCommands, 30) : []),
    [slashQuery, draft, slashCommands],
  );
  const suggestions = useMemo(
    () => (slashQuery !== null ? [] : suggestContextFiles(draft, contextFiles, 5)),
    [slashQuery, draft, contextFiles],
  );

  const banner = resolveComposerBanner({
    validationError,
    voiceError,
    modelLoadError,
    offlinePackMissing,
    offlinePackReason,
    offlinePackStatus,
    voiceNotice,
    flowState: voiceFlowState,
  });

  function handleBannerAction(kind: ComposerBannerActionKind) {
    if (kind === "install_offline_pack") {
      onInstallOfflineSpeechPack?.();
    } else if (kind === "open_settings") {
      onOpenModelSettings?.();
    } else if (kind === "cancel_confirm") {
      onCancelConfirmation?.();
    }
  }

  function hasBannerHandler(kind?: ComposerBannerActionKind): boolean {
    if (kind === "install_offline_pack") {
      return Boolean(onInstallOfflineSpeechPack);
    }
    if (kind === "open_settings") {
      return Boolean(onOpenModelSettings);
    }
    if (kind === "cancel_confirm") {
      return Boolean(onCancelConfirmation);
    }
    return false;
  }

  const controlModeState = {
    taskRunning,
    draft,
    voiceStatus,
    voiceFlowState,
    speaking,
  };
  const primaryControl = resolvePrimaryComposerControl(controlModeState);
  const showClear = shouldShowClearControl(controlModeState);
  const showVoiceStatus = shouldShowVoiceStatusRow(voiceStatus, voiceFlowState, speaking);
  const showCharCounter = shouldShowCharCounter(draft.length, maxChars);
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
    <View style={[styles.wrapper, bottomInset > 0 ? { paddingBottom: 10 + bottomInset } : undefined]}>
      {banner ? (
        <View
          style={[
            banner.tone === "error"
              ? COMMON_UI.errorBanner
              : banner.tone === "warning"
                ? styles.warningBanner
                : styles.noticeBanner,
            styles.bannerRow,
          ]}
        >
          <Text
            style={[
              banner.tone === "error" ? COMMON_UI.errorText : styles.noticeText,
              styles.bannerMessage,
            ]}
          >
            {banner.message}
          </Text>
          {banner.actionLabel && banner.actionKind && hasBannerHandler(banner.actionKind) ? (
            <Pressable
              onPress={() => handleBannerAction(banner.actionKind!)}
              accessibilityRole="button"
              accessibilityLabel={banner.actionLabel}
              style={({ pressed }) => [
                styles.bannerActionBtn,
                pressed ? styles.bannerActionBtnPressed : undefined,
              ]}
            >
              <Text style={styles.bannerActionText}>{banner.actionLabel}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {slashQuery !== null ? (
        <View style={styles.slashTray}>
          <ScrollView
            style={styles.slashList}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {slashSuggestions.map((item) => (
              <Pressable
                key={`${item.source}:${item.name}`}
                style={styles.slashRow}
                accessibilityRole="button"
                accessibilityLabel={`Insert ${item.trigger}`}
                onPress={() => {
                  setValidationError(null);
                  onDraftChange(applySlashCommandToDraft(draft, item.trigger));
                }}
              >
                <Text style={styles.slashTrigger}>{item.trigger}</Text>
                <Text style={styles.slashDesc} numberOfLines={1}>
                  {item.description || item.kind}
                </Text>
                <Text style={styles.slashSource}>{formatSlashSourceLabel(item)}</Text>
              </Pressable>
            ))}
          </ScrollView>
          {slashCommandsError ? (
            <Text style={styles.slashErrorHint} numberOfLines={2}>
              Host commands unavailable ({slashCommandsError})
            </Text>
          ) : null}
          {onOpenSlashCommands ? (
            <Pressable
              style={styles.slashCreateRow}
              accessibilityRole="button"
              accessibilityLabel="Create new skill"
              onPress={() => onOpenSlashCommands("create")}
            >
              <Ionicons name="add-circle-outline" size={15} color={COLORS.accent} />
              <Text style={styles.slashCreateText}>New skill or browse all...</Text>
            </Pressable>
          ) : null}
        </View>
      ) : suggestions.length > 0 ? (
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

      {showVoiceStatus || showCharCounter ? (
        <View style={styles.statusRow}>
          {showVoiceStatus ? (
            <View style={styles.voiceStatusGroup}>
              <View style={[styles.voiceStatusDot, { backgroundColor: micView.accentColor }]} />
              <Text style={[styles.voiceStatusText, { color: micView.accentColor }]} numberOfLines={1}>
                {micView.label}
              </Text>
            </View>
          ) : (
            <View />
          )}
          {showCharCounter ? (
            <Text style={[styles.counter, isOverLimit ? styles.counterOverLimit : undefined]}>
              {draft.length} / {maxChars}
            </Text>
          ) : null}
        </View>
      ) : null}

      <View style={styles.pillBar}>
        {visiblePlusOptions.length > 0 ? (
          <View ref={plusBtnRef} collapsable={false}>
            <Pressable
              style={styles.plusPlansBtn}
              accessibilityRole="button"
              accessibilityLabel="Open composer actions"
              accessibilityState={{ expanded: plusMenuOpen }}
              onPress={handleTogglePlusMenu}
            >
              <Ionicons name="add" size={24} color={COLORS.textPrimary} />
              {mode === "agent" && planCount > 0 ? <View style={styles.plansDot} /> : null}
            </Pressable>
          </View>
        ) : null}

        <TextInput
          ref={inputRef}
          style={styles.input}
          multiline
          maxLength={maxChars}
          placeholder={mode === "shell" ? "Run shell command..." : "Ask Brogrammer..."}
          placeholderTextColor={COLORS.textMuted}
          autoCapitalize="none"
          autoCorrect={mode === "agent"}
          value={draft}
          onChangeText={(value) => {
            setValidationError(null);
            onDraftChange(value);
          }}
        />

        <View style={styles.rightControls}>
          {showClear ? (
            <Pressable
              style={styles.iconActionBtn}
              accessibilityRole="button"
              accessibilityLabel={COMPOSER_RIGHT_ACTION_BY_ID.clear.accessibilityLabel}
              onPress={handleClearDraft}
            >
              <Ionicons
                name={COMPOSER_RIGHT_ACTION_BY_ID.clear.icon}
                size={COMPOSER_RIGHT_ACTION_BY_ID.clear.iconSize}
                color={COMPOSER_RIGHT_ACTION_BY_ID.clear.iconColor}
              />
            </Pressable>
          ) : null}

          {primaryControl === "stop" ? (
            <Pressable
              style={styles.cancelCircleBtn}
              accessibilityRole="button"
              accessibilityLabel={COMPOSER_RIGHT_ACTION_BY_ID.stop.accessibilityLabel}
              onPress={onCancelTask}
            >
              <Ionicons
                name={COMPOSER_RIGHT_ACTION_BY_ID.stop.icon}
                size={COMPOSER_RIGHT_ACTION_BY_ID.stop.iconSize}
                color={COMPOSER_RIGHT_ACTION_BY_ID.stop.iconColor}
              />
            </Pressable>
          ) : primaryControl === "send" ? (
            <Pressable
              style={styles.sendCircleBtn}
              accessibilityRole="button"
              accessibilityLabel={COMPOSER_RIGHT_ACTION_BY_ID.send.accessibilityLabel}
              onPress={handleSend}
            >
              <Ionicons
                name={COMPOSER_RIGHT_ACTION_BY_ID.send.icon}
                size={COMPOSER_RIGHT_ACTION_BY_ID.send.iconSize}
                color={COMPOSER_RIGHT_ACTION_BY_ID.send.iconColor}
              />
            </Pressable>
          ) : (
            <Pressable
              style={[
                styles.micCircleBtn,
                { backgroundColor: micView.bgColor, borderColor: micView.ringColor },
                micView.disabled ? styles.disabledBtn : undefined,
              ]}
              accessibilityRole="button"
              accessibilityLabel={micView.accessibilityLabel}
              onPress={onToggleMic}
              disabled={micView.disabled}
            >
              <Ionicons
                name={micView.iconName}
                size={COMPOSER_MIC_CONTROL.iconSize}
                color={micView.accentColor}
              />
            </Pressable>
          )}
        </View>
      </View>

      <ActionMenu
        visible={plusMenuOpen}
        items={plusMenuItems}
        anchor={plusAnchor}
        placement="top-left"
        onClose={() => setPlusMenuOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 10,
    gap: 6,
  },
  noticeBanner: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  warningBanner: {
    backgroundColor: COLORS.warningBg,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.warningBright,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  bannerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  bannerMessage: {
    flex: 1,
  },
  bannerActionBtn: {
    backgroundColor: COLORS.accent,
    borderRadius: RADII.sm,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  bannerActionBtnPressed: {
    opacity: 0.8,
  },
  bannerActionText: {
    color: COLORS.textOnAccent,
    fontSize: 11,
    fontWeight: "700",
  },
  noticeText: {
    color: COLORS.textPrimary,
    fontSize: 12,
  },
  chipRow: {
    gap: 6,
  },
  chip: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  chipText: {
    color: COLORS.accent,
    fontSize: 12,
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 6,
  },
  voiceStatusGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 1,
  },
  voiceStatusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  voiceStatusText: {
    fontSize: 12,
    fontWeight: "600",
  },
  counter: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  counterOverLimit: {
    color: COLORS.dangerSoft,
    fontWeight: "600",
  },
  pillBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.surface,
    borderRadius: 28,
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 6,
  },
  plusPlansBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  plansDot: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.accent,
  },
  input: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 15,
    minHeight: 38,
    maxHeight: 110,
    paddingHorizontal: 4,
    paddingVertical: 6,
    textAlignVertical: "center",
  },
  rightControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  iconActionBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  sendCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  cancelCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.danger,
    alignItems: "center",
    justifyContent: "center",
  },
  micCircleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  disabledBtn: {
    opacity: 0.45,
  },
  slashTray: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.md,
    paddingVertical: 4,
    paddingHorizontal: 6,
    gap: 2,
  },
  slashList: {
    maxHeight: 210,
  },
  slashErrorHint: {
    color: COLORS.dangerSoft,
    fontSize: 11,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  slashRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 7,
    gap: 8,
  },
  slashTrigger: {
    color: COLORS.accent,
    fontSize: 13,
    fontWeight: "700",
  },
  slashDesc: {
    flex: 1,
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  slashSource: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  slashCreateRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderTopColor: COLORS.surfaceAlt,
    borderTopWidth: 1,
    gap: 6,
  },
  slashCreateText: {
    color: COLORS.accent,
    fontSize: 12,
    fontWeight: "600",
  },
});
