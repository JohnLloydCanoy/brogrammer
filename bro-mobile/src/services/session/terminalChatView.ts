import { TERMINAL_URL_MATCH_RE, normalizeTerminalUrl } from "./terminalUrls";
import type { TerminalProvider } from "../../types/protocol";

export type TabViewMode = "chat" | "terminal";

export const TERMINAL_RESIZE_DEBOUNCE_MS = 220;
export const TERMINAL_MIN_CONTAINER_DELTA_PX = 2;

export function hasSignificantContainerResize(
  prevWidth: number,
  prevHeight: number,
  nextWidth: number,
  nextHeight: number,
  minDeltaPx = TERMINAL_MIN_CONTAINER_DELTA_PX,
): boolean {
  if (nextWidth <= 0 || nextHeight <= 0) {
    return false;
  }
  if (prevWidth <= 0 || prevHeight <= 0) {
    return true;
  }
  return (
    Math.abs(nextWidth - prevWidth) >= minDeltaPx ||
    Math.abs(nextHeight - prevHeight) >= minDeltaPx
  );
}

export function shouldAutoSwitchToTerminalOnAlternate(provider: TerminalProvider): boolean {
  return provider === "shell";
}

export function shouldForwardTerminalResize(
  hidden: boolean,
  measured: { cols: number; rows: number },
  activeCols: number | null,
  activeRows: number | null,
): boolean {
  if (hidden) {
    return activeCols !== measured.cols;
  }
  return activeCols !== measured.cols || activeRows !== measured.rows;
}

export function extractUrlsFromText(text: string): string[] {
  if (!text) {
    return [];
  }
  const matcher = new RegExp(TERMINAL_URL_MATCH_RE.source, "gi");
  const seen = new Set<string>();
  const results: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = matcher.exec(text)) !== null) {
    const normalized = normalizeTerminalUrl(match[0]);
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    results.push(normalized);
    if (results.length >= 6) {
      break;
    }
  }
  return results;
}
