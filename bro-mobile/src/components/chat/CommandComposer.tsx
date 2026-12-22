import { useEffect, useMemo, useRef, useState, type ComponentRef, type RefObject } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { COLORS, COMMON_UI, RADII } from "../../theme";
import {
  ActionMenu,
  InputPill,
  SuggestionTray,
  type ActionMenuAnchor,
  type ActionMenuItem,
} from "../ui";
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
} from "../../services/ui/composerHelpers";
import {
  applyFileMentionToDraft,
  extractTrailingMentionQuery,
  filterMentionFiles,
  getMaxCommandChars,
  stripTrailingMentionToken,
  type ValidationResult,
} from "../../services/ui/validation";
import {
  applySlashCommandToDraft,
  extractLeadingSlashQuery,
  filterSlashCommands,
} from "../../services/session/slashCommands";
import type { RecorderStatus } from "../../services/voice/voiceLifecycle";
import {
  resolveComposerBanner,
  type ComposerBannerActionKind,
} from "../../services/voice/voiceMicGate";
import type { MicStatusPill, VoiceFlowState } from "../../services/voice/voiceSignals";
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
  onRefreshContextFiles?: () => void;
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
  validateDraft?: (raw: string) => ValidationResult;
  onSend: (cleanedText: string) => boolean;
  onCancelTask: () => void;
  onEmptyBackspace?: () => void;
  onEmptyEnter?: () => void;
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
  onRefreshContextFiles,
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
  validateDraft,
  onSend,
  onCancelTask,
  onEmptyBackspace,
  onEmptyEnter,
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
        image: true,
        file: true,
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
        if (option.id === "files") {
          return {
            id: option.id,
            label: option.label,
            icon: option.icon,
            accessibilityLabel: "Browse project files",
            onPress: () => onOpenFileTree?.(),
          };
        }
        return {
          id: option.id,
          label: option.label,
          icon: option.icon,
          accessibilityLabel: option.label,
          onPress: () => {},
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
  const mentionQuery = useMemo(
    () => (mode === "agent" && slashQuery === null ? extractTrailingMentionQuery(draft) : null),
    [mode, slashQuery, draft],
  );
  const mentionOpenRef = useRef(false);
  useEffect(() => {
    const isOpen = mentionQuery !== null;
    if (isOpen && !mentionOpenRef.current && contextFiles.length === 0) {
      onRefreshContextFiles?.();
    }
    mentionOpenRef.current = isOpen;
  }, [mentionQuery, contextFiles.length, onRefreshContextFiles]);
  const mentionSuggestions = useMemo(
    () => (mentionQuery !== null ? filterMentionFiles(mentionQuery, contextFiles) : []),
    [mentionQuery, contextFiles],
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
    const outcome = trySubmitComposerDraft({ draft, mode, taskRunning, onSend, validateDraft });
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
        <SuggestionTray
          items={slashSuggestions.map((item) => ({
            key: `${item.source}:${item.name}`,
            label: item.trigger,
            description: item.description || item.kind,
            accessibilityLabel: `Insert ${item.trigger}`,
            onPress: () => {
              setValidationError(null);
              onDraftChange(applySlashCommandToDraft(draft, item.trigger));
            },
          }))}
          highlightQuery={slashQuery}
          highlightPrefix="/"
          errorText={
            slashCommandsError ? `Host commands unavailable (${slashCommandsError})` : null
          }
          footerAction={
            onOpenSlashCommands
              ? {
                  label: "New skill or browse all...",
                  icon: "add-circle-outline",
                  accessibilityLabel: "Create new skill",
                  onPress: () => onOpenSlashCommands("create"),
                }
              : undefined
          }
        />
      ) : mentionQuery !== null && (mentionSuggestions.length > 0 || Boolean(onOpenFileTree)) ? (
        <SuggestionTray
          items={mentionSuggestions.map((file) => {
            const slashIdx = Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\"));
            const basename = slashIdx >= 0 ? file.slice(slashIdx + 1) : file;
            const parentDir = slashIdx >= 0 ? file.slice(0, slashIdx) : undefined;
            return {
              key: file,
              label: `@${basename}`,
              description: parentDir,
              accessibilityLabel: `Mention ${file}`,
              onPress: () => {
                setValidationError(null);
                onDraftChange(applyFileMentionToDraft(draft, file, "@"));
              },
            };
          })}
          highlightQuery={mentionQuery}
          highlightPrefix="@"
          emptyText={
            mentionSuggestions.length === 0 ? "No matching project files." : null
          }
          footerAction={
            onOpenFileTree
              ? {
                  label: "Browse all project files...",
                  icon: "folder-open-outline",
                  accessibilityLabel: "Browse all project files",
                  onPress: () => {
                    onDraftChange(stripTrailingMentionToken(draft));
                    onOpenFileTree();
                  },
                }
              : undefined
          }
        />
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

      <InputPill
        containerRef={plusBtnRef}
        inputRef={inputRef}
        value={draft}
        maxLength={maxChars}
        placeholder={mode === "shell" ? "Run shell command..." : "Ask Brogrammer..."}
        autoCapitalize="none"
        autoCorrect={mode === "agent"}
        multiline={!onEmptyEnter}
        returnKeyType={onEmptyEnter ? "send" : undefined}
        submitBehavior={onEmptyEnter ? "submit" : undefined}
        onSubmitEditing={
          onEmptyEnter
            ? () => {
                if (draft.trim().length > 0) {
                  handleSend();
                } else {
                  onEmptyEnter();
                }
              }
            : undefined
        }
        onChangeText={(value) => {
          setValidationError(null);
          onDraftChange(value);
        }}
        onKeyPress={(event) => {
          if (event.nativeEvent.key === "Backspace" && draft.length === 0) {
            onEmptyBackspace?.();
          }
        }}
        showClear={showClear}
        onClear={handleClearDraft}
        leftSlot={
          visiblePlusOptions.length > 0 ? (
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
          ) : null
        }
        rightSlot={
          primaryControl === "stop" ? (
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
                color={COLORS.textOnAccent}
              />
            </Pressable>
          )
        }
      />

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
    backgroundColor: COLORS.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  disabledBtn: {
    opacity: 0.45,
  },
});
