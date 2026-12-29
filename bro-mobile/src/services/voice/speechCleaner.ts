import type { TerminalProvider } from "../../types/protocol";

export const LIVE_SILENCE_AUTO_SEND_MS = 1200;
export const LIVE_SPECULATIVE_POLISH_DELAY_MS = 250;
export const LIVE_POLISH_HARD_TIMEOUT_MS = 1200;
export const TERMINAL_READBACK_SETTLE_MS = 350;
export const LIVE_HIGH_CONFIDENCE_THRESHOLD = 0.78;
export const LIVE_BARGE_IN_MIN_CONFIDENCE = 0.72;
export const MAX_LIVE_POLISH_INPUT_CHARS = 450;
export const TTS_ECHO_TAIL_MS = 2500;
export const POLISH_BATCH_MIN_CHARS = 13;
export const POLISH_BATCH_MAX_CHARS = 350;
export const HOLD_RING_MIN_PROGRESS = 0.06;
export const HOLD_RING_TARGET_CHARS = 1000;

export const LIVE_VOICE_INTENTS = [
  "draft",
  "send",
  "cancel",
  "clear",
  "stop_live",
  "no_op",
] as const;

export type LiveVoiceIntent = (typeof LIVE_VOICE_INTENTS)[number];
export type LiveSendMode = "auto" | "safe";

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
  autoSendEnabled?: boolean;
  isHoldRecording?: boolean;
  isPaused?: boolean;
}

export interface LivePolishCheckInput {
  text: string;
  minConfidence: number;
  provider: TerminalProvider;
}

export interface VoiceBargeInCheckInput {
  text: string;
  spokenText: string;
  confidence?: number;
}

export const LIVE_VOICE_SYSTEM_PROMPT = [
  "Fix coding-terminal speech transcript. Return ONLY JSON: {\"intent\":\"...\",\"output\":\"...\"}.",
  "Allowed intents: send, cancel, clear, stop_live, no_op.",
  "Fix spelling, grammar, self-corrections, and coding/file terms using provider and files. Preserve meaning.",
  "Use intent='no_op', output='' ONLY for pure background noise or meaningless chatter.",
].join("\n");

export const LIVE_POLISH_SYSTEM_PROMPT = [
  "Fix phonetic, spelling, filler, and grammar errors in this speech-to-text coding prompt.",
  "Preserve exact meaning. Never answer it. Output ONLY the single corrected line, or NOOP if pure noise.",
].join("\n");

export const LIVE_VOICE_GBNF = String.raw`root ::= "{\"intent\":\"" intent "\",\"output\":" string "}"
intent ::= "draft" | "send" | "cancel" | "clear" | "stop_live" | "no_op"
string ::= "\"" char* "\""
char ::= [^"\\\x00-\x1f] | "\\" (["\\/bfnrt] | "u" [0-9a-fA-F] [0-9a-fA-F] [0-9a-fA-F] [0-9a-fA-F])`;

const MAX_LIVE_CONTEXT_FILES = 5;
const MAX_LIVE_DRAFT_CHARS = 2000;

const ALLOWED_SINGLE_WORDS = new Set([
  "yes",
  "no",
  "ok",
  "okay",
  "continue",
  "approve",
  "retry",
  "help",
  "exit",
  "status",
  "diff",
  "ls",
  "pwd",
  "done",
  "go",
  "next",
  "back",
  "skip",
  "y",
  "n",
]);
const CONTEXT_FILLER_OR_CORRECTION_RE =
  /\b(?:like|basically|actually|literally|sort\s+of|kind\s+of|so\s+yeah|wait\s+no|no\s+wait|never\s*mind|i\s+meant|instead\s+of\s+that|rather)\b/i;
const UNRESOLVED_SPOKEN_SYNTAX_RE =
  /\b(?:dot\s+[a-z]{1,5}|slash\s+[a-z]+|underscore|hyphen|backtick)\b/i;
