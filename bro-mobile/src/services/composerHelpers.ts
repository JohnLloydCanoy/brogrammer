import {
  COMPOSER_MIC_CONTROL,
  type MicIconName,
} from "../constants/composerControls";
import { validateCommand } from "./validation";
import {
  isModelSelectionState,
  type MicStatusPill,
  type VoiceFlowState,
} from "./voiceSignals";
import type { RecorderStatus } from "./voiceLifecycle";
import type { CommandMode } from "../types/protocol";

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
  micPill: MicStatusPill,
  voiceStatus: RecorderStatus,
  flowState: VoiceFlowState,
  speaking: boolean,
): MicIconName {
  const { icons } = COMPOSER_MIC_CONTROL;
  if (speaking) {
    return icons.speaking;
  }
  if (voiceStatus === "paused") {
    return icons.paused;
  }
  if (flowState === "polishing_send" || micPill.shortLabel === "Polishing") {
    return icons.polishing;
  }
  if (flowState === "confirm_send") {
    return icons.confirmSend;
  }
  if (flowState === "confirm_stop" || flowState === "confirm_stop_session") {
    return icons.confirmStop;
  }
  if (isModelSelectionState(flowState)) {
    return icons.modelSelection;
  }
  if (flowState === "edit_instruction") {
    return icons.editInstruction;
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
  speaking: boolean,
): string {
  const { accessibilityLabels } = COMPOSER_MIC_CONTROL;
  if (speaking) {
    return accessibilityLabels.speaking;
  }
  if (flowState === "confirm_send") {
    return accessibilityLabels.confirmSend;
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
      params.speaking,
    ),
    label: params.micPill.label,
    accessibilityLabel: resolveMicAccessibilityLabel(
      params.voiceStatus,
      params.flowState,
      params.speaking,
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
}): ComposerSubmitResult {
  if (params.taskRunning) {
    return { dispatched: false, shouldClearDraft: false, error: null };
  }
  const result = validateCommand(params.draft, params.mode);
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
