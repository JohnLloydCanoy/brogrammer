import type { FeedEntry } from "../hooks/useBrogrammerSession";
import type { CommandMode } from "../types/protocol";
import { DEFAULT_GEMINI_MODEL_ID, type AppSettings } from "./settings";
import type { EchoGuardedSpeaker } from "./speechCue";
import { getMaxCommandChars } from "./validation";

export const GEMINI_REQUEST_TIMEOUT_MS = 12_000;
export const GEMINI_POLISH_TIMEOUT_MS = 6_000;
export const IDLE_POLISH_DEBOUNCE_MS = 2_000;
export const SHELL_NO_COMMAND_SENTINEL = "NO_COMMAND";
export const MAX_POLISH_CONTEXT_FILES = 100;
const MAX_REPLY_INPUT_CHARS = 3500;

export const EDIT_REVISION_SYSTEM_PROMPT =
  "You are Brogrammer's voice draft editor. Given JSON with mode, current_draft, and edit_instruction, apply the requested edit to current_draft cleanly. Return ONLY the revised command or prompt text with no quotes, no markdown fences, and no commentary.";

export const AGENT_POLISH_SYSTEM_PROMPT = `You are Brogrammer's voice prompt cleaner for a coding agent.
Input is JSON with project_name, raw_draft, and project_files.

Rules:
- Remove filler words, stutters, and speech-to-text typos.
- Use project_files to match exact file and folder paths when mentioned.
- Keep the user's exact meaning and preserve /plan if present. Never invent extra tasks.
- Return only the cleaned prompt with no preamble, quotes, or code fences.`;

export const SHELL_POLISH_SYSTEM_PROMPT = `You are Brogrammer's voice-to-terminal filter for a local shell.
Input is JSON with project_name, raw_draft, and project_files.

Rules:
- Strip background chatter and filler, and convert spoken CLI terms into a single-line shell command.
- Use project_files to match exact file and folder paths when mentioned.
- Never turn the input into an English sentence, and never invent destructive flags (-rf, --force, --hard) that were not spoken.
- If the input contains no shell command at all (pure background chatter or noise), return exactly: NO_COMMAND
- Return only the command (or NO_COMMAND) with no quotes, code fences, or commentary.`;

export const REPLY_SUMMARY_SYSTEM_PROMPT =
  "Summarize what the CLI just did in 1–2 short spoken sentences. State the outcome, key changes, or any error/question—no code blocks or raw paths.";

export const DEFAULT_FALLBACK_SUMMARY = "Task finished. Check screen for details.";

export type GeminiSettingsSlice = Pick<AppSettings, "geminiApiKey" | "geminiModelId">;

