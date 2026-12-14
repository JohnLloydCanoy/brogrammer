import { COLORS } from "../theme";
import type { CommandMode, EffortLevel } from "../types/protocol";
import { getMaxCommandChars } from "./validation";
import type { RecorderStatus } from "./voiceLifecycle";

export const CONFIRM_TIMEOUT_MS = 10_000;

export const VOICE_CUES = {
  sendConfirm: "Are we confirming send?",
  sendConfirmPolished: "Prompt polished. Are we confirming send?",
  editPrompt: "Got it, what should I change?",
  planMode: "Ready to start a plan.",
  shellMode: "Switched to Shell mode.",
  agentMode: "Switched to Agent mode.",
  cleared: "Draft cleared, go ahead.",
  cancelled: "Cancelled, back to listening.",
  stopConfirm: "Are you sure you want to stop?",
  stopSessionConfirm: "Are you sure you want to stop this session now?",
  confirmTimeout: "Confirmation timed out, back to listening.",
  modelSelectTimeout: "Model selection timed out, back to listening.",
  modelsUnavailable: "Could not load models from laptop.",
  emptyDraft: "Your draft is empty.",
  taskAlreadyRunning: "A task is already running. Wait or say Stop.",
  noShellCommand: "No shell command detected.",
} as const;

export type ModelSelectionFlowState =
  | "select_model"
  | "select_effort"
  | "select_planner_model"
  | "select_planner_effort"
  | "select_executor_model"
  | "select_executor_effort";

export type VoiceFlowState =
  | "normal"
  | "polishing_send"
  | "edit_instruction"
  | "confirm_send"
  | "confirm_stop"
  | "confirm_stop_session"
  | ModelSelectionFlowState;

export type VoiceEffect =
  | { type: "set_draft"; draft: string }
  | { type: "set_mode"; mode: CommandMode }
  | { type: "dispatch_command"; text: string; mode: CommandMode }
  | { type: "request_polish_for_send"; draft: string; mode: CommandMode }
  | { type: "cancel_polish" }
  | { type: "request_edit_revision"; currentDraft: string; editInstruction: string }
  | { type: "stop_active" }
  | { type: "stop_session_now" }
  | { type: "request_change_model" }
  | { type: "request_effort_shortcut"; effort: EffortLevel }
  | { type: "select_voice_choice"; step: ModelSelectionFlowState; choiceIndex: number }
  | { type: "timeout_voice_choice"; step: ModelSelectionFlowState };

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
  maxChoiceCount?: number;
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
  "yes i want to send that",
  "yes i want to sent that",
  "yes i wanna send that",
  "yeah i want to send that",
  "yes send",
  "yes send it",
  "yes send that",
  "yes sent that",
  "yeah send that",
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

const PLAN_MODE_PREFIXES = [
  "start a plan",
  "start plan",
  "start a /plan",
  "start /plan",
  "start planning",
  "plan mode",
  "plain mode",
  "plant mode",
  "plan mod",
] as const;

const CLEAR_TRIGGERS = new Set(["clear", "clear draft", "clear all", "clear it", "start over"]);

const CANCEL_TRIGGERS = new Set(["cancel", "no", "never mind", "nevermind"]);

const EDIT_TRIGGERS = new Set(["edit", "edit draft", "edit it"]);

const CHANGE_MODEL_TRIGGERS = new Set([
  "change model",
  "change models",
  "switch model",
  "switch models",
  "select model",
  "pick model",
]);

const EFFORT_SHORTCUT_MAP: Record<string, EffortLevel> = {
  "effort none": "none",
  "effort low": "low",
  "effort medium": "medium",
  "effort med": "medium",
  "effort high": "high",
  "effort extra high": "xhigh",
  "effort xhigh": "xhigh",
  "effort x high": "xhigh",
  "effort max": "max",
};

