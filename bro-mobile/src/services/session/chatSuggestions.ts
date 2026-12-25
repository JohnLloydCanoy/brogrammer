import type { SlashCommandItem, TerminalProvider } from "../../types/protocol";
import {
  applySlashCommandToDraft,
  extractLeadingSlashQuery,
  filterSlashCommands,
  formatSlashSourceLabel,
  mergeSlashCommands,
} from "./slashCommands";

export type AiCliProvider = "agy" | "claude" | "codex";
export type ChatSuggestionTrigger = "/" | "@" | "!" | "?";

export interface ChatSuggestionEntry {
  key: string;
  label: string;
  description: string;
  meta?: string;
  action: "draft" | "submit";
  value: string;
}

export interface ChatSuggestionResolution {
  trigger: ChatSuggestionTrigger;
  query: string;
  highlightPrefix: string;
  items: ChatSuggestionEntry[];
  emptyText: string | null;
  errorText: string | null;
  footerKind: "commands" | "files" | null;
}

export interface ResolveChatSuggestionsInput {
  draft: string;
  provider: TerminalProvider;
  providerCommands?: Partial<Record<AiCliProvider, readonly SlashCommandItem[]>>;
  commandsError?: string | null;
  contextFiles: readonly string[];
  recentBangCommands?: readonly string[];
  limit?: number;
}

