import type { AgentMode, CommandMode } from "../types/protocol";

export const MAX_VOICE_ACTIONS_PER_TURN = 5;
export const MAX_SNAPSHOT_CONTEXT_FILES = 12;
export const MAX_SNAPSHOT_DRAFT_CHARS = 800;
export const MIN_STT_CONFIDENCE = 0.5;
export const MIN_SEND_CONFIDENCE = 0.7;
export const OFFLINE_STT_DEVICE_UNSUPPORTED_MESSAGE =
  "On-device offline speech recognition is not supported on this phone. Turn off 'Require Offline Speech' in Settings to use standard Android speech recognition, or keep typing below.";

/**
 * Return true when confidence meets `minConfidence`, or when the OS omits
 * confidence scoring (`confidence < 0`).
 */
export function isConfidenceAcceptable(
  confidence: number,
  minConfidence: number,
): boolean {
  // Android expo-speech-recognition returns 0f (not -1) when CONFIDENCE_SCORES is absent.
  if (confidence <= 0) {
    return true;
  }
  return confidence >= minConfidence;
}

export const VOICE_MODAL_TARGETS = [
  "files",
  "plans",
  "sessions",
  "models",
  "settings",
  "slash",
] as const;

export type VoiceModalTarget = (typeof VOICE_MODAL_TARGETS)[number];
export type VoiceActiveModal = "none" | VoiceModalTarget | "end_session";
export type VoiceConfirmTarget = "none" | "send_message" | "end_session";

export const VOICE_CONFIRMATION_DECISIONS = [
  "approve",
  "cancel",
  "edit",
  "no_op",
] as const;

export type VoiceConfirmationDecision = (typeof VOICE_CONFIRMATION_DECISIONS)[number];

export const VOICE_ACTION_TYPES = [
  "set_draft",
  "polish_draft",
  "clear_draft",
  "switch_mode",
  "switch_agent_mode",
  "open_modal",
  "close_modal",
  "new_chat",
  "send_message",
  "cancel_task",
  "end_session",
  "stop_listening",
  "toggle_speaker",
  "stop_speaking",
  "no_op",
] as const;

export type VoiceActionType = (typeof VOICE_ACTION_TYPES)[number];

export const CONFIRMATION_REQUIRED_ACTIONS = [
  "send_message",
  "end_session",
] as const satisfies readonly VoiceActionType[];

export type VoiceAgentAction =
  | { type: "set_draft"; text: string }
  | { type: "polish_draft"; text: string }
  | { type: "clear_draft" }
  | { type: "switch_mode"; mode: CommandMode }
  | { type: "switch_agent_mode"; agent_mode: AgentMode }
  | { type: "open_modal"; modal: VoiceModalTarget }
  | { type: "close_modal" }
  | { type: "new_chat" }
  | { type: "send_message" }
  | { type: "cancel_task" }
  | { type: "end_session" }
  | { type: "stop_listening" }
  | { type: "toggle_speaker"; muted?: boolean }
  | { type: "stop_speaking" }
  | { type: "no_op" };

export interface VoiceActionMetadata {
  requiresConfirmation: boolean;
  allowedInShell: boolean;
  description: string;
}

export const VOICE_AGENT_ACTION_CATALOG: Record<VoiceActionType, VoiceActionMetadata> = {
  set_draft: {
    requiresConfirmation: false,
    allowedInShell: true,
    description: "Set or rewrite the composer draft with cleaned spoken text.",
  },
  polish_draft: {
    requiresConfirmation: false,
    allowedInShell: true,
    description: "Clean and polish the existing state.draft text.",
  },
  clear_draft: {
    requiresConfirmation: false,
    allowedInShell: true,
    description: "Clear the current composer draft.",
  },
  switch_mode: {
    requiresConfirmation: false,
    allowedInShell: true,
    description: "Switch between shell and agent command modes.",
  },
  switch_agent_mode: {
    requiresConfirmation: false,
    allowedInShell: false,
    description: "Switch agent approval mode between safe and auto.",
  },
  open_modal: {
    requiresConfirmation: false,
    allowedInShell: true,
    description: "Open a UI modal (files, plans, sessions, models, settings, slash).",
  },
  close_modal: {
    requiresConfirmation: false,
    allowedInShell: true,
    description: "Close the currently open modal.",
  },
  new_chat: {
    requiresConfirmation: false,
    allowedInShell: true,
    description: "Start a new chat conversation.",
  },
  send_message: {
    requiresConfirmation: true,
    allowedInShell: true,
    description: "Send the current draft (requires explicit user confirmation).",
  },
  cancel_task: {
    requiresConfirmation: false,
    allowedInShell: true,
    description: "Cancel the currently running host task.",
  },
  end_session: {
    requiresConfirmation: true,
    allowedInShell: true,
    description: "End the active host session (requires explicit user confirmation).",
  },
  stop_listening: {
    requiresConfirmation: false,
    allowedInShell: true,
    description: "Pause voice recognition and return to typing.",
  },
  toggle_speaker: {
    requiresConfirmation: false,
    allowedInShell: true,
    description: "Mute, unmute, or toggle TTS speaker output.",
  },
  stop_speaking: {
    requiresConfirmation: false,
    allowedInShell: true,
    description: "Interrupt active TTS speech playback immediately.",
  },
  no_op: {
    requiresConfirmation: false,
    allowedInShell: true,
    description: "Ignore background chatter, noise, or non-commands.",
  },
};

