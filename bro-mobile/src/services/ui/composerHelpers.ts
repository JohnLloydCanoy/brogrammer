import {
  COMPOSER_MIC_CONTROL,
  type MicIconName,
} from "../../constants/composerControls";
import { validateCommand, type ValidationResult } from "./validation";
import {
  type MicStatusPill,
  type VoiceFlowState,
} from "../voice/voiceSignals";
import type { RecorderStatus } from "../voice/voiceLifecycle";
import type { CommandMode, TerminalProvider } from "../../types/protocol";

export type { MicIconName };

export interface MicButtonPresentation {
  iconName: MicIconName;
  label: string;
  accessibilityLabel: string;
  bgColor: string;
  ringColor: string;
  accentColor: string;
  disabled: boolean;
}

export interface ComposerSubmitResult {
  dispatched: boolean;
  shouldClearDraft: boolean;
  error: string | null;
}

/** Return true when non-empty draft actions (Clear & Send) should be visible. */
export function shouldShowDraftActions(draft: string, taskRunning: boolean): boolean {
  return draft.trim().length > 0 && !taskRunning;
}

/** Show the character counter once a draft reaches 80% of the mode limit. */
export function shouldShowCharCounter(draftLength: number, maxChars: number): boolean {
  return maxChars > 0 && draftLength >= Math.floor(maxChars * 0.8);
}

/** Show the live voice status indicator row whenever mic or flow state is active. */
export function shouldShowVoiceStatusRow(
  voiceStatus: RecorderStatus,
  flowState: VoiceFlowState,
  speaking: boolean,
): boolean {
  return speaking || flowState !== "normal" || voiceStatus !== "idle";
}

/** Build the accessibility label for the icon-only "+" conversation plans trigger. */
export function getPlansButtonAccessibilityLabel(planCount: number): string {
  return planCount > 0 ? `Open conversation plans (${planCount})` : "Open conversation plans";
}

function resolveMicIconName(
  _micPill: MicStatusPill,
  voiceStatus: RecorderStatus,
  flowState: VoiceFlowState,
): MicIconName {
  const { icons } = COMPOSER_MIC_CONTROL;
  if (voiceStatus === "paused") {
    return icons.paused;
  }
  if (flowState === "confirm_send") {
    return icons.confirmSend;
  }
  if (flowState === "confirm_end_session") {
    return icons.confirmStop;
  }
  if (voiceStatus === "loading_model") {
    return icons.loadingModel;
  }
  if (
    voiceStatus === "listening" ||
    voiceStatus === "recording" ||
    voiceStatus === "transcribing"
  ) {
    return icons.active;
  }
  return icons.idle;
}

function resolveMicAccessibilityLabel(
  voiceStatus: RecorderStatus,
  flowState: VoiceFlowState,
): string {
  const { accessibilityLabels } = COMPOSER_MIC_CONTROL;
  if (flowState === "confirm_send") {
    return accessibilityLabels.confirmSend;
  }
  if (flowState === "confirm_end_session") {
    return accessibilityLabels.confirmEnd;
  }
  if (voiceStatus === "loading_model") {
    return accessibilityLabels.loadingModel;
  }
  if (voiceStatus === "paused") {
    return accessibilityLabels.paused;
  }
  if (
    voiceStatus === "listening" ||
    voiceStatus === "recording" ||
    voiceStatus === "transcribing"
  ) {
    return accessibilityLabels.active;
  }
  return accessibilityLabels.idle;
}

/** Map voice and recorder state onto the circular center mic button appearance. */
export function getMicButtonPresentation(params: {
  micPill: MicStatusPill;
  voiceStatus: RecorderStatus;
  flowState: VoiceFlowState;
  speaking: boolean;
  hasToggleHandler: boolean;
}): MicButtonPresentation {
  return {
    iconName: resolveMicIconName(
      params.micPill,
      params.voiceStatus,
      params.flowState,
    ),
    label: params.micPill.label,
    accessibilityLabel: resolveMicAccessibilityLabel(
      params.voiceStatus,
      params.flowState,
    ),
    bgColor: params.micPill.bgColor,
    ringColor: params.micPill.ringColor,
    accentColor: params.micPill.color,
    disabled: !params.hasToggleHandler || params.voiceStatus === "loading_model",
  };
}