export interface GeminiCallOptions {
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export type GeminiFailureReason =
  | "unconfigured"
  | "rate_limited"
  | "unauthorized"
  | "offline"
  | "error";

export type DraftRevisionResult =
  | { ok: true; draft: string }
  | { ok: false; draft: string; reason: GeminiFailureReason; notice: string };

export type PolishDraftResult =
  | { ok: true; status: "polished"; draft: string }
  | { ok: true; status: "no_command"; draft: ""; notice: string }
  | { ok: false; draft: string; reason: GeminiFailureReason | "aborted"; notice: string };

export interface ReplySummaryResult {
  text: string;
  source: "gemini" | "fallback";
  reason?: GeminiFailureReason;
  notice?: string;
}

export type ReplySummaryInput = Pick<
  FeedEntry,
  "mode" | "commandText" | "segments" | "editSummary" | "planDocument" | "exitCode" | "error"
>;

type GenerateContentResult =
  | { ok: true; text: string }
  | { ok: false; reason: GeminiFailureReason | "aborted"; notice: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractGeminiCandidateText(payload: unknown): string {
  if (!isRecord(payload) || !Array.isArray(payload.candidates) || payload.candidates.length === 0) {
    return "";
  }
  const firstCandidate = payload.candidates[0];
  if (!isRecord(firstCandidate) || !isRecord(firstCandidate.content)) {
    return "";
  }
  const parts = firstCandidate.content.parts;
  if (!Array.isArray(parts)) {
    return "";
  }
  const chunks: string[] = [];
  for (const part of parts) {
    if (isRecord(part) && typeof part.text === "string" && part.text.trim()) {
      chunks.push(part.text);
    }
  }
  return chunks.join("\n").trim();
}

function mapHttpFailure(status: number, modelId: string): GenerateContentResult {
  if (status === 429) {
    return {
      ok: false,
      reason: "rate_limited",
      notice: "Gemini rate limit reached (HTTP 429).",
    };
  }
  if (status === 401 || status === 403) {
    return {
      ok: false,
      reason: "unauthorized",
      notice: "Gemini API key was rejected. Check Settings.",
    };
  }
  if (status === 404) {
    return {
      ok: false,
      reason: "error",
      notice: `Gemini model "${modelId}" was not found. Check Settings.`,
    };
  }
  return {
    ok: false,
    reason: "error",
    notice: `Gemini request failed (HTTP ${status}).`,
  };
}

function stripOuterCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const match = /^```[^\n]*\r?\n([\s\S]*?)\r?\n?```$/.exec(trimmed);
  return (match ? match[1] : trimmed).trim();
}

function stripOuterFencesAndQuotes(raw: string): string {
  const unfenced = stripOuterCodeFences(raw);
  if (
    unfenced.length >= 2 &&
    ((unfenced.startsWith('"') && unfenced.endsWith('"')) ||
      (unfenced.startsWith("'") && unfenced.endsWith("'")))
  ) {
    return unfenced.slice(1, -1).trim();
  }
  return unfenced;
}

export function selectRelevantContextFiles(
  draft: string,
  contextFiles: readonly string[],
  limit = MAX_POLISH_CONTEXT_FILES,
): string[] {
  if (contextFiles.length === 0 || limit <= 0) {
    return [];
  }
  const tokens = Array.from(
    new Set(
      draft
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((token) => token.length >= 2),
    ),
  );
  if (tokens.length === 0) {
    return contextFiles.slice(0, limit);
  }
  const matched: Array<{ path: string; score: number; index: number }> = [];
  const unmatched: string[] = [];
  for (let i = 0; i < contextFiles.length; i += 1) {
    const filePath = contextFiles[i];
    const lower = filePath.toLowerCase();
    let score = 0;
    for (const token of tokens) {
      if (lower.includes(token)) {
        score += 1;
      }
    }
    if (score > 0) {
      matched.push({ path: filePath, score, index: i });
    } else {
      unmatched.push(filePath);
    }
  }
  matched.sort((a, b) => b.score - a.score || a.index - b.index);
  return [...matched.map((item) => item.path), ...unmatched].slice(0, limit);
}

async function callGeminiGenerateContent(
  systemPrompt: string,
  userPayload: string,
  settings: GeminiSettingsSlice,
  options?: GeminiCallOptions,
): Promise<GenerateContentResult> {
  const apiKey = settings.geminiApiKey.trim();
  if (!apiKey) {
    return {
      ok: false,
      reason: "unconfigured",
      notice: "Add a Gemini API key in Settings to enable Gemini.",
    };
  }
  if (options?.signal?.aborted) {
    return { ok: false, reason: "aborted", notice: "" };
  }

  const modelId = settings.geminiModelId.trim() || DEFAULT_GEMINI_MODEL_ID;
  const fetchFn = options?.fetchFn ?? fetch;
  const timeoutMs = options?.timeoutMs ?? GEMINI_REQUEST_TIMEOUT_MS;
  const controller = new AbortController();
  let abortedExternally = false;
  const onExternalAbort = () => {
    abortedExternally = true;
    controller.abort();
  };
  options?.signal?.addEventListener("abort", onExternalAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchFn(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userPayload }] }],
        }),
        signal: controller.signal,
      },
    );

    if (!res.ok) {
      return mapHttpFailure(res.status, modelId);
    }

    const json: unknown = await res.json();
    const text = extractGeminiCandidateText(json);
    if (!text) {
      return {
        ok: false,
        reason: "error",
        notice: "Gemini returned an empty response.",
      };
    }
    return { ok: true, text };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      if (abortedExternally || options?.signal?.aborted) {
        return { ok: false, reason: "aborted", notice: "" };
      }
      return {
        ok: false,
        reason: "offline",
        notice: "Gemini request timed out. Check connection.",
      };
    }
    return {
      ok: false,
      reason: "offline",
      notice: "Could not reach Gemini API. Check connection.",
    };
  } finally {
    clearTimeout(timer);
    options?.signal?.removeEventListener("abort", onExternalAbort);
  }
}

