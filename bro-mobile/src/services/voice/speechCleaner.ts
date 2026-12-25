import type { TerminalProvider } from "../../types/protocol";

export const LIVE_SILENCE_AUTO_SEND_MS = 2000;

export const LIVE_VOICE_INTENTS = [
  "draft",
  "send",
  "cancel",
  "clear",
  "stop_live",
  "no_op",
] as const;

export type LiveVoiceIntent = (typeof LIVE_VOICE_INTENTS)[number];

export interface LiveVoiceResult {
  intent: LiveVoiceIntent;
  output: string;
}

export type ParseLiveVoiceResult =
  | { ok: true; result: LiveVoiceResult }
  | { ok: false; error: string };

export interface LiveVoicePromptInput {
  input: string;
  draft: string;
  provider: TerminalProvider;
  contextFiles?: readonly string[];
}

export interface LiveDraftPreview {
  committed: string;
  interim: string;
  full: string;
}

export interface LiveSilenceTimerState {
  liveSessionActive: boolean;
  draft: string;
  isSpeechActive: boolean;
  interimTranscript: string;
  isRestructuring: boolean;
  speaking: boolean;
  flowState: string;
  failedAutoSendDraft: string | null;
}

export const LIVE_VOICE_SYSTEM_PROMPT = [
  "You are a fast live speech restructurer for a coding terminal.",
  "Input JSON has: provider, draft, input, files.",
  "Return ONLY JSON: {\"intent\":\"...\",\"output\":\"...\"}.",
  "Allowed intents: draft, send, cancel, clear, stop_live, no_op.",
  "Rules:",
  "- Restructure the full spoken utterance (input, merged with draft if non-empty) for spelling, grammar, punctuation, context-based fillers/self-corrections, and coding terms matching provider and files.",
  "- Preserve the user's meaning strictly without inventing extra tasks.",
  "- Return intent='send' with the cleaned prompt/command in output for valid requests.",
  "- Return intent='no_op', output='' ONLY when the entire input is pure background chatter, noise, or meaningless fragments.",
  "- If the user clearly asks to cancel/abort/ctrl c: intent='cancel', output=''.",
  "- If the user clearly asks to clear/scratch that/start over: intent='clear', output=''.",
  "- If the user clearly asks to stop live/end live/stop listening/turn off mic: intent='stop_live', output=''.",
].join("\n");

export const LIVE_VOICE_GBNF = String.raw`root ::= "{\"intent\":\"" intent "\",\"output\":" string "}"
intent ::= "draft" | "send" | "cancel" | "clear" | "stop_live" | "no_op"
string ::= "\"" char* "\""
char ::= [^"\\\x00-\x1f] | "\\" (["\\/bfnrt] | "u" [0-9a-fA-F] [0-9a-fA-F] [0-9a-fA-F] [0-9a-fA-F])`;

const MAX_LIVE_CONTEXT_FILES = 15;
const MAX_LIVE_DRAFT_CHARS = 800;

const FILLER_PHRASE_RE =
  /\b(?:u+h-huh|m+m-hm+|u+m+|u+h+m*|e+r+m*|h+m+|m{2,}|a+h+|you\s+know|i\s+mean)\b/gi;
const HYPHEN_STUTTER_RE = /\b([a-zA-Z]{1,2})(?:-\1)+-([a-zA-Z]+)\b/g;
const SINGLE_LETTER_STUTTER_RE = /\b([b-hj-zB-HJ-Z])\s+\1([a-zA-Z]{2,})\b/g;
const DUPLICATE_WORD_RE = /\b(\w+)(?:[\s,]+\1)+\b/gi;
const SPOKEN_SLASH_RE =
  /^\s*slash\s+(model|plan|compact|goal|grill[\s-]*me|help|clear|voice)\b/i;
const SPOKEN_FILENAME_RE =
  /\b([a-zA-Z0-9]+(?:\s+[a-zA-Z0-9]+){0,3})\s+dot\s+(tsx?|jsx?|py|json|md|css|html|sh|yml|yaml|sql|go|rs|toml)\b/gi;

const MISHEARING_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(?:e\s+g\s+y|egy|anti[\s-]*gravity)\b/gi, "agy"],
  [/\bbro\s*(?:cell\s*i|c\s*l\s*i|silly)\b/gi, "bro-cli"],
  [/\bbro\s+mobile\b/gi, "bro-mobile"],
  [/\bcode\s+x\b/gi, "codex"],
  [/\bcloud\s+code\b/gi, "claude code"],
  [/\b(?:claud|clawed)\b/gi, "claude"],
  [/\bjay\s+son\b/gi, "JSON"],
  [/\bpie\s+test\b/gi, "pytest"],
  [/\btype\s+check\b/gi, "typecheck"],
  [/\bcontrol\s+c\b/gi, "Ctrl+C"],
  [
    /\bget\s+(status|diff|commit|branch|checkout|merge|push|pull|log)\b/gi,
    "git $1",
  ],
];