const CONFIRMATION_REQUIRED_SET: ReadonlySet<VoiceActionType> = new Set(
  CONFIRMATION_REQUIRED_ACTIONS,
);

/** Return true when the action type requires explicit user confirmation before execution. */
export function isConfirmationRequiredAction(type: VoiceActionType): boolean {
  return CONFIRMATION_REQUIRED_SET.has(type);
}

export interface VoiceLiveStateInput {
  mode: CommandMode;
  agentMode: AgentMode;
  draft: string;
  activeModal: VoiceActiveModal;
  speakerMuted: boolean;
  taskRunning: boolean;
  awaitingConfirm: VoiceConfirmTarget;
  contextFiles: readonly string[];
  transcript?: string;
  maxContextFiles?: number;
}

export interface VoiceLiveStateSnapshot {
  mode: CommandMode;
  agentMode: AgentMode;
  draft: string;
  draftTruncated: boolean;
  activeModal: VoiceActiveModal;
  speakerMuted: boolean;
  taskRunning: boolean;
  awaitingConfirm: VoiceConfirmTarget;
  contextFiles: string[];
}

export const VOICE_AGENT_SYSTEM_PROMPT = [
  "You are Brogrammer's on-device voice controller.",
  'Input is JSON with "state" and "transcript". Output ONLY valid compact JSON: {"actions":[...]} with 1 to 5 sequential actions.',
  "Rules:",
  "- Clean spoken text inline when emitting set_draft: remove filler words, stutters, and STT typos, and match exact paths from state.contextFiles when referenced.",
  '- ONLY prepend "/plan " to set_draft.text when the user explicitly asks to make or start a plan, and ALWAYS include their full request after "/plan " (never emit bare "/plan").',
  "- If the user asks to edit or revise the existing state.draft, emit the full revised text via set_draft.",
  "- If the user explicitly asks to polish or clean the existing state.draft, emit the cleaned text via polish_draft.",
  '- In "shell" mode, emit single-line shell commands without inventing destructive flags (-rf, --force, --hard).',
  "- Chain actions in order when requested (e.g. switch_mode -> set_draft -> send_message, or switch_mode -> open_modal).",
  '- Any direct question, coding request, command, or message for the agent MUST emit set_draft (for example "explain this repo" or "check git status").',
  '- ONLY emit {"actions":[{"type":"no_op"}]} for obvious unrelated background noise, TV/music, or side conversations.',
  "- Never emit destructive host/git actions (no git revert or plan approval). Use open_modal (files, plans, sessions, models, settings, slash) for UI navigation.",
  '- For toggle_speaker, set "muted":true to mute, "muted":false to unmute, or omit "muted" to toggle.',
  'Example 1: transcript "Explain this project" -> {"actions":[{"type":"set_draft","text":"Explain this project"}]}',
  'Example 2: transcript "Make a plan to add dark mode" -> {"actions":[{"type":"set_draft","text":"/plan add dark mode"}]}',
].join("\n");

export const VOICE_CONFIRMATION_SYSTEM_PROMPT = [
  "You are Brogrammer's confirmation classifier.",
  'Input is JSON with "awaitingConfirm", "draft", and "transcript". Output ONLY valid compact JSON: {"decision":"approve"|"cancel"|"edit"|"no_op"}.',
  "Rules:",
  '- "approve": natural-language approval (e.g. "yes", "okay send", "approved", "go ahead", "implement", "do it", "confirm").',
  '- "cancel": rejection or abort (e.g. "no", "cancel", "never mind", "stop", "don\'t send").',
  '- "edit": user wants to modify or revise the draft before sending (e.g. "wait change it", "edit", "actually make it...").',
  '- "no_op": unrelated background chatter or noise.',
].join("\n");

