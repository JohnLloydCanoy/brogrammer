import {
  MAX_VOICE_ACTIONS_PER_TURN,
  VOICE_CONFIRMATION_DECISIONS,
  VOICE_MODAL_TARGETS,
  type VoiceAgentAction,
  type VoiceConfirmationDecision,
  type VoiceModalTarget,
} from "../../constants/voiceAgentRules";
import type { AgentMode, CommandMode } from "../../types/protocol";
import { getMaxCommandChars } from "../ui/validation";

export interface ParseVoiceActionsOptions {
  maxActions?: number;
  mode?: CommandMode;
}

export type ParseVoiceActionsResult =
  | { ok: true; actions: VoiceAgentAction[] }
  | { ok: false; error: string; raw: string };

export type ParseVoiceConfirmationResult =
  | { ok: true; decision: VoiceConfirmationDecision }
  | { ok: false; error: string; raw: string };

const CONTROL_CHAR_RE = /[\x00-\x08\x0b-\x1f\x7f]/;
const CODE_FENCE_RE = /^```(?:json)?\s*([\s\S]*?)\s*```$/i;

const MODAL_TARGET_SET: ReadonlySet<string> = new Set(VOICE_MODAL_TARGETS);
const CONFIRMATION_DECISION_SET: ReadonlySet<string> = new Set(
  VOICE_CONFIRMATION_DECISIONS,
);
const ZERO_ARG_ACTIONS = new Set([
  "clear_draft",
  "close_modal",
  "new_chat",
  "send_message",
  "cancel_task",
  "end_session",
  "stop_listening",
  "stop_speaking",
  "no_op",
] as const);

function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const match = CODE_FENCE_RE.exec(trimmed);
  return match ? match[1].trim() : trimmed;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(
  obj: Record<string, unknown>,
  expected: readonly string[],
): boolean {
  const keys = Object.keys(obj);
  return keys.length === expected.length && expected.every((key) => key in obj);
}

function hasOnlyAllowedKeys(
  obj: Record<string, unknown>,
  allowed: readonly string[],
): boolean {
  const allowedSet = new Set(allowed);
  return Object.keys(obj).every((key) => allowedSet.has(key));
}

function parseJsonPayload(
  raw: string,
): { ok: true; value: unknown } | { ok: false; error: string } {
  const cleaned = stripCodeFences(raw);
  if (!cleaned) {
    return { ok: false, error: "Empty response." };
  }
  try {
    return { ok: true, value: JSON.parse(cleaned) };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid JSON.";
    return { ok: false, error: `Invalid JSON: ${message}` };
  }
}

function validateTextAction(
  obj: Record<string, unknown>,
  type: "set_draft" | "polish_draft",
  index: number,
  effectiveMode?: CommandMode,
): { ok: true; action: VoiceAgentAction } | { ok: false; error: string } {
  if (!hasExactKeys(obj, ["type", "text"])) {
    return { ok: false, error: `Action[${index}] (${type}) must have exact keys ["type", "text"].` };
  }
  if (typeof obj.text !== "string") {
    return { ok: false, error: `Action[${index}] (${type}) text must be a string.` };
  }
  if (CONTROL_CHAR_RE.test(obj.text)) {
    return { ok: false, error: `Action[${index}] (${type}) text contains invalid control characters.` };
  }
  const trimmed = obj.text.trim();
  if (!trimmed) {
    return { ok: false, error: `Action[${index}] (${type}) text must not be empty.` };
  }
  if (effectiveMode !== undefined) {
    const maxChars = getMaxCommandChars(effectiveMode);
    if (trimmed.length > maxChars) {
      return {
        ok: false,
        error: `Action[${index}] (${type}) text exceeds ${maxChars}-character ${effectiveMode} limit.`,
      };
    }
  }
  return { ok: true, action: { type, text: trimmed } };
}