const STOP_LIVE_RE =
  /^(?:stop\s+live|end\s+live|stop\s+listening|exit\s+live(?:\s+mode)?|turn\s+off(?:\s+the)?\s+mic)[.!?]*$/i;
const CANCEL_RE =
  /^(?:cancel|abort|stop\s+running|ctrl\s*\+?\s*c)[.!?]*$/i;
const CLEAR_RE =
  /^(?:clear(?:\s+(?:draft|that|it))?|scratch\s+that|start\s+over)[.!?]*$/i;
const EXACT_SEND_RE =
  /^(?:send(?:\s+it|\s+that|\s+now)?|go\s+ahead|run\s+it|submit(?:\s+it)?)[.!?]*$/i;
const TRAILING_SEND_RE =
  /^(.+?)(?:[\s,;]+(?:and\s+)?)(?:send(?:\s+it|\s+that|\s+now)?|go\s+ahead|run\s+it|submit(?:\s+it)?)[.!?]*$/i;

function normalizeFileKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function buildBasenameLookup(contextFiles: readonly string[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const filePath of contextFiles) {
    const slashIdx = Math.max(filePath.lastIndexOf("/"), filePath.lastIndexOf("\\"));
    const basename = slashIdx >= 0 ? filePath.slice(slashIdx + 1) : filePath;
    if (!basename) {
      continue;
    }
    const key = normalizeFileKey(basename);
    if (key && !map.has(key)) {
      map.set(key, basename);
    }
  }
  return map;
}

/** Fast deterministic cleanup for fillers, stutters, STT mishearings, and spoken filenames. */
export function cleanSpokenTranscript(
  raw: string,
  contextFiles?: readonly string[],
): string {
  if (!raw || !raw.trim()) {
    return "";
  }

  let text = raw.replace(/\s+/g, " ").trim();
  text = text.replace(FILLER_PHRASE_RE, " ");
  text = text.replace(HYPHEN_STUTTER_RE, (match, prefix: string, word: string) => {
    const full = `${prefix}${word}`;
    if (word.toLowerCase().startsWith(prefix.toLowerCase())) {
      return word;
    }
    if (full.length > prefix.length) {
      return full;
    }
    return match;
  });
  text = text.replace(
    /\b([a-zA-Z]{1,2})-([a-zA-Z]+)\b/g,
    (match, prefix: string, word: string) =>
      word.length >= prefix.length &&
      word.toLowerCase().startsWith(prefix.toLowerCase())
        ? word
        : match,
  );
  text = text.replace(SINGLE_LETTER_STUTTER_RE, "$1$2");

  // Collapse adjacent duplicate words twice so triples ("the the the") reduce to one.
  text = text.replace(DUPLICATE_WORD_RE, "$1");
  text = text.replace(DUPLICATE_WORD_RE, "$1");

  text = text.replace(SPOKEN_SLASH_RE, (_match, cmd: string) => {
    const normalized = cmd.toLowerCase().replace(/\s+/g, "-");
    return `/${normalized}`;
  });

  for (const [pattern, replacement] of MISHEARING_REPLACEMENTS) {
    text = text.replace(pattern, replacement);
  }

  if (contextFiles && contextFiles.length > 0) {
    const lookup = buildBasenameLookup(contextFiles);
    if (lookup.size > 0) {
      text = text.replace(
        SPOKEN_FILENAME_RE,
        (match, stem: string, ext: string) => {
          const words = stem.trim().split(/\s+/);
          for (let start = 0; start < words.length; start += 1) {
            const candidateWords = words.slice(start);
            const candidateKey = normalizeFileKey(`${candidateWords.join("")}${ext}`);
            const resolved = lookup.get(candidateKey);
            if (resolved) {
              const prefix = start > 0 ? `${words.slice(0, start).join(" ")} ` : "";
              return `${prefix}${resolved}`;
            }
          }
          return match;
        },
      );
    }
  }

  text = text
    .replace(/\s+,/g, ",")
    .replace(/\s+\./g, ".")
    .replace(/\s+([!?])/g, "$1")
    .replace(/(?:,\s*){2,}/g, ", ")
    .replace(/^[,\s]+/, "")
    .replace(/[,\s]+$/, "")
    .replace(/\s+/g, " ")
    .trim();

  return text;
}

function selectRelevantFiles(
  input: string,
  draft: string,
  contextFiles?: readonly string[],
): string[] {
  if (!contextFiles || contextFiles.length === 0) {
    return [];
  }
  const tokens = Array.from(
    new Set(
      `${input} ${draft}`
        .toLowerCase()
        .split(/[^a-z0-9_]+/)
        .filter((token) => token.length >= 2),
    ),
  );
  if (tokens.length === 0) {
    return [];
  }

  const scored: Array<{ path: string; score: number; index: number }> = [];
  for (let i = 0; i < contextFiles.length; i += 1) {
    const filePath = contextFiles[i];
    const lower = filePath.toLowerCase();
    const slashIdx = Math.max(lower.lastIndexOf("/"), lower.lastIndexOf("\\"));
    const base = slashIdx >= 0 ? lower.slice(slashIdx + 1) : lower;
    let score = 0;
    for (const token of tokens) {
      if (lower.includes(token)) {
        score += 1;
        if (base.includes(token)) {
          score += 1;
        }
      }
    }
    if (score > 0) {
      scored.push({ path: filePath, score, index: i });
    }
  }
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.slice(0, MAX_LIVE_CONTEXT_FILES).map((item) => item.path);
}