const REPEATED_BIGRAM_RE = /\b([a-z0-9]+\s+[a-z0-9]+)\s+\1\b/i;
const BARGE_IN_CUE_RE =
  /^(?:stop|wait|hold\s+on|cancel|quiet|mute|shut\s+up|hey|excuse\s+me)\b/i;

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
  const seen = new Set<string>();
  const basenames: string[] = [];
  for (const item of scored) {
    const slashIdx = Math.max(item.path.lastIndexOf("/"), item.path.lastIndexOf("\\"));
    const basename = slashIdx >= 0 ? item.path.slice(slashIdx + 1) : item.path;
    const key = basename.toLowerCase();
    if (!basename || seen.has(key)) {
      continue;
    }
    seen.add(key);
    basenames.push(basename);
    if (basenames.length >= MAX_LIVE_CONTEXT_FILES) {
      break;
    }
  }
  return basenames;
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
  options?: { allowVoiceSend?: boolean },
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
  if (options?.allowVoiceSend ?? true) {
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
    (state.autoSendEnabled ?? true) &&
    !state.isHoldRecording &&
    !state.isPaused &&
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

export interface PolishBatchSlice {
  text: string;
  nextConsumedLen: number;
}

/** Pick the next unpolished draft batch (sentence/word-aligned) without cutting mid-word. */
export function selectNextPolishBatch(
  rawDraft: string,
  consumedLen: number,
  options?: { minChars?: number; maxChars?: number; flush?: boolean },
): PolishBatchSlice | null {
  const minChars = options?.minChars ?? POLISH_BATCH_MIN_CHARS;
  const maxChars = Math.max(1, options?.maxChars ?? POLISH_BATCH_MAX_CHARS);
  const flush = options?.flush === true;

  let start = Math.max(0, Math.min(rawDraft.length, consumedLen));
  while (start < rawDraft.length && /\s/.test(rawDraft[start])) {
    start += 1;
  }
  const remaining = rawDraft.slice(start).trimEnd();
  if (!remaining || (!flush && remaining.length < minChars)) {
    return null;
  }
  if (remaining.length <= maxChars) {
    return {
      text: remaining,
      nextConsumedLen: start + remaining.length,
    };
  }

  const windowSlice = remaining.slice(0, maxChars);
  const minSentenceIdx = Math.floor(maxChars * 0.4);
  let breakIdx = -1;
  const sentenceRe = /[.!?](?:\s|$)/g;
  let match: RegExpExecArray | null;
  while ((match = sentenceRe.exec(windowSlice)) !== null) {
    const endIdx = match.index + 1;
    if (endIdx >= minSentenceIdx) {
      breakIdx = endIdx;
    }
  }
  if (breakIdx <= 0) {
    const lastSpace = windowSlice.lastIndexOf(" ");
    breakIdx = lastSpace > 0 ? lastSpace : maxChars;
  }

  const text = remaining.slice(0, breakIdx).trimEnd();
  if (!text) {
    return null;
  }
  return {
    text,
    nextConsumedLen: start + breakIdx,
  };
}

/** Combine polished prefix with any unpolished raw tail spoken after `consumedLen`. */
export function mergePolishedDraft(
  polishedPrefix: string,
  rawDraft: string,
  consumedLen: number,
): string {
  const clamped = Math.max(0, Math.min(rawDraft.length, consumedLen));
  return appendDraft(polishedPrefix.trim(), rawDraft.slice(clamped).trim());
}

/** Normalize hold-to-talk prompt length into a visible outer progress ring ratio [0.06..1]. */
export function computeHoldTextProgress(
  text: string,
  targetChars: number = HOLD_RING_TARGET_CHARS,
): number {
  if (targetChars <= 0) {
    return 1;
  }
  return Math.min(1, Math.max(HOLD_RING_MIN_PROGRESS, text.trim().length / targetChars));
}

/** Compute clockwise half-circle rotation angles (deg) for a pure-RN circular progress ring. */
export function computeCircularProgressAngles(progress: number): {
  rightDeg: number;
  leftDeg: number;
} {
  const clamped = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
  return {
    rightDeg: -180 + Math.min(clamped, 0.5) * 360,
    leftDeg: -180 + Math.max(0, clamped - 0.5) * 360,
  };
}

/** Format a compact plain-text user message for grammar-free phonetic polishing. */
export function formatLivePolishUserMessage(params: LiveVoicePromptInput): string {
  const files = selectRelevantFiles(params.input, params.draft, params.contextFiles);
  const raw = appendDraft(params.draft, params.input);
  if (files.length > 0) {
    return `Provider: ${params.provider}\nFiles: ${files.join(", ")}\nText: "${raw}"`;
  }
  return `Provider: ${params.provider}\nText: "${raw}"`;
}

/** Parse plain-text polish output with prefix/quote cleanup and anti-hallucination length guard. */
export function parseLivePolishResponse(
  raw: string,
  fallbackText: string,
): ParseLiveVoiceResult {
  const stripped = stripJsonFences(raw);
  const firstLine =
    stripped
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? "";

  let cleaned = firstLine
    .replace(/^(?:output|fixed|corrected|rewritten|result|text)\s*:\s*/i, "")
    .trim();
  if (
    cleaned.length >= 2 &&
    ((cleaned.startsWith('"') && cleaned.endsWith('"')) ||
      (cleaned.startsWith("'") && cleaned.endsWith("'")))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  if (!cleaned) {
    return { ok: false, error: "Local polish model returned empty output." };
  }
  if (/^no[\s_-]*op[.!?]*$/i.test(cleaned)) {
    return { ok: true, result: { intent: "no_op", output: "" } };
  }

  const origLen = fallbackText.trim().length;
  const maxAllowed = Math.max(Math.ceil(origLen * 2.2), origLen + 80);
  if (origLen > 0 && cleaned.length > maxAllowed) {
    return {
      ok: false,
      error: "Local polish output expanded beyond expected rewrite length.",
    };
  }

  return { ok: true, result: { intent: "send", output: cleaned } };
}

/**
 * Clean an in-progress streaming polish response for in-place preview while
 * keeping the original draft visible until enough valid text has arrived.
 */
export function resolveStreamingPolishPreview(
  accumulatedRaw: string,
  fallbackText: string,
): string | null {
  const withoutFenceHeader = accumulatedRaw
    .trimStart()
    .replace(/^```(?:[a-zA-Z0-9_-]*)?\s*\n?/, "");
  const firstLine = withoutFenceHeader.split(/\r?\n/)[0] ?? "";
  let cleaned = firstLine
    .trimStart()
    .replace(/^(?:output|fixed|corrected|rewritten|result|text)\s*:\s*/i, "")
    .trim();
  if (cleaned.startsWith('"') || cleaned.startsWith("'")) {
    const quote = cleaned[0];
    cleaned = cleaned.slice(1);
    if (cleaned.endsWith(quote)) {
      cleaned = cleaned.slice(0, -1);
    }
    cleaned = cleaned.trim();
  }
  if (cleaned.length < 2) {
    return null;
  }
  if (
    /^(?:NO|NOO|NOOP|NO_OP|NO-OP)[.!?]*$/.test(cleaned) ||
    /^no[\s_-]*o(?:p)?[.!?]*$/i.test(cleaned)
  ) {
    return null;
  }
  const origLen = fallbackText.trim().length;
  const maxAllowed = Math.max(Math.ceil(origLen * 2.2), origLen + 80);
  if (origLen > 0 && cleaned.length > maxAllowed) {
    return null;
  }
  return cleaned;
}

/** Bound live-voice LLM generation length for responsive ~1s mobile restructuring. */
export function computeLiveVoiceMaxTokens(text: string): number {
  return Math.min(112, Math.max(24, Math.ceil(text.trim().length / 3) + 12));
}

/** Return remaining polish timeout budget in ms, accounting for elapsed speculative work. */
export function computeRemainingPolishTimeoutMs(
  startedAtMs: number | null,
  nowMs: number = Date.now(),
  budgetMs: number = LIVE_POLISH_HARD_TIMEOUT_MS,
): number {
  if (budgetMs <= 0) {
    return 0;
  }
  if (startedAtMs === null || !Number.isFinite(startedAtMs)) {
    return budgetMs;
  }
  const elapsed = Math.max(0, nowMs - startedAtMs);
  return Math.max(0, budgetMs - elapsed);
}

/** Return true when a cleaned draft likely benefits from local llama.rn restructuring. */
export function needsLiveLlmPolish(params: LivePolishCheckInput): boolean {
  const trimmed = params.text.trim();
  if (!trimmed || trimmed.length > MAX_LIVE_POLISH_INPUT_CHARS) {
    return false;
  }
  if (params.minConfidence >= 0 && params.minConfidence < LIVE_HIGH_CONFIDENCE_THRESHOLD) {
    return true;
  }

  const words = trimmed.split(/\s+/);
  if (words.length === 1) {
    const token = words[0];
    if (token.startsWith("/")) {
      return false;
    }
    const bare = token.toLowerCase().replace(/[.!?]+$/, "");
    return !ALLOWED_SINGLE_WORDS.has(bare);
  }

  if (CONTEXT_FILLER_OR_CORRECTION_RE.test(trimmed)) {
    return true;
  }
  if (UNRESOLVED_SPOKEN_SYNTAX_RE.test(trimmed)) {
    return true;
  }
  if (REPEATED_BIGRAM_RE.test(trimmed)) {
    return true;
  }
  return false;
}

function tokenizeForEcho(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function stemEchoToken(token: string): string {
  return token.length >= 5 ? token.slice(0, 4) : token;
}

function computeTtsOverlapRatio(
  transcript: string,
  spokenText: string,
): { overlap: number; substringMatch: boolean; tokenCount: number } {
  const cleaned = cleanSpokenTranscript(transcript);
  const tTokens = tokenizeForEcho(cleaned);
  const sTokens = tokenizeForEcho(spokenText);
  if (tTokens.length === 0 || sTokens.length === 0) {
    return { overlap: 0, substringMatch: false, tokenCount: tTokens.length };
  }
  const substringMatch = sTokens.join(" ").includes(tTokens.join(" "));
  const spokenSet = new Set(sTokens);
  const spokenStems = new Set(sTokens.map(stemEchoToken));
  let matches = 0;
  for (const token of tTokens) {
    if (spokenSet.has(token) || (token.length >= 5 && spokenStems.has(stemEchoToken(token)))) {
      matches += 1;
    }
  }
  return {
    overlap: matches / tTokens.length,
    substringMatch,
    tokenCount: tTokens.length,
  };
}

/** Return true when a transcript strongly matches active/recent TTS playback. */
export function isLikelyTtsEcho(transcript: string, spokenText: string): boolean {
  const { overlap, substringMatch } = computeTtsOverlapRatio(transcript, spokenText);
  return substringMatch || overlap >= 0.45;
}

/** Return true when speech during TTS playback is a valid human interrupt, not echo. */
export function shouldInterruptTtsOnVoice(params: VoiceBargeInCheckInput): boolean {
  const cleaned = cleanSpokenTranscript(params.text);
  if (!cleaned) {
    return false;
  }
  if (BARGE_IN_CUE_RE.test(cleaned)) {
    return true;
  }
  const conf = params.confidence ?? -1;
  if (conf >= 0 && conf < LIVE_BARGE_IN_MIN_CONFIDENCE) {
    return false;
  }
  if (tokenizeForEcho(cleaned).length < 2) {
    return false;
  }
  if (params.spokenText.trim()) {
    const { overlap, substringMatch } = computeTtsOverlapRatio(
      cleaned,
      params.spokenText,
    );
    if (substringMatch || overlap >= 0.35) {
      return false;
    }
  }
  return true;
}

/** Return true when live interim speech is a real human interruption, not TTS echo. */
export function shouldBargeInOnInterim(
  interimText: string,
  spokenText: string,
): boolean {
  return shouldInterruptTtsOnVoice({ text: interimText, spokenText });
}
