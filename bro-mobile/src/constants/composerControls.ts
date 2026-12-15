import { COLORS } from "../theme";
import type { RecorderStatus } from "../services/voiceLifecycle";
import type { VoiceFlowState } from "../services/voiceSignals";

export type ComposerRightActionId = "clear" | "send" | "stop";

export type ComposerRightActionIconName = "close" | "arrow-up" | "stop";

export type ComposerRightActionVariant = "icon" | "send" | "cancel";

export type PrimaryComposerControlId = "stop" | "send" | "mic";

export interface ComposerRightActionConfig {
  id: ComposerRightActionId;
  label: string;
  icon: ComposerRightActionIconName;
  iconSize: number;
  iconColor: string;
  accessibilityLabel: string;
  variant: ComposerRightActionVariant;
  visibleWhen: "draft" | "running";
}

export interface ComposerControlModeState {
  taskRunning: boolean;
  draft: string;
  voiceStatus: RecorderStatus;
  voiceFlowState: VoiceFlowState;
  speaking: boolean;
}

export const COMPOSER_RIGHT_ACTIONS: readonly ComposerRightActionConfig[] = [
  {
    id: "clear",
    label: "Clear",
    icon: "close",
    iconSize: 18,
    iconColor: COLORS.textSecondary,
    accessibilityLabel: "Clear draft",
    variant: "icon",
    visibleWhen: "draft",
  },
  {
    id: "send",
    label: "Send",
    icon: "arrow-up",
    iconSize: 18,
    iconColor: COLORS.textOnAccent,
    accessibilityLabel: "Send prompt",
    variant: "send",
    visibleWhen: "draft",
  },
  {
    id: "stop",
    label: "Stop",
    icon: "stop",
    iconSize: 16,
    iconColor: COLORS.textPrimary,
    accessibilityLabel: "Cancel running task",
    variant: "cancel",
    visibleWhen: "running",
  },
];

export const COMPOSER_RIGHT_ACTION_BY_ID: Record<
  ComposerRightActionId,
  ComposerRightActionConfig
> = {
  clear: COMPOSER_RIGHT_ACTIONS[0],
  send: COMPOSER_RIGHT_ACTIONS[1],
  stop: COMPOSER_RIGHT_ACTIONS[2],
};

/** Return true when active listening, TTS playback, or voice flow owns the composer. */
export function isComposerSpeakingMode(
  state: Pick<ComposerControlModeState, "voiceStatus" | "voiceFlowState" | "speaking">,
): boolean {
  return (
    state.speaking ||
    state.voiceFlowState !== "normal" ||
    state.voiceStatus === "listening" ||
    state.voiceStatus === "recording" ||
    state.voiceStatus === "transcribing" ||
    state.voiceStatus === "loading_model"
  );
}

/** Resolve the single primary circular action button ("stop" | "send" | "mic"). */
export function resolvePrimaryComposerControl(
  state: ComposerControlModeState,
): PrimaryComposerControlId {
  if (state.taskRunning) {
    return "stop";
  }
  if (!isComposerSpeakingMode(state) && state.draft.trim().length > 0) {
    return "send";
  }
  return "mic";
}

/** Show Clear (X) only in Typing Mode when a non-empty draft is present and idle. */
export function shouldShowClearControl(state: ComposerControlModeState): boolean {
  return !state.taskRunning && !isComposerSpeakingMode(state) && state.draft.trim().length > 0;
}

export type MicIconName =
  | "mic"
  | "mic-off"
  | "volume-high"
  | "sparkles"
  | "checkmark"
  | "hand-left"
  | "create"
  | "hourglass"
  | "options";

export const COMPOSER_MIC_CONTROL = {
  id: "mic",
  iconSize: 20,
  icons: {
    speaking: "volume-high",
    paused: "mic-off",
    polishing: "sparkles",
    confirmSend: "checkmark",
    confirmStop: "hand-left",
    modelSelection: "options",
    editInstruction: "create",
    loadingModel: "hourglass",
    active: "mic",
    idle: "mic-off",
  },
  accessibilityLabels: {
    speaking: "Tap to stop speaking",
    confirmSend: "Tap to confirm sending draft",
    loadingModel: "Loading Mic",
    paused: "Resume Mic",
    active: "Pause Mic",
    idle: "Start Mic",
  },
} as const;
