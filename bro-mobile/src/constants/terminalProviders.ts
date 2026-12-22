import { COLORS } from "../theme";
import type { TerminalProvider } from "../types/protocol";

export type TerminalProviderIconFamily = "Ionicons" | "MaterialCommunityIcons";

export interface TerminalProviderIconSpec {
  family: TerminalProviderIconFamily;
  name: string;
  color: string;
  accessibilityLabel: string;
}

/**
 * Vector icon specs for PTY terminal provider tabs.
 * Real PNG/SVG brand logo assets can replace these entries in this single constant
 * once the asset files exist in `bro-mobile/assets/`.
 */
export const TERMINAL_PROVIDER_ICONS: Record<TerminalProvider, TerminalProviderIconSpec> = {
  shell: {
    family: "Ionicons",
    name: "terminal-outline",
    color: COLORS.infoStrong,
    accessibilityLabel: "Shell terminal",
  },
  agy: {
    family: "Ionicons",
    name: "sparkles",
    color: COLORS.indigo,
    accessibilityLabel: "Antigravity CLI",
  },
  claude: {
    family: "MaterialCommunityIcons",
    name: "asterisk",
    color: COLORS.warningBright,
    accessibilityLabel: "Claude CLI",
  },
  codex: {
    family: "MaterialCommunityIcons",
    name: "code-braces",
    color: COLORS.success,
    accessibilityLabel: "Codex CLI",
  },
};
