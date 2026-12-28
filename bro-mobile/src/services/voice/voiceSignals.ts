import type { VoiceConfirmationDecision } from "../../constants/voiceAgentRules";
import { COLORS } from "../../theme";
import type { CommandMode } from "../../types/protocol";
import type { RecorderStatus } from "./voiceLifecycle";

export const CONFIRM_TIMEOUT_MS = 12_000;

export const VOICE_CUES = {
  sendConfirm: "Are we confirming send?",
  endSessionConfirm: "Are you sure you want to end this session?",
  confirmTimeout: "Confirmation timed out, back to listening.",
  cancelled: "Cancelled, back to listening.",
  editReady: "Back to listening — tell me what to change.",
  emptyDraft: "Your draft is empty.",
  taskAlreadyRunning: "A task is already running. Wait or cancel it first.",
} as const;

export type VoiceFlowState = "normal" | "confirm_send" | "confirm_end_session";

export type VoiceConfirmEffect =
  | { type: "dispatch_command"; text: string; mode: CommandMode }
  | { type: "end_session_now" };

export interface VoiceStateSnapshot {
  flowState: VoiceFlowState;
  draft: string;
  mode: CommandMode;
  confirmExpiresAt: number | null;
}

export interface VoiceTransitionResult {
  nextState: VoiceStateSnapshot;
  effects: VoiceConfirmEffect[];
  spokenCue?: string;
  notice?: string;
}

export type MicVisualTone = "calm" | "active" | "caution" | "danger" | "muted";

export interface MicStatusPill {
  label: string;
  shortLabel: string;
  color: string;
  bgColor: string;
  ringColor: string;
  tone: MicVisualTone;
}

export function createVoiceState(mode: CommandMode = "agent"): VoiceStateSnapshot {
  return {
    flowState: "normal",
    draft: "",
    mode,
    confirmExpiresAt: null,
  };
}

function isAwaitingConfirmation(flowState: VoiceFlowState): boolean {
  return flowState === "confirm_send" || flowState === "confirm_end_session";
}

/** Arm the 12-second confirmation timeout once the prompt TTS finishes playing. */
export function armVoiceConfirmation(
  state: VoiceStateSnapshot,
  now: number,
): VoiceStateSnapshot {
  if (!isAwaitingConfirmation(state.flowState)) {
    return state;
  }
  return {
    ...state,
    confirmExpiresAt: now + CONFIRM_TIMEOUT_MS,
  };
}

/** Auto-cancel a pending confirmation back to normal listening once 12s elapses. */
export function expireVoiceConfirmation(
  state: VoiceStateSnapshot,
  now: number,
): VoiceTransitionResult | null {
  if (
    !isAwaitingConfirmation(state.flowState) ||
    state.confirmExpiresAt === null ||
    now < state.confirmExpiresAt
  ) {
    return null;
  }
  return {
    nextState: {
      ...state,
      flowState: "normal",
      confirmExpiresAt: null,
    },
    effects: [],
    spokenCue: VOICE_CUES.confirmTimeout,
    notice: "Confirmation timed out.",
  };
}

/** Apply a GBNF-classified confirmation decision (`approve` | `cancel` | `edit` | `no_op`). */
export function applyConfirmationDecision(
  state: VoiceStateSnapshot,
  decision: VoiceConfirmationDecision,
  taskRunning: boolean,
): VoiceTransitionResult {
  if (!isAwaitingConfirmation(state.flowState) || decision === "no_op") {
    return { nextState: state, effects: [] };
  }

  if (decision === "cancel") {
    return {
      nextState: {
        ...state,
        flowState: "normal",
        confirmExpiresAt: null,
      },
      effects: [],
      spokenCue: VOICE_CUES.cancelled,
      notice: "Cancelled.",
    };
  }

  if (decision === "edit") {
    return {
      nextState: {
        ...state,
        flowState: "normal",
        confirmExpiresAt: null,
      },
      effects: [],
      spokenCue: VOICE_CUES.editReady,
      notice: "Edit draft — listening.",
    };
  }

  if (state.flowState === "confirm_end_session") {
    return {
      nextState: {
        ...state,
        flowState: "normal",
        confirmExpiresAt: null,
      },
      effects: [{ type: "end_session_now" }],
    };
  }

  if (taskRunning) {
    return {
      nextState: {
        ...state,
        flowState: "normal",
        confirmExpiresAt: null,
      },
      effects: [],
      spokenCue: VOICE_CUES.taskAlreadyRunning,
      notice: VOICE_CUES.taskAlreadyRunning,
    };
  }

  if (!state.draft.trim()) {
    return {
      nextState: {
        ...state,
        flowState: "normal",
        confirmExpiresAt: null,
      },
      effects: [],
      spokenCue: VOICE_CUES.emptyDraft,
      notice: VOICE_CUES.emptyDraft,
    };
  }

  return {
    nextState: {
      ...state,
      flowState: "normal",
      draft: "",
      confirmExpiresAt: null,
    },
    effects: [{ type: "dispatch_command", text: state.draft, mode: state.mode }],
  };
}

