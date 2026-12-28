import type { FeedEntry } from "../../hooks/useBrogrammerSession";
import type { ChatTurnEntry, TerminalProvider } from "../../types/protocol";
import type { LocalLlmEngine } from "../speech/localLlm";
import { extractAgentToolActivity } from "../session/planMarkdown";
import type { EchoGuardedSpeaker } from "./speechCue";

export const REPLY_SUMMARY_SYSTEM_PROMPT =
  "Summarize what the CLI just did in 1–2 short spoken sentences. State the outcome, key changes, or any error/question—no code blocks or raw paths.";

export const DEFAULT_FALLBACK_SUMMARY = "Task finished. Check screen for details.";
export const AUTO_READBACK_FALLBACK_MAX_CHARS = 320;
export const LOCAL_SUMMARY_MAX_TOKENS = 96;
const MAX_REPLY_INPUT_CHARS = 3500;

export type ReplySummaryInput = Pick<
  FeedEntry,
  "mode" | "commandText" | "segments" | "editSummary" | "planDocument" | "exitCode" | "error"
>;

export interface ReplySummaryResult {
  text: string;
  source: "local_llm" | "fallback";
}

export type LocalSummaryLlm = Pick<LocalLlmEngine, "getStatus" | "complete">;

function stripOuterCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```[a-zA-Z0-9_-]*\s*\n([\s\S]*?)\n```$/.exec(trimmed);
  if (fenced) {
    return fenced[1].trim();
  }
  return trimmed;
}

