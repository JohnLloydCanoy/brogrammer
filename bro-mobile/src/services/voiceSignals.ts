import type { CommandMode } from "../types/protocol";
import { getMaxCommandChars } from "./validation";
import type { RecorderStatus } from "./voiceLifecycle";

export const CONFIRM_TIMEOUT_MS = 10_000;

export const VOICE_CUES = {
  sendConfirm: "Are we confirming send?",
  editPrompt: "Got it, what should I change?",
  planMode: "Plan mode ready.",
  shellMode: "Switched to Shell mode.",
  agentMode: "Switched to Agent mode.",
  cleared: "Draft cleared, go ahead.",
  cancelled: "Cancelled, back to listening.",
  stopConfirm: "Are you sure you want to stop?",
  stopSessionConfirm: "Are you sure you want to stop this session now?",
  confirmTimeout: "Confirmation timed out, back to listening.",
  emptyDraft: "Your draft is empty.",
} as const;

export type VoiceFlowState =
  | "normal"
  | "edit_instruction"
  | "confirm_send"
  | "confirm_stop"
  | "confirm_stop_session";

export type VoiceEffect =
  | { type: "set_draft"; draft: string }
  | { type: "set_mode"; mode: CommandMode }
  | { type: "dispatch_command"; text: string; mode: CommandMode }
  | { type: "request_edit_revision"; currentDraft: string; editInstruction: string }
  | { type: "stop_active" }
  | { type: "stop_session_now" };

export interface VoiceStateSnapshot {
  flowState: VoiceFlowState;
  draft: string;
  mode: CommandMode;
  planPrefixArmed: boolean;
  confirmExpiresAt: number | null;
}

export interface VoiceTransitionResult {
  nextState: VoiceStateSnapshot;
  effects: VoiceEffect[];
  spokenCue?: string;
}

export interface MicStatusPill {
  label: string;
  color: string;
  bgColor: string;
}

export function createVoiceState(mode: CommandMode = "shell"): VoiceStateSnapshot {
  return {
    flowState: "normal",
    draft: "",
    mode,
    planPrefixArmed: false,
    confirmExpiresAt: null,
  };
}