export const VOICE_ACTION_ARRAY_GBNF = String.raw`root ::= "{\"actions\":[" action-list "]}"
action-list ::= action ("," action ("," action ("," action ("," action)?)?)?)?
action ::= set-draft | polish-draft | clear-draft | switch-mode | switch-agent-mode | open-modal | close-modal | new-chat | send-message | cancel-task | end-session | stop-listening | toggle-speaker | stop-speaking | no-op
set-draft ::= "{\"type\":\"set_draft\",\"text\":" nonempty-string "}"
polish-draft ::= "{\"type\":\"polish_draft\",\"text\":" nonempty-string "}"
clear-draft ::= "{\"type\":\"clear_draft\"}"
switch-mode ::= "{\"type\":\"switch_mode\",\"mode\":" mode-value "}"
switch-agent-mode ::= "{\"type\":\"switch_agent_mode\",\"agent_mode\":" agent-mode-value "}"
open-modal ::= "{\"type\":\"open_modal\",\"modal\":" modal-value "}"
close-modal ::= "{\"type\":\"close_modal\"}"
new-chat ::= "{\"type\":\"new_chat\"}"
send-message ::= "{\"type\":\"send_message\"}"
cancel-task ::= "{\"type\":\"cancel_task\"}"
end-session ::= "{\"type\":\"end_session\"}"
stop-listening ::= "{\"type\":\"stop_listening\"}"
toggle-speaker ::= "{\"type\":\"toggle_speaker\"" muted-field? "}"
muted-field ::= ",\"muted\":" boolean
stop-speaking ::= "{\"type\":\"stop_speaking\"}"
no-op ::= "{\"type\":\"no_op\"}"
mode-value ::= "\"shell\"" | "\"agent\""
agent-mode-value ::= "\"safe\"" | "\"auto\""
modal-value ::= "\"files\"" | "\"plans\"" | "\"sessions\"" | "\"models\"" | "\"settings\"" | "\"slash\""
boolean ::= "true" | "false"
nonempty-string ::= "\"" char+ "\""
char ::= [^"\\\x00-\x1f] | "\\" (["\\/bfnrt] | "u" [0-9a-fA-F] [0-9a-fA-F] [0-9a-fA-F] [0-9a-fA-F])`;

export const VOICE_CONFIRMATION_GBNF = String.raw`root ::= "{\"decision\":\"" decision "\"}"
decision ::= "approve" | "cancel" | "edit" | "no_op"`;

/** Rank and return only context file paths matching tokens in transcript or draft. */
export function selectTopContextFiles(
  transcript: string,
  draft: string,
  contextFiles: readonly string[],
  limit = MAX_SNAPSHOT_CONTEXT_FILES,
): string[] {
  if (contextFiles.length === 0 || limit <= 0) {
    return [];
  }

  const tokens = Array.from(
    new Set(
      `${transcript} ${draft}`
        .toLowerCase()
        .split(/[^a-z0-9_]+/)
        .filter((token) => token.length >= 2),
    ),
  );
  if (tokens.length === 0) {
    return [];
  }

  const matched: Array<{ path: string; score: number; index: number }> = [];
  for (let i = 0; i < contextFiles.length; i += 1) {
    const filePath = contextFiles[i];
    const lowerPath = filePath.toLowerCase();
    const slashIdx = lowerPath.lastIndexOf("/");
    const basename = slashIdx >= 0 ? lowerPath.slice(slashIdx + 1) : lowerPath;

    let score = 0;
    for (const token of tokens) {
      if (lowerPath.includes(token)) {
        score += 1;
        if (basename.includes(token)) {
          score += 1;
        }
      }
    }

    if (score > 0) {
      matched.push({ path: filePath, score, index: i });
    }
  }

  matched.sort((a, b) => b.score - a.score || a.index - b.index);
  return matched.slice(0, limit).map((item) => item.path);
}

/** Build a compact, token-bounded live-state snapshot for the on-device voice LLM. */
export function buildVoiceLiveStateSnapshot(
  input: VoiceLiveStateInput,
): VoiceLiveStateSnapshot {
  const draftTruncated = input.draft.length > MAX_SNAPSHOT_DRAFT_CHARS;
  const draft = draftTruncated
    ? input.draft.slice(0, MAX_SNAPSHOT_DRAFT_CHARS)
    : input.draft;

  return {
    mode: input.mode,
    agentMode: input.agentMode,
    draft,
    draftTruncated,
    activeModal: input.activeModal,
    speakerMuted: input.speakerMuted,
    taskRunning: input.taskRunning,
    awaitingConfirm: input.awaitingConfirm,
    contextFiles: selectTopContextFiles(
      input.transcript ?? "",
      input.draft,
      input.contextFiles,
      input.maxContextFiles ?? MAX_SNAPSHOT_CONTEXT_FILES,
    ),
  };
}

/** Format the per-turn user message for action inference while keeping the system prompt static. */
export function formatVoiceAgentUserMessage(
  snapshot: VoiceLiveStateSnapshot,
  transcript: string,
): string {
  return JSON.stringify({
    state: snapshot,
    transcript: transcript.trim(),
  });
}

/** Format the per-turn user message for pending confirmation classification. */
export function formatVoiceConfirmationUserMessage(
  awaitingConfirm: Exclude<VoiceConfirmTarget, "none">,
  draft: string,
  transcript: string,
): string {
  const truncatedDraft =
    draft.length > MAX_SNAPSHOT_DRAFT_CHARS
      ? draft.slice(0, MAX_SNAPSHOT_DRAFT_CHARS)
      : draft;

  return JSON.stringify({
    awaitingConfirm,
    draft: truncatedDraft,
    transcript: transcript.trim(),
  });
}