/** Revise the composer draft with Gemini Flash-Lite without ever auto-sending or losing the original draft. */
export async function reviseDraftWithGemini(
  params: {
    currentDraft: string;
    editInstruction: string;
    mode: CommandMode;
    settings: GeminiSettingsSlice;
  },
  options?: GeminiCallOptions,
): Promise<DraftRevisionResult> {
  if (!params.settings.geminiApiKey.trim()) {
    return {
      ok: false,
      draft: params.currentDraft,
      reason: "unconfigured",
      notice: "Add a Gemini API key in Settings to use voice Edit. Original draft preserved.",
    };
  }

  const userPayload = JSON.stringify({
    mode: params.mode,
    current_draft: params.currentDraft,
    edit_instruction: params.editInstruction,
  });

  const result = await callGeminiGenerateContent(
    EDIT_REVISION_SYSTEM_PROMPT,
    userPayload,
    params.settings,
    options,
  );
  if (!result.ok) {
    const reason: GeminiFailureReason = result.reason === "aborted" ? "offline" : result.reason;
    const noticePrefix = result.notice || "Gemini request was cancelled.";
    return {
      ok: false,
      draft: params.currentDraft,
      reason,
      notice: `${noticePrefix} Original draft preserved.`,
    };
  }

  const cleaned = stripOuterCodeFences(result.text);
  if (!cleaned) {
    return {
      ok: false,
      draft: params.currentDraft,
      reason: "error",
      notice: "Gemini returned an empty rewrite. Original draft preserved.",
    };
  }

  return {
    ok: true,
    draft: cleaned.slice(0, getMaxCommandChars(params.mode)),
  };
}

/** Auto-polish voice dictation for Agent Mode or filter Shell Mode chatter before confirmation. */
export async function polishDraftForSend(
  params: {
    rawDraft: string;
    mode: CommandMode;
    projectName: string;
    contextFiles?: readonly string[];
    settings: GeminiSettingsSlice;
  },
  options?: GeminiCallOptions,
): Promise<PolishDraftResult> {
  if (!params.settings.geminiApiKey.trim()) {
    return {
      ok: false,
      draft: params.rawDraft,
      reason: "unconfigured",
      notice: "Add a Gemini API key in Settings to enable Auto-Revise. Using original draft.",
    };
  }

  const systemPrompt =
    params.mode === "shell" ? SHELL_POLISH_SYSTEM_PROMPT : AGENT_POLISH_SYSTEM_PROMPT;
  const userPayload = JSON.stringify({
    project_name: params.projectName,
    raw_draft: params.rawDraft,
    project_files: selectRelevantContextFiles(params.rawDraft, params.contextFiles ?? []),
  });

  const result = await callGeminiGenerateContent(systemPrompt, userPayload, params.settings, {
    ...options,
    timeoutMs: options?.timeoutMs ?? GEMINI_POLISH_TIMEOUT_MS,
  });
  if (!result.ok) {
    if (result.reason === "aborted") {
      return { ok: false, draft: params.rawDraft, reason: "aborted", notice: "" };
    }
    return {
      ok: false,
      draft: params.rawDraft,
      reason: result.reason,
      notice: `${result.notice} Using original draft.`,
    };
  }

  const rawTrimmed = result.text.trim();
  const cleaned = stripOuterFencesAndQuotes(rawTrimmed);
  if (
    params.mode === "shell" &&
    (cleaned.toUpperCase() === SHELL_NO_COMMAND_SENTINEL ||
      rawTrimmed === '""' ||
      rawTrimmed === "''")
  ) {
    return { ok: true, status: "no_command", draft: "", notice: "Ignored non-command speech." };
  }
  if (!cleaned) {
    return {
      ok: false,
      draft: params.rawDraft,
      reason: "error",
      notice: "Gemini returned an empty polish. Using original draft.",
    };
  }

  let normalized =
    params.mode === "shell" ? cleaned.replace(/\r?\n+/g, " ").replace(/\s+/g, " ").trim() : cleaned;
  if (
    params.mode === "agent" &&
    /^\/plan(?:\s|$)/i.test(params.rawDraft.trim()) &&
    !/^\/plan(?:\s|$)/i.test(normalized)
  ) {
    normalized = `/plan ${normalized}`;
  }
  return {
    ok: true,
    status: "polished",
    draft: normalized.slice(0, getMaxCommandChars(params.mode)),
  };
}

