import { TERMINAL_URL_MATCH_RE, normalizeTerminalUrl } from "./terminalUrls";
import type { TerminalProvider } from "../../types/protocol";

export type TabViewMode = "chat" | "terminal";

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