/** Build the compact `{ provider, draft, input, files }` user prompt for the local LLM. */
export function formatLiveVoiceUserMessage(params: LiveVoicePromptInput): string {
  const truncatedDraft =
    params.draft.length > MAX_LIVE_DRAFT_CHARS
      ? params.draft.slice(0, MAX_LIVE_DRAFT_CHARS)
      : params.draft;

  return JSON.stringify({
    provider: params.provider,
    draft: truncatedDraft,
    input: params.input.trim(),
    files: selectRelevantFiles(params.input, params.draft, params.contextFiles),
  });
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*\n([\s\S]*?)\n```$/i.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
}

/** Parse and validate the strict `{ intent, output }` response from the local LLM. */
export function parseLiveVoiceResponse(raw: string): ParseLiveVoiceResult {
  const cleaned = stripJsonFences(raw);
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) {
    return { ok: false, error: "Local voice model did not return valid JSON." };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return { ok: false, error: "Could not parse local voice JSON output." };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "Local voice output must be a JSON object." };
  }

  const obj = parsed as { intent?: unknown; output?: unknown };
  if (
    typeof obj.intent !== "string" ||
    !(LIVE_VOICE_INTENTS as readonly string[]).includes(obj.intent)
  ) {
    return { ok: false, error: "Local voice output had an invalid intent." };
  }
  if (typeof obj.output !== "string") {
    return { ok: false, error: "Local voice output must include a string output." };
  }

  return {
    ok: true,
    result: {
      intent: obj.intent as LiveVoiceIntent,
      output: obj.output.trim(),
    },
  };
}

function appendDraft(currentDraft: string, nextChunk: string): string {
  const base = currentDraft.trim();
  const chunk = nextChunk.trim();
  if (!base) {
    return chunk;
  }
  if (!chunk) {
    return base;
  }
  return `${base} ${chunk}`;
}

/** Return true when cleaned text is strictly a standalone send/cancel/clear/stop_live cue. */
export function isPureLiveControlIntent(intent: LiveVoiceIntent, cleanedInput: string): boolean {
  if (intent === "stop_live" || intent === "cancel" || intent === "clear") {
    return true;
  }
  if (intent === "send" && EXACT_SEND_RE.test(cleanedInput.trim())) {
    return true;
  }
  return false;
}

/** Deterministic intent router used as a 0ms control fast-path and no-LLM fallback. */
export function resolveDeterministicLiveVoice(
  cleanedInput: string,
  currentDraft: string,
): LiveVoiceResult {
  const text = cleanedInput.trim();
  if (!text) {
    return { intent: "no_op", output: "" };
  }
  if (STOP_LIVE_RE.test(text)) {
    return { intent: "stop_live", output: "" };
  }
  if (CANCEL_RE.test(text)) {
    return { intent: "cancel", output: "" };
  }
  if (CLEAR_RE.test(text)) {
    return { intent: "clear", output: "" };
  }
  if (EXACT_SEND_RE.test(text)) {
    const ready = currentDraft.trim();
    return ready ? { intent: "send", output: ready } : { intent: "no_op", output: "" };
  }
  const trailingSend = TRAILING_SEND_RE.exec(text);
  if (trailingSend) {
    const utterance = trailingSend[1].trim();
    const combined = appendDraft(currentDraft, utterance);
    return combined ? { intent: "send", output: combined } : { intent: "no_op", output: "" };
  }
  return { intent: "draft", output: appendDraft(currentDraft, text) };
}

/** Combine the committed live draft with cleaned in-progress interim speech. */
export function buildLiveDraftPreview(
  draft: string,
  interimTranscript: string,
  contextFiles?: readonly string[],
): LiveDraftPreview {
  const committed = draft.trim();
  const interim = cleanSpokenTranscript(interimTranscript, contextFiles);
  const full = appendDraft(committed, interim);
  return { committed, interim, full };
}

/** Return true only when live mode is quiet with a sendable draft that has not already failed. */
export function shouldArmLiveSilenceTimer(state: LiveSilenceTimerState): boolean {
  const trimmedDraft = state.draft.trim();
  return (
    state.liveSessionActive &&
    trimmedDraft.length > 0 &&
    !state.isSpeechActive &&
    state.interimTranscript.trim().length === 0 &&
    !state.isRestructuring &&
    !state.speaking &&
    state.flowState === "normal" &&
    trimmedDraft !== state.failedAutoSendDraft
  );
}

/** Bound live-voice LLM generation length for responsive ~1s mobile restructuring. */
export function computeLiveVoiceMaxTokens(text: string): number {
  return Math.min(160, Math.max(64, Math.ceil(text.trim().length / 2) + 32));
}