export function normalizeUtterance(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[.,!?;:'"()-]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatPairingGreeting(displayName?: string): string {
  const clean = displayName?.trim() ?? "";
  return clean ? `Paired and listening, ${clean}.` : "Paired and listening.";
}

export function expireVoiceConfirmation(
  state: VoiceStateSnapshot,
  now: number,
): VoiceTransitionResult | null {
  const awaitingConfirm =
    state.flowState === "confirm_send" ||
    state.flowState === "confirm_stop" ||
    state.flowState === "confirm_stop_session";
  if (!awaitingConfirm || state.confirmExpiresAt === null || now < state.confirmExpiresAt) {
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
  };
}

function formatPlanDraft(rawText: string, mode: CommandMode): string {
  const trimmed = rawText.trim();
  const maxChars = getMaxCommandChars(mode);
  if (!trimmed) {
    return "";
  }
  const prefixed = /^\/plan(?:\s|$)/i.test(trimmed) ? trimmed : `/plan ${trimmed}`;
  return prefixed.slice(0, maxChars);
}

function handleConfirmationUtterance(
  state: VoiceStateSnapshot,
  normalized: string,
): VoiceTransitionResult {
  if (normalized === "cancel" || normalized === "no") {
    return {
      nextState: { ...state, flowState: "normal", confirmExpiresAt: null },
      effects: [],
      spokenCue: VOICE_CUES.cancelled,
    };
  }
  if (
    state.flowState === "confirm_send" &&
    (normalized === "yes i want to send" || normalized === "yes i want to sent")
  ) {
    return {
      nextState: {
        ...state,
        flowState: "normal",
        draft: "",
        planPrefixArmed: false,
        confirmExpiresAt: null,
      },
      effects: [{ type: "dispatch_command", text: state.draft, mode: state.mode }],
    };
  }
  if (state.flowState === "confirm_stop" && normalized === "yes i want to stop") {
    return {
      nextState: { ...state, flowState: "normal", confirmExpiresAt: null },
      effects: [{ type: "stop_active" }],
    };
  }
  if (
    state.flowState === "confirm_stop_session" &&
    normalized === "yes stop this session now"
  ) {
    return {
      nextState: { ...state, flowState: "normal", confirmExpiresAt: null },
      effects: [{ type: "stop_session_now" }],
    };
  }
  return { nextState: state, effects: [] };
}

function handlePlanModeSignal(
  state: VoiceStateSnapshot,
  trimmedRaw: string,
): VoiceTransitionResult {
  const extraPrompt = trimmedRaw.replace(/^plan\s+mode[.,!?;:'"()-]*\s*/i, "").trim();
  const baseText = [state.draft.trim(), extraPrompt].filter(Boolean).join(" ");
  const formatted = formatPlanDraft(baseText, state.mode);
  if (!formatted) {
    return {
      nextState: { ...state, planPrefixArmed: true },
      effects: [],
      spokenCue: VOICE_CUES.planMode,
    };
  }
  return {
    nextState: { ...state, draft: formatted, planPrefixArmed: false },
    effects: [{ type: "set_draft", draft: formatted }],
    spokenCue: VOICE_CUES.planMode,
  };
}

function handleNormalUtterance(
  state: VoiceStateSnapshot,
  trimmedRaw: string,
  normalized: string,
  now: number,
): VoiceTransitionResult {
  if (normalized === "stop this session now") {
    return {
      nextState: {
        ...state,
        flowState: "confirm_stop_session",
        confirmExpiresAt: now + CONFIRM_TIMEOUT_MS,
      },
      effects: [],
      spokenCue: VOICE_CUES.stopSessionConfirm,
    };
  }
  if (normalized === "stop") {
    return {
      nextState: {
        ...state,
        flowState: "confirm_stop",
        confirmExpiresAt: now + CONFIRM_TIMEOUT_MS,
      },
      effects: [],
      spokenCue: VOICE_CUES.stopConfirm,
    };
  }
  if (normalized === "send" || normalized === "sent") {
    if (!state.draft.trim()) {
      return { nextState: state, effects: [], spokenCue: VOICE_CUES.emptyDraft };
    }
    return {
      nextState: {
        ...state,
        flowState: "confirm_send",
        confirmExpiresAt: now + CONFIRM_TIMEOUT_MS,
      },
      effects: [],
      spokenCue: VOICE_CUES.sendConfirm,
    };
  }
  if (normalized === "edit") {
    if (!state.draft.trim()) {
      return { nextState: state, effects: [], spokenCue: VOICE_CUES.emptyDraft };
    }
    return {
      nextState: { ...state, flowState: "edit_instruction", confirmExpiresAt: null },
      effects: [],
      spokenCue: VOICE_CUES.editPrompt,
    };
  }
  if (normalized === "plan mode" || normalized.startsWith("plan mode ")) {
    return handlePlanModeSignal(state, trimmedRaw);
  }
  if (normalized === "shell mode") {
    return {
      nextState: { ...state, mode: "shell" },
      effects: [{ type: "set_mode", mode: "shell" }],
      spokenCue: VOICE_CUES.shellMode,
    };
  }
  if (normalized === "agent mode") {
    return {
      nextState: { ...state, mode: "agent" },
      effects: [{ type: "set_mode", mode: "agent" }],
      spokenCue: VOICE_CUES.agentMode,
    };
  }
  if (normalized === "clear" || normalized === "start over") {
    return {
      nextState: { ...state, draft: "", planPrefixArmed: false },
      effects: [{ type: "set_draft", draft: "" }],
      spokenCue: VOICE_CUES.cleared,
    };
  }
  if (normalized === "cancel" || normalized === "no") {
    return { nextState: state, effects: [], spokenCue: VOICE_CUES.cancelled };
  }

  const maxChars = getMaxCommandChars(state.mode);
  const baseDraft = state.draft.trim() ? `${state.draft.trimEnd()} ${trimmedRaw}` : trimmedRaw;
  const formatted =
    state.planPrefixArmed && !state.draft.trim()
      ? formatPlanDraft(trimmedRaw, state.mode)
      : baseDraft.slice(0, maxChars);

  return {
    nextState: { ...state, draft: formatted, planPrefixArmed: false },
    effects: [{ type: "set_draft", draft: formatted }],
  };
}

export function processVoiceUtterance(
  state: VoiceStateSnapshot,
  rawUtterance: string,
  now: number,
): VoiceTransitionResult {
  const expired = expireVoiceConfirmation(state, now);
  if (expired) {
    return expired;
  }

  const trimmedRaw = rawUtterance.trim();
  const normalized = normalizeUtterance(trimmedRaw);
  if (!normalized) {
    return { nextState: state, effects: [] };
  }

  if (
    state.flowState === "confirm_send" ||
    state.flowState === "confirm_stop" ||
    state.flowState === "confirm_stop_session"
  ) {
    return handleConfirmationUtterance(state, normalized);
  }

  if (state.flowState === "edit_instruction") {
    if (normalized === "cancel" || normalized === "no") {
      return {
        nextState: { ...state, flowState: "normal" },
        effects: [],
        spokenCue: VOICE_CUES.cancelled,
      };
    }
    return {
      nextState: { ...state, flowState: "normal" },
      effects: [
        {
          type: "request_edit_revision",
          currentDraft: state.draft,
          editInstruction: trimmedRaw,
        },
      ],
    };
  }

  return handleNormalUtterance(state, trimmedRaw, normalized, now);
}

export function getMicStatusPill(params: {
  recorderStatus: RecorderStatus;
  flowState: VoiceFlowState;
  speaking: boolean;
  remainingSec: number;
}): MicStatusPill {
  if (params.speaking) {
    return { label: "Speaking", color: "#38BDF8", bgColor: "#082F49" };
  }
  if (params.recorderStatus === "paused") {
    return { label: "Paused", color: "#94A3B8", bgColor: "#1E293B" };
  }
  if (params.flowState === "confirm_send") {
    return {
      label: `Confirm Send (${Math.max(1, params.remainingSec)}s)`,
      color: "#FBBF24",
      bgColor: "#451A03",
    };
  }
  if (params.flowState === "confirm_stop" || params.flowState === "confirm_stop_session") {
    return {
      label: `Confirm Stop (${Math.max(1, params.remainingSec)}s)`,
      color: "#FB7185",
      bgColor: "#3F1D2B",
    };
  }
  if (params.flowState === "edit_instruction") {
    return { label: "Edit Mode", color: "#C084FC", bgColor: "#2E1065" };
  }
  if (params.recorderStatus === "loading_model") {
    return { label: "Loading Mic", color: "#FBBF24", bgColor: "#451A03" };
  }
  if (
    params.recorderStatus === "listening" ||
    params.recorderStatus === "recording" ||
    params.recorderStatus === "transcribing"
  ) {
    return { label: "Listening", color: "#34D399", bgColor: "#022C22" };
  }
  return { label: "Mic Off", color: "#64748B", bgColor: "#1E293B" };
}
