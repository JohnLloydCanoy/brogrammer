import type { CommandMode } from "../types/protocol";
import { getMaxCommandChars } from "./validation";
import type { RecorderStatus } from "./voiceLifecycle";

export const CONFIRM_TIMEOUT_MS = 10_000;

export const VOICE_CUES = {
  sendConfirm: "Are we confirming send?",
  sendConfirmPolished: "Prompt polished. Are we confirming send?",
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
  taskAlreadyRunning: "A task is already running. Wait or say Stop.",
  noShellCommand: "No shell command detected.",
} as const;

export type VoiceFlowState =
  | "normal"
  | "polishing_send"
  | "edit_instruction"
  | "confirm_send"
  | "confirm_stop"
  | "confirm_stop_session";

export type VoiceEffect =
  | { type: "set_draft"; draft: string }
  | { type: "set_mode"; mode: CommandMode }
  | { type: "dispatch_command"; text: string; mode: CommandMode }
  | { type: "request_polish_for_send"; draft: string; mode: CommandMode }
  | { type: "cancel_polish" }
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
  notice?: string;
}

export interface ProcessVoiceOptions {
  taskRunning?: boolean;
  shouldPolishOnSend?: boolean;
  deferConfirmTimer?: boolean;
  pauseExpiry?: boolean;
}

export interface MicStatusPill {
  label: string;
  color: string;
  bgColor: string;
}

const SEND_TRIGGERS = new Set([
  "send",
  "sent",
  "sen",
  "send it",
  "send command",
  "send now",
]);

const CONFIRM_SEND_PHRASES = new Set([
  "yes i want to send",
  "yes i want to sent",
  "yes i wanna send",
  "yeah i want to send",
  "yes i want to send it",
  "yes send",
  "yes send it",
  "confirm send",
]);

const CONFIRM_STOP_PHRASES = new Set([
  "yes i want to stop",
  "yes i wanna stop",
  "yeah i want to stop",
  "yes stop",
  "confirm stop",
]);

const CONFIRM_STOP_SESSION_PHRASES = new Set([
  "yes stop this session now",
  "yeah stop this session now",
]);

const SHELL_MODE_TRIGGERS = new Set([
  "shell mode",
  "shall mode",
  "show mode",
  "sell mode",
  "shelf mode",
  "shell mod",
]);

const AGENT_MODE_TRIGGERS = new Set([
  "agent mode",
  "asian mode",
  "aging mode",
  "agent mod",
]);

const PLAN_MODE_PREFIXES = ["plan mode", "plain mode", "plant mode", "plan mod"] as const;

const CLEAR_TRIGGERS = new Set(["clear", "clear draft", "clear all", "clear it", "start over"]);

const CANCEL_TRIGGERS = new Set(["cancel", "no", "never mind", "nevermind"]);

const EDIT_TRIGGERS = new Set(["edit", "edit draft", "edit it"]);

export function getWhisperPrompt(flowState: VoiceFlowState): string {
  switch (flowState) {
    case "normal":
      return "Agent mode, Shell mode, Plan mode, Clear draft, Edit, Send it, Stop.";
    case "confirm_send":
      return "Yes, I want to send. Yes, send it. Cancel. No.";
    case "confirm_stop":
      return "Yes, I want to stop. Cancel. No.";
    case "confirm_stop_session":
      return "Yes, stop this session now. Cancel. No.";
    case "edit_instruction":
    case "polishing_send":
      return "";
  }
}