/** Strip fenced code, markdown tokens, and file paths so TTS sounds natural. */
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
  const withoutTools = extractAgentToolActivity(combined).cleanMarkdown;
  const withoutFences = withoutTools.replace(/```[\s\S]*?```/g, "\n");
  const candidateLines = withoutFences
    .split(/\r?\n/)
    .map((line) => stripForSpeech(line))
    .filter((line) => line.length >= 3);

  if (candidateLines.length > 0) {
    const prose = candidateLines.join(" ").replace(/\s+/g, " ").trim();
    const sentences = prose.split(/(?<=[.!?])\s+/).filter((s) => s.length >= 3);
    const chosen = (sentences.slice(0, 2).join(" ") || prose).slice(0, 220).trim();
    if (chosen.length >= 3) {
      return /[.!?]$/.test(chosen) ? chosen : `${chosen}.`;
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

export function buildDirectReadAloudText(
  entry: ReplySummaryInput,
  maxChars = 1200,
): string {
  const combined = entry.segments.map((seg) => seg.data).join("\n");
  const withoutTools = extractAgentToolActivity(combined).cleanMarkdown;
  const cleaned = stripForSpeech(withoutTools);
  if (cleaned.length < 3) {
    return buildFallbackSpokenSummary(entry);
  }
  if (cleaned.length <= maxChars) {
    return /[.!?]$/.test(cleaned) ? cleaned : `${cleaned}.`;
  }
  const sliced = cleaned.slice(0, maxChars).trimEnd();
  const lastSpace = sliced.lastIndexOf(" ");
  const bounded =
    lastSpace > Math.floor(maxChars * 0.6) ? sliced.slice(0, lastSpace) : sliced;
  return `${bounded.replace(/[.,!?;:]+$/, "")}...`;
}

export function buildReplyInputForSummary(entry: ReplySummaryInput): string {
  const combinedOutput = entry.segments.map((seg) => seg.data).join("");
  const cleanOutput = extractAgentToolActivity(combinedOutput).cleanMarkdown;
  let outputExcerpt = cleanOutput;
  if (cleanOutput.length > MAX_REPLY_INPUT_CHARS) {
    const half = Math.floor((MAX_REPLY_INPUT_CHARS - 5) / 2);
    outputExcerpt = `${cleanOutput.slice(0, half)}\n...\n${cleanOutput.slice(-half)}`;
  }

  const lines = [
    `Mode: ${entry.mode}`,
    `Command: ${entry.commandText}`,
    typeof entry.exitCode === "number" ? `Exit code: ${entry.exitCode}` : null,
    entry.error ? `Error: ${entry.error}` : null,
    entry.editSummary ? `Files changed: ${entry.editSummary.files.length}` : null,
    entry.editSummary?.summary ? `Edit summary: ${entry.editSummary.summary}` : null,
    entry.planDocument ? "Plan document attached: yes" : null,
    outputExcerpt.trim() ? `Output:\n${outputExcerpt.trim()}` : null,
  ];
  return lines.filter((line): line is string => line !== null).join("\n");
}

/**
 * Summarize a completed CLI reply using the local `llama.rn` model when loaded,
 * falling back deterministically to `buildDirectReadAloudText` if unloaded or failing.
 */
export async function summarizeCliReplyLocally(
  entry: ReplySummaryInput,
  llmEngine?: LocalSummaryLlm | null,
): Promise<ReplySummaryResult> {
  if (llmEngine && llmEngine.getStatus() === "ready") {
    try {
      const raw = await llmEngine.complete({
        systemPrompt: REPLY_SUMMARY_SYSTEM_PROMPT,
        userMessage: buildReplyInputForSummary(entry),
        nPredict: LOCAL_SUMMARY_MAX_TOKENS,
        temperature: 0.2,
      });
      const cleaned = stripForSpeech(stripOuterCodeFences(raw));
      if (cleaned.length >= 3) {
        return { text: cleaned, source: "local_llm" };
      }
    } catch {
      // Deterministic read-aloud fallback handles busy/failed local inference.
    }
  }

  return {
    text: buildDirectReadAloudText(entry, AUTO_READBACK_FALLBACK_MAX_CHARS),
    source: "fallback",
  };
}

export async function speakCompletedEntry(params: {
  entry: ReplySummaryInput;
  spokenReadback: boolean;
  speaker: Pick<EchoGuardedSpeaker, "isMuted" | "speak">;
  llmEngine?: LocalSummaryLlm | null;
  allowBargeIn?: boolean;
  isStillActive?: () => boolean;
}): Promise<ReplySummaryResult | null> {
  if (!params.spokenReadback || params.speaker.isMuted) {
    return null;
  }

  const summary = await summarizeCliReplyLocally(params.entry, params.llmEngine);
  if (params.isStillActive && !params.isStillActive()) {
    return null;
  }

  if (!params.speaker.isMuted) {
    await (params.allowBargeIn
      ? params.speaker.speak(summary.text, { allowBargeIn: true })
      : params.speaker.speak(summary.text));
  }
  return summary;
}

/**
 * Convert a completed PTY chat turn into a `ReplySummaryInput`, returning null
 * for loading, startup, or empty blocks.
 */
export function buildTerminalTurnSummaryInput(
  turn: ChatTurnEntry,
  provider: TerminalProvider,
): ReplySummaryInput | null {
  const block = turn.output;
  if (!block || block.kind === "loading" || block.kind === "startup") {
    return null;
  }
  const text = block.text.trim();
  if (!text) {
    return null;
  }
  return {
    mode: provider === "shell" ? "shell" : "agent",
    commandText: turn.input,
    segments: [{ stream: provider === "shell" ? "stdout" : "agent", data: text }],
    editSummary: undefined,
    planDocument: undefined,
    exitCode: 0,
    error: undefined,
  };
}

export async function speakCompletedTerminalTurn(params: {
  turn: ChatTurnEntry;
  provider: TerminalProvider;
  spokenReadback: boolean;
  speaker: Pick<EchoGuardedSpeaker, "isMuted" | "speak">;
  llmEngine?: LocalSummaryLlm | null;
  allowBargeIn?: boolean;
  isStillActive?: () => boolean;
}): Promise<ReplySummaryResult | null> {
  const entry = buildTerminalTurnSummaryInput(params.turn, params.provider);
  if (!entry) {
    return null;
  }
  return speakCompletedEntry({
    entry,
    spokenReadback: params.spokenReadback,
    speaker: params.speaker,
    llmEngine: params.llmEngine,
    allowBargeIn: params.allowBargeIn,
    isStillActive: params.isStillActive,
  });
}