const SPOKEN_CHOICE_TOKEN_MAP: Record<string, number> = {
  "1": 1,
  one: 1,
  won: 1,
  wan: 1,
  juan: 1,
  first: 1,
  "2": 2,
  two: 2,
  to: 2,
  too: 2,
  tu: 2,
  second: 2,
  "3": 3,
  three: 3,
  tree: 3,
  free: 3,
  tri: 3,
  third: 3,
  "4": 4,
  four: 4,
  for: 4,
  fore: 4,
  por: 4,
  fourth: 4,
  "5": 5,
  five: 5,
  fibe: 5,
  fifth: 5,
  "6": 6,
  six: 6,
  sex: 6,
  siks: 6,
  sixth: 6,
  "7": 7,
  seven: 7,
  seben: 7,
  seventh: 7,
  "8": 8,
  eight: 8,
  ate: 8,
  eit: 8,
  eighth: 8,
  "9": 9,
  nine: 9,
  nayn: 9,
  ninth: 9,
};

const CHOICE_FILLER_TOKENS = new Set([
  "number",
  "option",
  "pick",
  "choose",
  "select",
  "choice",
  "please",
  "the",
  "uh",
  "um",
]);

export function isModelSelectionState(flowState: VoiceFlowState): flowState is ModelSelectionFlowState {
  return (
    flowState === "select_model" ||
    flowState === "select_effort" ||
    flowState === "select_planner_model" ||
    flowState === "select_planner_effort" ||
    flowState === "select_executor_model" ||
    flowState === "select_executor_effort"
  );
}

export function parseSpokenChoiceNumber(raw: string, maxChoice = 9): number | null {
  const normalized = normalizeUtterance(raw);
  if (!normalized) {
    return null;
  }
  const tokens = normalized.split(" ").filter((token) => !CHOICE_FILLER_TOKENS.has(token));
  if (tokens.length === 0 || tokens.length > 2) {
    return null;
  }
  let matched: number | null = null;
  for (const token of tokens) {
    const val = SPOKEN_CHOICE_TOKEN_MAP[token] ?? null;
    if (val !== null) {
      if (matched !== null && matched !== val) {
        return null;
      }
      matched = val;
    } else if (tokens.length > 1) {
      return null;
    }
  }
  if (matched === null || matched < 1 || matched > maxChoice) {
    return null;
  }
  return matched;
}

