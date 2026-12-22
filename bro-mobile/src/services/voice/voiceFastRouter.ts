import type {
  VoiceActiveModal,
  VoiceAgentAction,
  VoiceConfirmationDecision,
} from "../../constants/voiceAgentRules";
import type { CommandMode } from "../../types/protocol";
import { getMaxCommandChars } from "../ui/validation";

export interface FastRouteInput {
  transcript: string;
  mode: CommandMode;
  draft: string;
  activeModal: VoiceActiveModal;
  taskRunning: boolean;
}

export interface FastRouteMatch {
  actions: VoiceAgentAction[];
  reason: string;
}

const CONTROL_CHAR_RE = /[\x00-\x08\x0b-\x1f\x7f]/;
const NEGATION_RE = /\b(?:no|nope|nah|not|don'?t|do\s+not|never|cancel|abort|stop)\b/i;
const EDIT_PREFIX_RE = /^(?:edit|change\s+it|wait\s+change|actually)\b/i;
const COMPLEX_VOICE_CUE_RE =
  /\b(?:switch\s+to\s+(?:shell|agent|safe|auto|full\s+auto)|open\s+(?:files|plans|sessions|models|settings|slash|skills|menu)|close\s+(?:modal|menu)|polish\s+(?:it|that|this|(?:my\s+|the\s+)?draft)|edit\s+(?:my\s+|the\s+)?draft|clear\s+(?:my\s+|the\s+)?draft|new\s+chat|end\s+(?:the\s+)?session|cancel\s+(?:the\s+)?task|stop\s+listening)\b/i;
const TRAILING_SEND_RE =
  /^(.*?)(?:,?\s+(?:and|then)\s+(?:send(?:\s+(?:it|that|message))?|submit(?:\s+it)?))[.!?\s]*$/i;
const APPEND_PREFIX_RE = /^(?:and\s+also|also|plus),?\s+(.+)$/i;
const EXPLICIT_PLAN_RE =
  /^(?:please\s+|kindly\s+)?(?:start|make|create|draft|write)\s+(?:me\s+)?(?:a\s+)?plan\s+(?:to|for|about|on)\s+(.+)$/i;
const PLAN_PREFIX_RE = /^\/plan(?:\s+|$)/i;
const PLAN_WORD_RE = /\bplan\b/i;

const SPOKEN_SLASH_RULES: ReadonlyArray<{ pattern: RegExp; command?: string }> = [
  {
    pattern: /^slash\s+gardener[\s-]+plan(?:\s+(.*)|[.!?,;:]*)$/i,
    command: "/gardener-plan",
  },
  {
    pattern: /^slash\s+grill[\s-]+me(?:\s+(.*)|[.!?,;:]*)$/i,
    command: "/grill-me",
  },
  {
    pattern: /^slash\s+antigravity[\s-]+guide(?:\s+(.*)|[.!?,;:]*)$/i,
    command: "/antigravity-guide",
  },
  {
    pattern:
      /^slash\s+(plan|compact|goal|boost|learn|schedule|teamwork|browser)(?:\s+(.*)|[.!?,;:]*)$/i,
  },
  {
    pattern: /^slash\s+([a-z][a-z0-9_-]{1,31})(?:\s+(.*)|[.!?,;:]*)$/i,
  },
];

function parseSpokenSlashCommand(text: string): string | null {
  const trimmed = text.trim();
  for (const rule of SPOKEN_SLASH_RULES) {
    const match = rule.pattern.exec(trimmed);
    if (!match) {
      continue;
    }
    const cmd = rule.command ?? `/${match[1].toLowerCase()}`;
    const args = (rule.command ? match[1] : match[2])?.trim();
    return args ? `${cmd} ${args}` : cmd;
  }
  return null;
}

const CANCEL_PHRASES = new Set([
  "no",
  "nope",
  "nah",
  "cancel",
  "cancel it",
  "cancel that",
  "stop",
  "abort",
  "never mind",
  "nevermind",
  "don't send",
  "dont send",
  "do not send",
  "don't end",
  "dont end",
  "do not end",
  "dismiss",
]);

const EDIT_PHRASES = new Set([
  "edit",
  "edit it",
  "edit draft",
  "edit the draft",
  "change",
  "change it",
  "wait",
  "wait change it",
  "revise",
  "modify",
]);

const APPROVE_PHRASES = new Set([
  "yes",
  "yeah",
  "yep",
  "yup",
  "ok",
  "okay",
  "sure",
  "send",
  "send it",
  "send that",
  "okay send",
  "ok send",
  "yes send",
  "yes send it",
  "confirm",
  "confirmed",
  "approve",
  "approved",
  "go ahead",
  "do it",
  "proceed",
  "implement",
  "run it",
  "run that",
  "yes end",
  "yes end it",
  "end it",
  "confirm end",
]);

const CONTROL_ACTION_MAP: ReadonlyMap<string, FastRouteMatch> = new Map([
  // Send
  ["send", { actions: [{ type: "send_message" }], reason: "control:send" }],
  ["send it", { actions: [{ type: "send_message" }], reason: "control:send" }],
  ["send that", { actions: [{ type: "send_message" }], reason: "control:send" }],
  ["send message", { actions: [{ type: "send_message" }], reason: "control:send" }],
  ["send the message", { actions: [{ type: "send_message" }], reason: "control:send" }],
  ["submit", { actions: [{ type: "send_message" }], reason: "control:send" }],
  ["submit it", { actions: [{ type: "send_message" }], reason: "control:send" }],
  ["run that", { actions: [{ type: "send_message" }], reason: "control:send" }],
  ["run it", { actions: [{ type: "send_message" }], reason: "control:send" }],

  // Clear draft
  ["clear", { actions: [{ type: "clear_draft" }], reason: "control:clear_draft" }],
  ["clear draft", { actions: [{ type: "clear_draft" }], reason: "control:clear_draft" }],
  ["clear the draft", { actions: [{ type: "clear_draft" }], reason: "control:clear_draft" }],
  ["clear input", { actions: [{ type: "clear_draft" }], reason: "control:clear_draft" }],
  ["erase draft", { actions: [{ type: "clear_draft" }], reason: "control:clear_draft" }],
  ["delete draft", { actions: [{ type: "clear_draft" }], reason: "control:clear_draft" }],

  // Mode switches
  ["shell mode", { actions: [{ type: "switch_mode", mode: "shell" }], reason: "control:switch_mode" }],
  ["switch to shell", { actions: [{ type: "switch_mode", mode: "shell" }], reason: "control:switch_mode" }],
  ["switch to shell mode", { actions: [{ type: "switch_mode", mode: "shell" }], reason: "control:switch_mode" }],
  ["go to shell", { actions: [{ type: "switch_mode", mode: "shell" }], reason: "control:switch_mode" }],
  ["go to shell mode", { actions: [{ type: "switch_mode", mode: "shell" }], reason: "control:switch_mode" }],

  ["agent mode", { actions: [{ type: "switch_mode", mode: "agent" }], reason: "control:switch_mode" }],
  ["switch to agent", { actions: [{ type: "switch_mode", mode: "agent" }], reason: "control:switch_mode" }],
  ["switch to agent mode", { actions: [{ type: "switch_mode", mode: "agent" }], reason: "control:switch_mode" }],
  ["go to agent", { actions: [{ type: "switch_mode", mode: "agent" }], reason: "control:switch_mode" }],
  ["go to agent mode", { actions: [{ type: "switch_mode", mode: "agent" }], reason: "control:switch_mode" }],

  // Modals
  ["open files", { actions: [{ type: "open_modal", modal: "files" }], reason: "control:open_modal" }],
  ["show files", { actions: [{ type: "open_modal", modal: "files" }], reason: "control:open_modal" }],
  ["open file tree", { actions: [{ type: "open_modal", modal: "files" }], reason: "control:open_modal" }],
  ["open project files", { actions: [{ type: "open_modal", modal: "files" }], reason: "control:open_modal" }],

  ["open plans", { actions: [{ type: "open_modal", modal: "plans" }], reason: "control:open_modal" }],
  ["show plans", { actions: [{ type: "open_modal", modal: "plans" }], reason: "control:open_modal" }],
  ["open plan drawer", { actions: [{ type: "open_modal", modal: "plans" }], reason: "control:open_modal" }],

  ["open sessions", { actions: [{ type: "open_modal", modal: "sessions" }], reason: "control:open_modal" }],
  ["show sessions", { actions: [{ type: "open_modal", modal: "sessions" }], reason: "control:open_modal" }],
  ["open chats", { actions: [{ type: "open_modal", modal: "sessions" }], reason: "control:open_modal" }],
  ["switch chat", { actions: [{ type: "open_modal", modal: "sessions" }], reason: "control:open_modal" }],

  ["open models", { actions: [{ type: "open_modal", modal: "models" }], reason: "control:open_modal" }],
  ["show models", { actions: [{ type: "open_modal", modal: "models" }], reason: "control:open_modal" }],
  ["change model", { actions: [{ type: "open_modal", modal: "models" }], reason: "control:open_modal" }],
  ["switch model", { actions: [{ type: "open_modal", modal: "models" }], reason: "control:open_modal" }],

  ["open settings", { actions: [{ type: "open_modal", modal: "settings" }], reason: "control:open_modal" }],
  ["show settings", { actions: [{ type: "open_modal", modal: "settings" }], reason: "control:open_modal" }],
  ["open menu", { actions: [{ type: "open_modal", modal: "settings" }], reason: "control:open_modal" }],

  ["open slash", { actions: [{ type: "open_modal", modal: "slash" }], reason: "control:open_modal" }],
  ["open slash commands", { actions: [{ type: "open_modal", modal: "slash" }], reason: "control:open_modal" }],
  ["show slash commands", { actions: [{ type: "open_modal", modal: "slash" }], reason: "control:open_modal" }],
  ["open skills", { actions: [{ type: "open_modal", modal: "slash" }], reason: "control:open_modal" }],
  ["show skills", { actions: [{ type: "open_modal", modal: "slash" }], reason: "control:open_modal" }],

  // Chat / Task / Session / Audio / Mic
  ["new chat", { actions: [{ type: "new_chat" }], reason: "control:new_chat" }],
  ["start new chat", { actions: [{ type: "new_chat" }], reason: "control:new_chat" }],
  ["start a new chat", { actions: [{ type: "new_chat" }], reason: "control:new_chat" }],

  ["cancel task", { actions: [{ type: "cancel_task" }], reason: "control:cancel_task" }],
  ["cancel the task", { actions: [{ type: "cancel_task" }], reason: "control:cancel_task" }],
  ["stop task", { actions: [{ type: "cancel_task" }], reason: "control:cancel_task" }],
  ["stop the task", { actions: [{ type: "cancel_task" }], reason: "control:cancel_task" }],
  ["abort task", { actions: [{ type: "cancel_task" }], reason: "control:cancel_task" }],

  ["end session", { actions: [{ type: "end_session" }], reason: "control:end_session" }],
  ["end the session", { actions: [{ type: "end_session" }], reason: "control:end_session" }],
  ["stop session", { actions: [{ type: "end_session" }], reason: "control:end_session" }],
  ["disconnect session", { actions: [{ type: "end_session" }], reason: "control:end_session" }],

  ["stop listening", { actions: [{ type: "stop_listening" }], reason: "control:stop_listening" }],
  ["pause mic", { actions: [{ type: "stop_listening" }], reason: "control:stop_listening" }],
  ["pause listening", { actions: [{ type: "stop_listening" }], reason: "control:stop_listening" }],
  ["mute mic", { actions: [{ type: "stop_listening" }], reason: "control:stop_listening" }],
  ["turn off mic", { actions: [{ type: "stop_listening" }], reason: "control:stop_listening" }],

  ["mute", { actions: [{ type: "toggle_speaker", muted: true }], reason: "control:toggle_speaker" }],
  ["mute speaker", { actions: [{ type: "toggle_speaker", muted: true }], reason: "control:toggle_speaker" }],
  ["mute audio", { actions: [{ type: "toggle_speaker", muted: true }], reason: "control:toggle_speaker" }],
  ["turn off speaker", { actions: [{ type: "toggle_speaker", muted: true }], reason: "control:toggle_speaker" }],

  ["unmute", { actions: [{ type: "toggle_speaker", muted: false }], reason: "control:toggle_speaker" }],
  ["unmute speaker", { actions: [{ type: "toggle_speaker", muted: false }], reason: "control:toggle_speaker" }],
  ["unmute audio", { actions: [{ type: "toggle_speaker", muted: false }], reason: "control:toggle_speaker" }],
  ["turn on speaker", { actions: [{ type: "toggle_speaker", muted: false }], reason: "control:toggle_speaker" }],

  ["stop speaking", { actions: [{ type: "stop_speaking" }], reason: "control:stop_speaking" }],
  ["stop talking", { actions: [{ type: "stop_speaking" }], reason: "control:stop_speaking" }],
  ["be quiet", { actions: [{ type: "stop_speaking" }], reason: "control:stop_speaking" }],
]);

const AGENT_MODE_ACTION_MAP: ReadonlyMap<string, FastRouteMatch> = new Map([
  ["safe mode", { actions: [{ type: "switch_agent_mode", agent_mode: "safe" }], reason: "control:switch_agent_mode" }],
  ["switch to safe", { actions: [{ type: "switch_agent_mode", agent_mode: "safe" }], reason: "control:switch_agent_mode" }],
  ["switch to safe mode", { actions: [{ type: "switch_agent_mode", agent_mode: "safe" }], reason: "control:switch_agent_mode" }],
  ["full auto", { actions: [{ type: "switch_agent_mode", agent_mode: "auto" }], reason: "control:switch_agent_mode" }],
  ["full auto mode", { actions: [{ type: "switch_agent_mode", agent_mode: "auto" }], reason: "control:switch_agent_mode" }],
  ["auto mode", { actions: [{ type: "switch_agent_mode", agent_mode: "auto" }], reason: "control:switch_agent_mode" }],
  ["switch to full auto", { actions: [{ type: "switch_agent_mode", agent_mode: "auto" }], reason: "control:switch_agent_mode" }],
  ["switch to auto", { actions: [{ type: "switch_agent_mode", agent_mode: "auto" }], reason: "control:switch_agent_mode" }],
  ["switch to auto mode", { actions: [{ type: "switch_agent_mode", agent_mode: "auto" }], reason: "control:switch_agent_mode" }],
]);

const CLOSE_MODAL_PHRASES = new Set([
  "close",
  "close modal",
  "close menu",
  "close that",
  "dismiss",
]);

function normalizeCommandText(raw: string): string {
  return raw
    .trim()
    .replace(/^["'\s]+|["'\s]+$/g, "")
    .replace(/[.!?,;:]+$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Resolve clear spoken confirmation replies deterministically before calling `llama.rn`. */
export function tryFastRouteConfirmation(
  transcript: string,
): VoiceConfirmationDecision | null {
  const norm = normalizeCommandText(transcript);
  if (!norm) {
    return null;
  }
  if (CANCEL_PHRASES.has(norm)) {
    return "cancel";
  }
  if (EDIT_PHRASES.has(norm) || EDIT_PREFIX_RE.test(norm)) {
    return "edit";
  }
  if (!NEGATION_RE.test(norm) && APPROVE_PHRASES.has(norm)) {
    return "approve";
  }
  return null;
}

/**
 * Resolve unambiguous single-intent control commands and clean Agent prompts in ~1 ms
 * before falling back to `llama.rn`.
 */
export function tryFastRouteVoiceActions(
  input: FastRouteInput,
): FastRouteMatch | null {
  const rawTrimmed = input.transcript.trim();
  if (!rawTrimmed) {
    return null;
  }

  const norm = normalizeCommandText(rawTrimmed);
  if (!norm) {
    return null;
  }

  const controlMatch = CONTROL_ACTION_MAP.get(norm);
  if (controlMatch) {
    return {
      actions: controlMatch.actions.map((a) => ({ ...a })),
      reason: controlMatch.reason,
    };
  }

  if (input.mode === "agent") {
    const agentModeMatch = AGENT_MODE_ACTION_MAP.get(norm);
    if (agentModeMatch) {
      return {
        actions: agentModeMatch.actions.map((a) => ({ ...a })),
        reason: agentModeMatch.reason,
      };
    }
  }

  if (input.activeModal !== "none" && CLOSE_MODAL_PHRASES.has(norm)) {
    return {
      actions: [{ type: "close_modal" }],
      reason: "control:close_modal",
    };
  }

  // Only fast-path free-form prompts in Agent Mode; Shell Mode & explicit polish fall back to llama.rn.
  if (input.mode !== "agent") {
    return null;
  }

  if (norm === "polish" || COMPLEX_VOICE_CUE_RE.test(rawTrimmed)) {
    return null;
  }

  let promptBody = rawTrimmed;
  let wantsSend = false;
  const trailingMatch = TRAILING_SEND_RE.exec(rawTrimmed);
  if (trailingMatch) {
    const candidate = trailingMatch[1].trim();
    if (!candidate) {
      return null;
    }
    promptBody = candidate;
    wantsSend = true;
  }

  const spokenSlash = parseSpokenSlashCommand(promptBody);
  const wordCount = promptBody.split(/\s+/).filter(Boolean).length;
  if (spokenSlash === null && !promptBody.startsWith("/") && wordCount < 2) {
    return null;
  }

  let finalText = promptBody;
  let reason = wantsSend ? "agent:prompt_and_send" : "agent:prompt";
  if (spokenSlash !== null) {
    finalText = spokenSlash;
    reason = wantsSend ? "agent:slash_and_send" : "agent:slash";
  } else if (!promptBody.startsWith("/")) {
    const appendMatch =
      input.draft.trim().length > 0 ? APPEND_PREFIX_RE.exec(promptBody) : null;
    if (appendMatch && appendMatch[1].trim()) {
      finalText = `${input.draft.trim()} ${appendMatch[1].trim()}`;
      reason = wantsSend ? "agent:append_and_send" : "agent:append";
    } else {
      const planMatch = EXPLICIT_PLAN_RE.exec(promptBody);
      if (planMatch && planMatch[1].trim()) {
        finalText = `/plan ${planMatch[1].trim()}`;
        reason = wantsSend ? "agent:plan_and_send" : "agent:plan";
      }
    }
  }

  if (
    CONTROL_CHAR_RE.test(finalText) ||
    finalText.length > getMaxCommandChars("agent")
  ) {
    return null;
  }

  const actions: VoiceAgentAction[] = wantsSend
    ? [{ type: "set_draft", text: finalText }, { type: "send_message" }]
    : [{ type: "set_draft", text: finalText }];

  return { actions, reason };
}

/**
 * Strip hallucinated `/plan` prefixes from `llama.rn` `set_draft` outputs when the
 * user's spoken transcript never asked for a plan.
 */
export function sanitizeLlmVoiceActions(
  actions: readonly VoiceAgentAction[],
  transcript: string,
): VoiceAgentAction[] {
  const userMentionedPlan = PLAN_WORD_RE.test(transcript);
  const fallbackTranscript = transcript.trim();

  return actions.map((action) => {
    if (action.type !== "set_draft" || userMentionedPlan) {
      return action;
    }
    const trimmed = action.text.trim();
    if (!PLAN_PREFIX_RE.test(trimmed)) {
      return action;
    }
    const stripped = trimmed.replace(PLAN_PREFIX_RE, "").trim();
    return {
      type: "set_draft",
      text: stripped || fallbackTranscript,
    };
  });
}

function truncatePreview(text: string, maxLen = 60): string {
  const singleLine = text.replace(/\s+/g, " ").trim();
  if (singleLine.length <= maxLen) {
    return singleLine;
  }
  return `${singleLine.slice(0, maxLen - 3)}...`;
}

/** Format a concise single-line summary of voice actions for `[MOBILE]` diagnostic logs. */
export function formatActionLogSummary(actions: readonly VoiceAgentAction[]): string {
  return actions
    .map((action) => {
      switch (action.type) {
        case "set_draft":
        case "polish_draft":
          return `${action.type}("${truncatePreview(action.text)}")`;
        case "switch_mode":
          return `switch_mode(${action.mode})`;
        case "switch_agent_mode":
          return `switch_agent_mode(${action.agent_mode})`;
        case "open_modal":
          return `open_modal(${action.modal})`;
        default:
          return action.type;
      }
    })
    .join(", ");
}
