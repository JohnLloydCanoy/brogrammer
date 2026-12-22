import type { CommandMode } from "../../types/protocol";

export interface ScrollBottomMetrics {
  contentOffsetY: number;
  layoutHeight: number;
  contentHeight: number;
}

export function formatEmptyFeedGreeting(displayName?: string): string {
  const clean = displayName?.trim() ?? "";
  return clean ? `Ask away, ${clean}!` : "Ask away!";
}

export function shouldShowExitCode(entry: {
  mode: CommandMode;
  exitCode?: number;
  localSystem?: boolean;
}): boolean {
  if (entry.localSystem || entry.exitCode === undefined || entry.exitCode === 0) {
    return false;
  }
  return true;
}

export function isNearBottom(metrics: ScrollBottomMetrics, thresholdPx = 64): boolean {
  if (metrics.contentHeight <= metrics.layoutHeight) {
    return true;
  }
  return metrics.contentHeight - (metrics.contentOffsetY + metrics.layoutHeight) <= thresholdPx;
}

export function canRetryEntry(
  entry: { running: boolean; error?: string; exitCode?: number; localSystem?: boolean },
  taskRunning: boolean,
): boolean {
  if (entry.localSystem || entry.running || taskRunning) {
    return false;
  }
  return Boolean(entry.error) || (entry.exitCode !== undefined && entry.exitCode !== 0);
}

export function formatThinkingElapsed(
  startedAtMs: number,
  nowMs: number,
  activeTool?: string | null,
): string {
  const sec = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));
  const base = sec >= 1 ? `Thinking... ${sec}s` : "Thinking...";
  const tool = activeTool?.trim();
  return tool ? `${base} · ${tool}` : base;
}