export function getWhisperPrompt(flowState: VoiceFlowState): string {
  if (isModelSelectionState(flowState)) {
    return "One, two, three, four, five, six, seven, eight, nine, cancel.";
  }
  switch (flowState) {
    case "normal":
      return "Agent mode, Shell mode, Start a plan, Change model, Clear draft, Edit, Send it, Stop.";
    case "confirm_send":
      return "Yes, I want to send that. Yes, send that. Yes, send it. Cancel. No.";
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

function isAwaitingTimedState(flowState: VoiceFlowState): boolean {
  return isAwaitingConfirmation(flowState) || isModelSelectionState(flowState);
}

export function armVoiceConfirmation(
  state: VoiceStateSnapshot,
  now: number,
): VoiceStateSnapshot {
  if (!isAwaitingTimedState(state.flowState) || state.confirmExpiresAt !== null) {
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
    !isAwaitingTimedState(state.flowState) ||
    state.confirmExpiresAt === null ||
    now < state.confirmExpiresAt
  ) {
    return null;
  }
  if (state.flowState === "select_model") {
    return {
      nextState: {
        ...state,
        flowState: "normal",
        confirmExpiresAt: null,
      },
      effects: [],
      spokenCue: VOICE_CUES.modelSelectTimeout,
    };
  }
  if (isModelSelectionState(state.flowState)) {
    return {
      nextState: {
        ...state,
        flowState: "normal",
        confirmExpiresAt: null,
      },
      effects: [{ type: "timeout_voice_choice", step: state.flowState }],
    };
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
      /^(?:(?:okay|ok|please|switch\s+to|go\s+to)\s+)*(?:start(?:\s+a)?\s+(?:planning\b|\/?plan\b(?:\s+(?:to|for)\b)?)|(?:plan|plain|plant)\s+(?:mode|mod))[.,!?;:'"()-]*\s*/i,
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
  if (CHANGE_MODEL_TRIGGERS.has(signal)) {
    if (taskRunning) {
      return { nextState: state, effects: [], spokenCue: VOICE_CUES.taskAlreadyRunning };
    }
    return { nextState: state, effects: [{ type: "request_change_model" }] };
  }
  const shortcutEffort = EFFORT_SHORTCUT_MAP[signal];
  if (shortcutEffort) {
    if (taskRunning) {
      return { nextState: state, effects: [], spokenCue: VOICE_CUES.taskAlreadyRunning };
    }
    return {
      nextState: state,
      effects: [{ type: "request_effort_shortcut", effort: shortcutEffort }],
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

  if (isModelSelectionState(state.flowState)) {
    if (CANCEL_TRIGGERS.has(signal)) {
      return {
        nextState: { ...state, flowState: "normal", confirmExpiresAt: null },
        effects: [],
        spokenCue: VOICE_CUES.cancelled,
      };
    }
    const maxChoice = options?.maxChoiceCount ?? 9;
    const picked = parseSpokenChoiceNumber(cleanedRaw, maxChoice);
    if (picked !== null) {
      return {
        nextState: { ...state, confirmExpiresAt: null },
        effects: [
          {
            type: "select_voice_choice",
            step: state.flowState,
            choiceIndex: picked - 1,
          },
        ],
      };
    }
    return { nextState: state, effects: [], notice: `Heard: "${cleanedRaw}"` };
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

const MODEL_STEP_PILL_LABELS: Record<ModelSelectionFlowState, string> = {
  select_model: "Pick Model",
  select_effort: "Pick Effort",
  select_planner_model: "Pick Planner",
  select_planner_effort: "Planner Effort",
  select_executor_model: "Pick Executor",
  select_executor_effort: "Executor Effort",
};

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
  polishing?: boolean;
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
  if (params.polishing || params.flowState === "polishing_send") {
    return makeMicPill("Polishing...", "Polishing", COLORS.purple, COLORS.purpleBg, "active");
  }
  const displaySec =
    params.remainingSec > 0 ? params.remainingSec : Math.round(CONFIRM_TIMEOUT_MS / 1000);
  if (isModelSelectionState(params.flowState)) {
    const label = `${MODEL_STEP_PILL_LABELS[params.flowState]} (${displaySec}s)`;
    return makeMicPill(label, `Pick (${displaySec}s)`, COLORS.warningBright, COLORS.warningBg, "caution");
  }
  if (params.flowState === "confirm_send") {
    return makeMicPill(
      `Confirm Send (${displaySec}s)`,
      `Send (${displaySec}s)`,
      COLORS.warningBright,
      COLORS.warningBg,
      "caution",
    );
  }
  if (params.flowState === "confirm_stop" || params.flowState === "confirm_stop_session") {
    return makeMicPill(
      `Confirm Stop (${displaySec}s)`,
      `Stop (${displaySec}s)`,
      COLORS.dangerLight,
      COLORS.dangerBg,
      "danger",
    );
  }
  if (params.flowState === "edit_instruction") {
    return makeMicPill("Edit Mode", "Edit", COLORS.purpleBright, COLORS.purpleBg, "active");
  }
  if (params.recorderStatus === "loading_model") {
    return makeMicPill("Loading Mic", "Loading", COLORS.warningBright, COLORS.warningBg, "caution");
  }
  if (
    params.recorderStatus === "listening" ||
    params.recorderStatus === "recording" ||
    params.recorderStatus === "transcribing"
  ) {
    return makeMicPill("Listening", "Listening", COLORS.success, COLORS.successBgDeep, "calm");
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