/** Validate and submit a draft, keeping the draft intact if sending fails. */
export function trySubmitComposerDraft(params: {
  draft: string;
  mode: CommandMode;
  taskRunning: boolean;
  onSend: (cleanedText: string) => boolean;
  validateDraft?: (raw: string) => ValidationResult;
}): ComposerSubmitResult {
  if (params.taskRunning) {
    return { dispatched: false, shouldClearDraft: false, error: null };
  }
  const result = params.validateDraft
    ? params.validateDraft(params.draft)
    : validateCommand(params.draft, params.mode);
  if (!result.valid) {
    return {
      dispatched: false,
      shouldClearDraft: false,
      error: result.error ?? "Invalid input.",
    };
  }
  const sent = params.onSend(result.cleaned);
  if (!sent) {
    return {
      dispatched: false,
      shouldClearDraft: false,
      error: "Not connected to laptop host. Draft kept.",
    };
  }
  return { dispatched: true, shouldClearDraft: true, error: null };
}

/** Return true when the composer can submit text and/or staged attachments. */
export function canSubmitComposer(
  draft: string,
  attachmentCount: number,
  isExited: boolean,
  uploading: boolean,
): boolean {
  if (isExited || uploading) {
    return false;
  }
  return draft.trim().length > 0 || attachmentCount > 0;
}

/** Format the optimistic user bubble text when sending device attachments. */
export function formatOptimisticAttachmentInput(
  text: string,
  attachments: readonly { name: string }[],
): string {
  const trimmed = text.trim();
  if (attachments.length === 0) {
    return trimmed;
  }
  const label =
    attachments.length === 1
      ? `[${attachments[0].name}]`
      : `[${attachments.length} attachments]`;
  return trimmed ? `${label} ${trimmed}` : label;
}

export interface HeaderMenuItemSpec {
  id: string;
  label: string;
  icon:
    | "folder-open-outline"
    | "image-outline"
    | "document-attach-outline"
    | "document-text-outline"
    | "terminal-outline";
  badgeCount?: number;
  accessibilityLabel: string;
  onPress: () => void;
}

/** Build ordered SessionHeader ActionMenu items (Project Files, Images, Files, Plans, Slash Commands). */
export function buildSessionHeaderMenuItems(params: {
  projectName: string;
  activeProvider: TerminalProvider;
  planCount: number;
  onOpenFileTree: () => void;
  onPickImages?: () => void;
  onPickFiles?: () => void;
  onOpenPlans?: () => void;
  onOpenSlashCommands?: () => void;
}): HeaderMenuItemSpec[] {
  const items: HeaderMenuItemSpec[] = [
    {
      id: "files",
      label: "Project Files",
      icon: "folder-open-outline",
      accessibilityLabel: `Browse files in ${params.projectName}`,
      onPress: params.onOpenFileTree,
    },
  ];
  if (params.onPickImages) {
    items.push({
      id: "attach-images",
      label: "Images",
      icon: "image-outline",
      accessibilityLabel: "Attach images from device",
      onPress: params.onPickImages,
    });
  }
  if (params.onPickFiles) {
    items.push({
      id: "attach-files",
      label: "Files",
      icon: "document-attach-outline",
      accessibilityLabel: "Attach files from device",
      onPress: params.onPickFiles,
    });
  }
  if (params.onOpenPlans) {
    items.push({
      id: "plans",
      label: "Plans",
      icon: "document-text-outline",
      badgeCount: params.planCount,
      accessibilityLabel:
        params.planCount > 0 ? `Open plans (${params.planCount})` : "Open plans",
      onPress: params.onOpenPlans,
    });
  }
  if (params.activeProvider !== "shell" && params.onOpenSlashCommands) {
    items.push({
      id: "slash",
      label: "Slash Commands",
      icon: "terminal-outline",
      accessibilityLabel: "Open slash commands",
      onPress: params.onOpenSlashCommands,
    });
  }
  return items;
}