/** Confirm sending immediately when the user taps the Confirm Send mic button. */
export function confirmSendManually(
  state: VoiceStateSnapshot,
  taskRunning: boolean,
): VoiceTransitionResult {
  if (state.flowState !== "confirm_send") {
    return { nextState: state, effects: [] };
  }
  return applyConfirmationDecision(state, "approve", taskRunning);
}

export function formatPairingGreeting(displayName?: string): string {
  const clean = displayName?.trim() ?? "";
  return clean ? `Paired and listening, ${clean}.` : "Paired and listening.";
}

function makeMicPill(
  label: string,
  shortLabel: string,
  color: string,
  bgColor: string,
  tone: MicVisualTone,
  ringColor = color,
): MicStatusPill {
  return { label, shortLabel, color, bgColor, ringColor, tone };
}

export function getMicStatusPill(params: {
  recorderStatus: RecorderStatus;
  flowState: VoiceFlowState;
  speaking: boolean;
  remainingSec: number;
  isSpeechActive?: boolean;
  interimTranscript?: string;
}): MicStatusPill {
  if (params.speaking) {
    return makeMicPill("Speaking", "Speaking", COLORS.info, COLORS.infoBg, "active");
  }
  if (params.recorderStatus === "paused") {
    return makeMicPill(
      "Paused",
      "Paused",
      COLORS.textMuted,
      COLORS.surfaceElevated,
      "muted",
      COLORS.textSubtle,
    );
  }
  const displaySec =
    params.remainingSec > 0 ? params.remainingSec : Math.round(CONFIRM_TIMEOUT_MS / 1000);
  if (params.flowState === "confirm_send") {
    return makeMicPill(
      `Confirm Send (${displaySec}s)`,
      `Send (${displaySec}s)`,
      COLORS.warningBright,
      COLORS.warningBg,
      "caution",
    );
  }
  if (params.flowState === "confirm_end_session") {
    return makeMicPill(
      `Confirm End (${displaySec}s)`,
      `End (${displaySec}s)`,
      COLORS.dangerLight,
      COLORS.dangerBg,
      "danger",
    );
  }
  if (params.recorderStatus === "loading_model") {
    return makeMicPill(
      "Loading Mic",
      "Loading",
      COLORS.warningBright,
      COLORS.warningBg,
      "caution",
    );
  }
  if (params.recorderStatus === "transcribing") {
    return makeMicPill("Thinking...", "Thinking", COLORS.info, COLORS.infoBg, "active");
  }
  if (
    params.recorderStatus === "listening" ||
    params.recorderStatus === "recording"
  ) {
    const interim = params.interimTranscript?.trim() ?? "";
    if (interim) {
      const preview =
        interim.length > 42 ? `${interim.slice(0, 39)}...` : interim;
      return makeMicPill(
        `Hearing: "${preview}"`,
        "Hearing",
        COLORS.success,
        COLORS.successBgDeep,
        "active",
      );
    }
    if (params.isSpeechActive) {
      return makeMicPill(
        "Hearing...",
        "Hearing",
        COLORS.success,
        COLORS.successBgDeep,
        "active",
      );
    }
    return makeMicPill(
      "Listening",
      "Listening",
      COLORS.success,
      COLORS.successBgDeep,
      "calm",
    );
  }
  return makeMicPill(
    "Mic Off",
    "Mic Off",
    COLORS.textSubtle,
    COLORS.surfaceElevated,
    "muted",
    COLORS.borderMuted,
  );
}