/** Strip fenced code, markdown tokens, and file paths so fallback TTS sounds natural. */
export function stripForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/(?:[A-Za-z]:\\|\/)[^\s"'`<>|]+/g, " ")
    .replace(/\b[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)+\b/g, " ")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/[*_~>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildFallbackSpokenSummary(entry: ReplySummaryInput): string {
  if (entry.error) {
    const cleanErr = stripForSpeech(entry.error);
    if (cleanErr.length >= 3) {
      const capped = cleanErr.slice(0, 160).trim();
      return /[.!?]$/.test(capped) ? `Task error: ${capped}` : `Task error: ${capped}.`;
    }
    return "Task failed. Check screen for details.";
  }

  const combined = entry.segments.map((seg) => seg.data).join("\n");
  const withoutFences = combined.replace(/```[\s\S]*?```/g, "\n");
  const candidateLines = withoutFences
    .split(/\r?\n/)
    .map((line) => stripForSpeech(line))
    .filter((line) => line.length >= 3);

  if (candidateLines.length > 0) {
    const lastLine = candidateLines[candidateLines.length - 1].slice(0, 180).trim();
    if (lastLine.length >= 3) {
      return /[.!?]$/.test(lastLine) ? lastLine : `${lastLine}.`;
    }
  }

  if (entry.planDocument?.trim()) {
    return "Plan ready. Check screen for details.";
  }
  if (entry.editSummary && entry.editSummary.files.length > 0) {
    const count = entry.editSummary.files.length;
    return `Updated ${count} file${count === 1 ? "" : "s"}. Check screen for details.`;
  }
  if (typeof entry.exitCode === "number" && entry.exitCode !== 0) {
    return `Task finished with exit code ${entry.exitCode}. Check screen for details.`;
  }
  return DEFAULT_FALLBACK_SUMMARY;
}

export function buildReplyInputForGemini(entry: ReplySummaryInput): string {
  const combinedOutput = entry.segments.map((seg) => seg.data).join("");
  const tail =
    combinedOutput.length > MAX_REPLY_INPUT_CHARS
      ? combinedOutput.slice(-MAX_REPLY_INPUT_CHARS)
      : combinedOutput;

  const lines = [
    `Mode: ${entry.mode}`,
    `Command: ${entry.commandText}`,
    typeof entry.exitCode === "number" ? `Exit code: ${entry.exitCode}` : null,
    entry.error ? `Error: ${entry.error}` : null,
    entry.editSummary ? `Files changed: ${entry.editSummary.files.length}` : null,
    entry.editSummary?.summary ? `Edit summary: ${entry.editSummary.summary}` : null,
    entry.planDocument ? "Plan document attached: yes" : null,
    tail.trim() ? `Output:\n${tail.trim()}` : null,
  ];
  return lines.filter((line): line is string => line !== null).join("\n");
}

export async function summarizeCliReplyForSpeech(
  entry: ReplySummaryInput,
  settings: GeminiSettingsSlice,
  options?: GeminiCallOptions,
): Promise<ReplySummaryResult> {
  if (!settings.geminiApiKey.trim()) {
    return {
      text: buildFallbackSpokenSummary(entry),
      source: "fallback",
      reason: "unconfigured",
    };
  }

  const result = await callGeminiGenerateContent(
    REPLY_SUMMARY_SYSTEM_PROMPT,
    buildReplyInputForGemini(entry),
    settings,
    options,
  );
  if (!result.ok) {
    const reason: GeminiFailureReason = result.reason === "aborted" ? "offline" : result.reason;
    return {
      text: buildFallbackSpokenSummary(entry),
      source: "fallback",
      reason,
      notice: result.notice || undefined,
    };
  }

  const cleaned = stripForSpeech(stripOuterCodeFences(result.text));
  if (!cleaned) {
    return {
      text: buildFallbackSpokenSummary(entry),
      source: "fallback",
      reason: "error",
    };
  }
  return { text: cleaned, source: "gemini" };
}

export async function speakCompletedEntry(
  params: {
    entry: ReplySummaryInput;
    settings: Pick<AppSettings, "geminiApiKey" | "geminiModelId" | "spokenReadback">;
    speaker: Pick<EchoGuardedSpeaker, "isMuted" | "speak">;
    isStillActive?: () => boolean;
    onNotice?: (notice: string) => void;
  },
  options?: GeminiCallOptions,
): Promise<ReplySummaryResult | null> {
  if (!params.settings.spokenReadback || params.speaker.isMuted) {
    return null;
  }

  const summary = await summarizeCliReplyForSpeech(params.entry, params.settings, options);
  if (params.isStillActive && !params.isStillActive()) {
    return null;
  }

  if (summary.notice && params.onNotice) {
    params.onNotice(summary.notice);
  }
  if (!params.speaker.isMuted) {
    await params.speaker.speak(summary.text);
  }
  return summary;
}