function validateActionItem(
  item: unknown,
  index: number,
  effectiveMode?: CommandMode,
): { ok: true; action: VoiceAgentAction } | { ok: false; error: string } {
  if (!isPlainObject(item)) {
    return { ok: false, error: `Action[${index}] must be a JSON object.` };
  }
  if (typeof item.type !== "string") {
    return { ok: false, error: `Action[${index}] is missing a string "type" field.` };
  }

  switch (item.type) {
    case "set_draft":
    case "polish_draft":
      return validateTextAction(item, item.type, index, effectiveMode);

    case "switch_mode": {
      if (!hasExactKeys(item, ["type", "mode"])) {
        return { ok: false, error: `Action[${index}] (switch_mode) must have exact keys ["type", "mode"].` };
      }
      if (item.mode !== "shell" && item.mode !== "agent") {
        return { ok: false, error: `Action[${index}] (switch_mode) has invalid mode.` };
      }
      return { ok: true, action: { type: "switch_mode", mode: item.mode as CommandMode } };
    }

    case "switch_agent_mode": {
      if (!hasExactKeys(item, ["type", "agent_mode"])) {
        return {
          ok: false,
          error: `Action[${index}] (switch_agent_mode) must have exact keys ["type", "agent_mode"].`,
        };
      }
      if (item.agent_mode !== "safe" && item.agent_mode !== "auto") {
        return { ok: false, error: `Action[${index}] (switch_agent_mode) has invalid agent_mode.` };
      }
      return {
        ok: true,
        action: { type: "switch_agent_mode", agent_mode: item.agent_mode as AgentMode },
      };
    }

    case "open_modal": {
      if (!hasExactKeys(item, ["type", "modal"])) {
        return { ok: false, error: `Action[${index}] (open_modal) must have exact keys ["type", "modal"].` };
      }
      if (typeof item.modal !== "string" || !MODAL_TARGET_SET.has(item.modal)) {
        return { ok: false, error: `Action[${index}] (open_modal) has invalid modal target.` };
      }
      return {
        ok: true,
        action: { type: "open_modal", modal: item.modal as VoiceModalTarget },
      };
    }

    case "toggle_speaker": {
      if (!hasOnlyAllowedKeys(item, ["type", "muted"])) {
        return { ok: false, error: `Action[${index}] (toggle_speaker) has unexpected keys.` };
      }
      if ("muted" in item) {
        if (typeof item.muted !== "boolean") {
          return { ok: false, error: `Action[${index}] (toggle_speaker) muted must be a boolean.` };
        }
        return { ok: true, action: { type: "toggle_speaker", muted: item.muted } };
      }
      return { ok: true, action: { type: "toggle_speaker" } };
    }

    default: {
      if (!ZERO_ARG_ACTIONS.has(item.type as never)) {
        return { ok: false, error: `Action[${index}] has unknown type "${item.type}".` };
      }
      if (!hasExactKeys(item, ["type"])) {
        return { ok: false, error: `Action[${index}] (${item.type}) must not include extra keys.` };
      }
      return {
        ok: true,
        action: { type: item.type } as VoiceAgentAction,
      };
    }
  }
}

/** Strictly parse and validate a GBNF-constrained `{ "actions": [...] }` LLM response. */
export function parseVoiceActionResponse(
  raw: string,
  options?: ParseVoiceActionsOptions,
): ParseVoiceActionsResult {
  const parsed = parseJsonPayload(raw);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error, raw };
  }

  if (!isPlainObject(parsed.value) || !hasExactKeys(parsed.value, ["actions"])) {
    return {
      ok: false,
      error: 'Response must be a JSON object with exact key ["actions"].',
      raw,
    };
  }

  const rawActions = parsed.value.actions;
  if (!Array.isArray(rawActions)) {
    return { ok: false, error: '"actions" must be an array.', raw };
  }

  const maxActions = options?.maxActions ?? MAX_VOICE_ACTIONS_PER_TURN;
  if (rawActions.length === 0) {
    return { ok: false, error: '"actions" must contain at least 1 action.', raw };
  }
  if (rawActions.length > maxActions) {
    return {
      ok: false,
      error: `"actions" exceeds maximum of ${maxActions} actions per turn.`,
      raw,
    };
  }

  const actions: VoiceAgentAction[] = [];
  let effectiveMode: CommandMode | undefined = options?.mode;

  for (let i = 0; i < rawActions.length; i += 1) {
    const result = validateActionItem(rawActions[i], i, effectiveMode);
    if (!result.ok) {
      return { ok: false, error: result.error, raw };
    }
    if (result.action.type === "switch_mode") {
      effectiveMode = result.action.mode;
    }
    actions.push(result.action);
  }

  return { ok: true, actions };
}

/** Strictly parse and validate a GBNF-constrained `{ "decision": "..." }` confirmation response. */
export function parseVoiceConfirmationResponse(
  raw: string,
): ParseVoiceConfirmationResult {
  const parsed = parseJsonPayload(raw);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error, raw };
  }

  if (!isPlainObject(parsed.value) || !hasExactKeys(parsed.value, ["decision"])) {
    return {
      ok: false,
      error: 'Confirmation response must be a JSON object with exact key ["decision"].',
      raw,
    };
  }

  const decision = parsed.value.decision;
  if (typeof decision !== "string" || !CONFIRMATION_DECISION_SET.has(decision)) {
    return {
      ok: false,
      error: "Confirmation decision must be one of: approve, cancel, edit, no_op.",
      raw,
    };
  }

  return { ok: true, decision: decision as VoiceConfirmationDecision };
}