export function stripWhisperNoiseTags(raw: string): string {
  return raw
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function createVoiceState(mode: CommandMode = "agent"): VoiceStateSnapshot {
  return {
    flowState: "normal",
    draft: "",
    mode,
    planPrefixArmed: false,
    confirmExpiresAt: null,
  };
}

export function normalizeUtterance(raw: string): string {
  return stripWhisperNoiseTags(raw)
    .toLowerCase()
    .replace(/[.,!?;:'"()-]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function stripSignalPrefix(normalized: string): string {
  let result = normalized;
  while (true) {
    const next = result.replace(/^(?:okay|ok|please|switch to|go to)\s+/, "");
    if (next === result) {
      break;
    }
    result = next;
  }
  return result.trim();
}

function isPlanModeSignal(signal: string): boolean {
  return PLAN_MODE_PREFIXES.some(
    (prefix) => signal === prefix || signal.startsWith(`${prefix} `),
  );
}

export function formatPairingGreeting(displayName?: string): string {
  const clean = displayName?.trim() ?? "";
  return clean ? `Paired and listening, ${clean}.` : "Paired and listening.";
}

function isAwaitingConfirmation(flowState: VoiceFlowState): boolean {
  return (
    flowState === "confirm_send" ||
    flowState === "confirm_stop" ||
    flowState === "confirm_stop_session"
  );
}

export function armVoiceConfirmation(
  state: VoiceStateSnapshot,
  now: number,
): VoiceStateSnapshot {
  if (!isAwaitingConfirmation(state.flowState) || state.confirmExpiresAt !== null) {
    return state;
  }
  return { ...state, confirmExpiresAt: now + CONFIRM_TIMEOUT_MS };
}

export function confirmSendManually(
  state: VoiceStateSnapshot,
  taskRunning = false,
): VoiceTransitionResult {
  if (state.flowState !== "confirm_send") {
    return { nextState: state, effects: [] };
  }
  if (taskRunning) {
    return {
      nextState: { ...state, flowState: "normal", confirmExpiresAt: null },
      effects: [],
      spokenCue: VOICE_CUES.taskAlreadyRunning,
    };
  }
  if (!state.draft.trim()) {
    return {
      nextState: { ...state, flowState: "normal", confirmExpiresAt: null },
      effects: [],
      spokenCue: VOICE_CUES.emptyDraft,
    };
  }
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
  cleanedRaw: string,
  signal: string,
  taskRunning: boolean,
): VoiceTransitionResult {
  if (CANCEL_TRIGGERS.has(signal)) {
    return {
      nextState: { ...state, flowState: "normal", confirmExpiresAt: null },
      effects: [],
      spokenCue: VOICE_CUES.cancelled,
    };
  }
  if (state.flowState === "confirm_send") {
    if (EDIT_TRIGGERS.has(signal)) {
      return {
        nextState: { ...state, flowState: "edit_instruction", confirmExpiresAt: null },
        effects: [],
        spokenCue: VOICE_CUES.editPrompt,
      };
    }
    if (CLEAR_TRIGGERS.has(signal)) {
      return {
        nextState: {
          ...state,
          flowState: "normal",
          draft: "",
          planPrefixArmed: false,
          confirmExpiresAt: null,
        },
        effects: [{ type: "set_draft", draft: "" }],
        spokenCue: VOICE_CUES.cleared,
      };
    }
    if (CONFIRM_SEND_PHRASES.has(signal)) {
      if (taskRunning) {
        return {
          nextState: { ...state, flowState: "normal", confirmExpiresAt: null },
          effects: [],
          spokenCue: VOICE_CUES.taskAlreadyRunning,
        };
      }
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
  }
  if (state.flowState === "confirm_stop" && CONFIRM_STOP_PHRASES.has(signal)) {
    return {
      nextState: { ...state, flowState: "normal", confirmExpiresAt: null },
      effects: [{ type: "stop_active" }],
    };
  }
  if (
    state.flowState === "confirm_stop_session" &&
    CONFIRM_STOP_SESSION_PHRASES.has(signal)
  ) {
    return {
      nextState: { ...state, flowState: "normal", confirmExpiresAt: null },
      effects: [{ type: "stop_session_now" }],
    };
  }
  return { nextState: state, effects: [], notice: `Heard: "${cleanedRaw}"` };
}

function handlePlanModeSignal(
  state: VoiceStateSnapshot,
  cleanedRaw: string,
): VoiceTransitionResult {
  const extraPrompt = cleanedRaw
    .replace(
      /^(?:(?:okay|ok|please|switch\s+to|go\s+to)\s+)*(?:plan|plain|plant)\s+(?:mode|mod)[.,!?;:'"()-]*\s*/i,
      "",
    )
    .trim();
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
  cleanedRaw: string,
  signal: string,
  now: number,
  options?: ProcessVoiceOptions,
): VoiceTransitionResult {
  const taskRunning = Boolean(options?.taskRunning);
  const confirmExpiresAt = options?.deferConfirmTimer ? null : now + CONFIRM_TIMEOUT_MS;
  if (signal === "stop this session now") {
    return {
      nextState: {
        ...state,
        flowState: "confirm_stop_session",
        confirmExpiresAt,
      },
      effects: [],
      spokenCue: VOICE_CUES.stopSessionConfirm,
    };
  }
  if (signal === "stop") {
    return {
      nextState: {
        ...state,
        flowState: "confirm_stop",
        confirmExpiresAt,
      },
      effects: [],
      spokenCue: VOICE_CUES.stopConfirm,
    };
  }
  if (SEND_TRIGGERS.has(signal)) {
    if (taskRunning) {
      return { nextState: state, effects: [], spokenCue: VOICE_CUES.taskAlreadyRunning };
    }
    if (!state.draft.trim()) {
      return { nextState: state, effects: [], spokenCue: VOICE_CUES.emptyDraft };
    }
    if (options?.shouldPolishOnSend) {
      return {
        nextState: {
          ...state,
          flowState: "polishing_send",
          confirmExpiresAt: null,
        },
        effects: [{ type: "request_polish_for_send", draft: state.draft, mode: state.mode }],
      };
    }
    return {
      nextState: {
        ...state,
        flowState: "confirm_send",
        confirmExpiresAt,
      },
      effects: [],
      spokenCue: VOICE_CUES.sendConfirm,
    };
  }
  if (EDIT_TRIGGERS.has(signal)) {
    if (!state.draft.trim()) {
      return { nextState: state, effects: [], spokenCue: VOICE_CUES.emptyDraft };
    }
    return {
      nextState: { ...state, flowState: "edit_instruction", confirmExpiresAt: null },
      effects: [],
      spokenCue: VOICE_CUES.editPrompt,
    };
  }
  if (isPlanModeSignal(signal)) {
    return handlePlanModeSignal(state, cleanedRaw);
  }
  if (SHELL_MODE_TRIGGERS.has(signal)) {
    return {
      nextState: { ...state, mode: "shell" },
      effects: [{ type: "set_mode", mode: "shell" }],
      spokenCue: VOICE_CUES.shellMode,
    };
  }
  if (AGENT_MODE_TRIGGERS.has(signal)) {
    return {
      nextState: { ...state, mode: "agent" },
      effects: [{ type: "set_mode", mode: "agent" }],
      spokenCue: VOICE_CUES.agentMode,
    };
  }
  if (CLEAR_TRIGGERS.has(signal)) {
    return {
      nextState: { ...state, draft: "", planPrefixArmed: false },
      effects: [{ type: "set_draft", draft: "" }],
      spokenCue: VOICE_CUES.cleared,
    };
  }
  if (CANCEL_TRIGGERS.has(signal)) {
    return { nextState: state, effects: [], spokenCue: VOICE_CUES.cancelled };
  }

  const maxChars = getMaxCommandChars(state.mode);
  const baseDraft = state.draft.trim() ? `${state.draft.trimEnd()} ${cleanedRaw}` : cleanedRaw;
  const formatted =
    state.planPrefixArmed && !state.draft.trim()
      ? formatPlanDraft(cleanedRaw, state.mode)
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
  options?: ProcessVoiceOptions,
): VoiceTransitionResult {
  if (!options?.pauseExpiry) {
    const expired = expireVoiceConfirmation(state, now);
    if (expired) {
      return expired;
    }
  }

  const cleanedRaw = stripWhisperNoiseTags(rawUtterance);
  const normalized = normalizeUtterance(cleanedRaw);
  if (!normalized) {
    return { nextState: state, effects: [] };
  }
  const signal = stripSignalPrefix(normalized);
  const taskRunning = Boolean(options?.taskRunning);

  if (isAwaitingConfirmation(state.flowState)) {
    return handleConfirmationUtterance(state, cleanedRaw, signal, taskRunning);
  }

  if (state.flowState === "polishing_send") {
    if (CANCEL_TRIGGERS.has(signal)) {
      return {
        nextState: { ...state, flowState: "normal", confirmExpiresAt: null },
        effects: [{ type: "cancel_polish" }],
        spokenCue: VOICE_CUES.cancelled,
      };
    }
    if (CLEAR_TRIGGERS.has(signal)) {
      return {
        nextState: {
          ...state,
          flowState: "normal",
          draft: "",
          planPrefixArmed: false,
          confirmExpiresAt: null,
        },
        effects: [{ type: "cancel_polish" }, { type: "set_draft", draft: "" }],
        spokenCue: VOICE_CUES.cleared,
      };
    }
    return { nextState: state, effects: [] };
  }

  if (state.flowState === "edit_instruction") {
    if (CANCEL_TRIGGERS.has(signal)) {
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
          editInstruction: cleanedRaw,
        },
      ],
    };
  }

  return handleNormalUtterance(state, cleanedRaw, signal, now, options);
}

export function getMicStatusPill(params: {
  recorderStatus: RecorderStatus;
  flowState: VoiceFlowState;
  speaking: boolean;
  remainingSec: number;
  polishing?: boolean;
}): MicStatusPill {
  if (params.speaking) {
    return { label: "Speaking", color: "#38BDF8", bgColor: "#082F49" };
  }
  if (params.recorderStatus === "paused") {
    return { label: "Paused", color: "#94A3B8", bgColor: "#1E293B" };
  }
  if (params.polishing || params.flowState === "polishing_send") {
    return { label: "Polishing...", color: "#A78BFA", bgColor: "#2E1065" };
  }
  const displaySec =
    params.remainingSec > 0 ? params.remainingSec : Math.round(CONFIRM_TIMEOUT_MS / 1000);
  if (params.flowState === "confirm_send") {
    return {
      label: `Confirm Send (${displaySec}s)`,
      color: "#FBBF24",
      bgColor: "#451A03",
    };
  }
  if (params.flowState === "confirm_stop" || params.flowState === "confirm_stop_session") {
    return {
      label: `Confirm Stop (${displaySec}s)`,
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