export const CLAUDE_BUILTIN_COMMANDS: readonly SlashCommandItem[] = [
  {
    name: "init",
    trigger: "/init",
    description: "Scan the project and generate a starter CLAUDE.md.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "plan",
    trigger: "/plan",
    description: "Enter Plan Mode to map out changes before editing.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "compact",
    trigger: "/compact",
    description: "Summarize conversation history to free up context.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "clear",
    trigger: "/clear",
    description: "Clear the conversation and start fresh.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "context",
    trigger: "/context",
    description: "Inspect token usage and what fills the context window.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "memory",
    trigger: "/memory",
    description: "View or edit project memory files (CLAUDE.md).",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "model",
    trigger: "/model",
    description: "Switch the active Claude model.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "mcp",
    trigger: "/mcp",
    description: "Manage MCP server connections.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "resume",
    trigger: "/resume",
    description: "Pick or resume an earlier conversation.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "rewind",
    trigger: "/rewind",
    description: "Roll back code changes, conversation history, or both.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "exit",
    trigger: "/exit",
    description: "Exit Claude Code.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
];

export const CODEX_BUILTIN_COMMANDS: readonly SlashCommandItem[] = [
  {
    name: "clear",
    trigger: "/clear",
    description: "Clear conversation history and start fresh.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "new",
    trigger: "/new",
    description: "Start a new session.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "compact",
    trigger: "/compact",
    description: "Summarize context to save tokens.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "status",
    trigger: "/status",
    description: "Show session stats, tokens used, and settings.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "model",
    trigger: "/model",
    description: "Inspect or switch the active model.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "permissions",
    trigger: "/permissions",
    description: "Control what Codex can run automatically.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "personality",
    trigger: "/personality",
    description: "Adjust response tone (friendly, pragmatic, none).",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "fast",
    trigger: "/fast",
    description: "Toggle fast mode (on, off, status).",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "init",
    trigger: "/init",
    description: "Initialize project configuration.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "review",
    trigger: "/review",
    description: "Code review recent changes.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "diff",
    trigger: "/diff",
    description: "View current git or proposed diffs.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "side",
    trigger: "/side",
    description: "Ask a temporary side question without altering the thread.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "goal",
    trigger: "/goal",
    description: "Attach a tracked objective with verification.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "mcp",
    trigger: "/mcp",
    description: "Inspect MCP servers, tools, and resources.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "ide",
    trigger: "/ide",
    description: "Pull open files and cursor selection from your IDE.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
];

export interface MentionTarget {
  value: string;
  label: string;
  description: string;
  meta: string;
  appendSpace: boolean;
}

export const AGY_MENTION_TARGETS: readonly MentionTarget[] = [
  {
    value: "rules",
    label: "@rules",
    description: "Attach global or workspace rule files",
    meta: "agy",
    appendSpace: true,
  },
  {
    value: "conversation:",
    label: "@conversation:",
    description: "Reference context from a past conversation",
    meta: "agy",
    appendSpace: false,
  },
];

export interface BangSuggestion {
  command: string;
  description: string;
}

export const DEFAULT_BANG_SUGGESTIONS: readonly BangSuggestion[] = [
  { command: "!git status", description: "Check modified and untracked files" },
  { command: "!git diff", description: "Inspect unstaged changes" },
  { command: "!git log -n 5 --oneline", description: "Show recent commits" },
  { command: "!npm test", description: "Run JavaScript/TypeScript tests" },
  { command: "!pytest", description: "Run Python tests" },
];

export const DEFAULT_SUGGESTION_LIMIT = 100;
const TRAILING_AT_RE = /(?:^|\s)@([^\s]*)$/;
const LEADING_BANG_RE = /^!([^\r\n]*)$/;

export function isAiCliProvider(provider: TerminalProvider): provider is AiCliProvider {
  return provider === "agy" || provider === "claude" || provider === "codex";
}

function mergeWithBuiltins(
  hostCommands: readonly SlashCommandItem[],
  builtins: readonly SlashCommandItem[],
): SlashCommandItem[] {
  const seen = new Set(hostCommands.map((item) => item.name.toLowerCase()));
  const extra = builtins.filter((item) => !seen.has(item.name.toLowerCase()));
  return [...hostCommands, ...extra];
}

export function getSlashCommandsForProvider(
  provider: AiCliProvider,
  providerCommands?: Partial<Record<AiCliProvider, readonly SlashCommandItem[]>>,
): SlashCommandItem[] {
  if (provider === "agy") {
    return mergeSlashCommands(providerCommands?.agy ?? []);
  }
  if (provider === "claude") {
    return mergeWithBuiltins(providerCommands?.claude ?? [], CLAUDE_BUILTIN_COMMANDS);
  }
  return mergeWithBuiltins(providerCommands?.codex ?? [], CODEX_BUILTIN_COMMANDS);
}

/** Extract a trailing @token at start-of-string or after whitespace (ignores emails). */
export function extractTrailingAtQuery(
  draft: string,
): { query: string; startIndex: number } | null {
  const match = TRAILING_AT_RE.exec(draft);
  if (!match) {
    return null;
  }
  const query = match[1];
  const startIndex = draft.length - query.length - 1;
  return { query, startIndex };
}

/** Replace only the active trailing @token in the draft. */
export function applyAtMentionToDraft(
  draft: string,
  replacement: string,
  appendSpace = true,
): string {
  const active = extractTrailingAtQuery(draft);
  const clean = replacement.replace(/^@+/, "");
  const suffix = appendSpace ? " " : "";
  if (!active) {
    const trimmed = draft.trimEnd();
    return trimmed ? `${trimmed} @${clean}${suffix}` : `@${clean}${suffix}`;
  }
  return `${draft.slice(0, active.startIndex)}@${clean}${suffix}`;
}

export function extractLeadingBangQuery(draft: string): string | null {
  const match = LEADING_BANG_RE.exec(draft.trimStart());
  return match ? match[1] : null;
}

export function applyBangCommandToDraft(draft: string, command: string): string {
  const leadingSpaces = draft.length - draft.trimStart().length;
  const prefix = leadingSpaces > 0 ? draft.slice(0, leadingSpaces) : "";
  const clean = command.trim().replace(/^!+/, "");
  return `${prefix}!${clean}`;
}

function getBasename(filePath: string): string {
  const idx = filePath.lastIndexOf("/");
  return idx >= 0 ? filePath.slice(idx + 1) : filePath;
}

function buildAtSuggestions(
  draft: string,
  query: string,
  provider: AiCliProvider,
  contextFiles: readonly string[],
  limit: number,
): ChatSuggestionResolution {
  const needle = query.trim().toLowerCase();
  const ranked: Array<{ entry: ChatSuggestionEntry; tier: number; index: number }> = [];

  if (provider === "agy") {
    AGY_MENTION_TARGETS.forEach((target, index) => {
      const valLower = target.value.toLowerCase();
      if (!needle || valLower.startsWith(needle) || valLower.includes(needle)) {
        const tier = !needle || valLower.startsWith(needle) ? 0 : 2;
        ranked.push({
          entry: {
            key: `at:meta:${target.value}`,
            label: target.label,
            description: target.description,
            meta: target.meta,
            action: "draft",
            value: applyAtMentionToDraft(draft, target.value, target.appendSpace),
          },
          tier,
          index,
        });
      }
    });
  }

  for (let i = 0; i < contextFiles.length; i += 1) {
    const filePath = contextFiles[i].replace(/\\/g, "/");
    const pathLower = filePath.toLowerCase();
    const baseLower = getBasename(filePath).toLowerCase();
    let tier: number;
    if (!needle) {
      tier = 1;
    } else if (baseLower.startsWith(needle)) {
      tier = 0;
    } else if (pathLower.startsWith(needle)) {
      tier = 1;
    } else if (pathLower.includes(needle)) {
      tier = 2;
    } else {
      continue;
    }
    ranked.push({
      entry: {
        key: `at:file:${filePath}`,
        label: `@${filePath}`,
        description: "",
        action: "draft",
        value: applyAtMentionToDraft(draft, filePath, true),
      },
      tier,
      index: AGY_MENTION_TARGETS.length + i,
    });
  }

  ranked.sort((a, b) => {
    if (a.tier !== b.tier) {
      return a.tier - b.tier;
    }
    return a.index - b.index;
  });

  return {
    trigger: "@",
    query,
    highlightPrefix: "@",
    items: ranked.slice(0, limit).map((entry) => entry.entry),
    emptyText: contextFiles.length === 0 ? "No project files indexed yet" : "No matching files",
    errorText: null,
    footerKind: "files",
  };
}

function buildBangSuggestions(
  draft: string,
  query: string,
  recentBangCommands: readonly string[],
  limit: number,
): ChatSuggestionResolution | null {
  const needle = query.trim().toLowerCase();
  const seen = new Set<string>();
  const candidates: Array<{ command: string; description: string; meta: string }> = [];

  for (const raw of recentBangCommands) {
    const clean = raw.trim();
    if (!clean.startsWith("!") || clean.length < 2) {
      continue;
    }
    const key = clean.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    candidates.push({ command: clean, description: "Recent shell command", meta: "Recent" });
  }

  for (const item of DEFAULT_BANG_SUGGESTIONS) {
    const key = item.command.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    candidates.push({ command: item.command, description: item.description, meta: "Shell" });
  }

  const filtered = candidates.filter((item) => {
    if (!needle) {
      return true;
    }
    const body = item.command.slice(1).toLowerCase();
    return body.includes(needle) || item.description.toLowerCase().includes(needle);
  });

  if (filtered.length === 0) {
    return null;
  }

  return {
    trigger: "!",
    query,
    highlightPrefix: "!",
    items: filtered.slice(0, limit).map((item) => ({
      key: `bang:${item.command}`,
      label: item.command,
      description: item.description,
      meta: item.meta,
      action: "draft",
      value: applyBangCommandToDraft(draft, item.command),
    })),
    emptyText: null,
    errorText: null,
    footerKind: null,
  };
}

function buildAgyHelpSuggestions(): ChatSuggestionResolution {
  return {
    trigger: "?",
    query: "",
    highlightPrefix: "",
    items: [
      {
        key: "help:send-question",
        label: "Send ?",
        description: "Show agy keyboard shortcuts",
        meta: "agy",
        action: "submit",
        value: "?",
      },
      {
        key: "help:slash",
        label: "/",
        description: "Browse slash commands & skills",
        action: "draft",
        value: "/",
      },
      {
        key: "help:at",
        label: "@",
        description: "Mention files, @rules, or @conversation:",
        action: "draft",
        value: "@",
      },
      {
        key: "help:bang",
        label: "!",
        description: "Run an inline shell command",
        action: "draft",
        value: "!",
      },
    ],
    emptyText: null,
    errorText: null,
    footerKind: null,
  };
}

/** Resolve inline Chat Mode autocomplete suggestions for `/`, `@`, `!`, and `?`. */
export function resolveChatSuggestions(
  input: ResolveChatSuggestionsInput,
): ChatSuggestionResolution | null {
  const {
    draft,
    provider,
    providerCommands,
    commandsError = null,
    contextFiles,
    recentBangCommands = [],
    limit = DEFAULT_SUGGESTION_LIMIT,
  } = input;

  if (!isAiCliProvider(provider) || limit <= 0) {
    return null;
  }

  const slashQuery = extractLeadingSlashQuery(draft);
  if (slashQuery !== null) {
    const merged = getSlashCommandsForProvider(provider, providerCommands);
    const matches = filterSlashCommands(draft, merged, limit);
    return {
      trigger: "/",
      query: slashQuery,
      highlightPrefix: "/",
      items: matches.map((item) => ({
        key: `slash:${provider}:${item.name}`,
        label: item.trigger,
        description: item.description,
        meta: formatSlashSourceLabel(item, provider),
        action: "draft",
        value: applySlashCommandToDraft(draft, item.trigger),
      })),
      emptyText: "No matching commands",
      errorText: commandsError,
      footerKind: provider === "agy" ? "commands" : null,
    };
  }

  const atMatch = extractTrailingAtQuery(draft);
  if (atMatch !== null) {
    return buildAtSuggestions(draft, atMatch.query, provider, contextFiles, limit);
  }

  const bangQuery = extractLeadingBangQuery(draft);
  if (bangQuery !== null) {
    return buildBangSuggestions(draft, bangQuery, recentBangCommands, limit);
  }

  if (provider === "agy" && draft.trim() === "?") {
    return buildAgyHelpSuggestions();
  }

  return null;
}
