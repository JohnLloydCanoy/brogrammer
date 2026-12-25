import type {
  SlashCommandItem,
  SlashCommandSource,
  TerminalProvider,
} from "../../types/protocol";

export type LocalSlashAction = "new_chat" | "open_models" | "open_usage";
export type SlashSourceFilter = "all" | SlashCommandSource;

const SOURCE_PRIORITY: Record<SlashCommandSource, number> = {
  workspace: 0,
  user: 1,
  builtin: 2,
  plugin: 3,
};

const SKILL_NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MAX_SKILL_DESCRIPTION_CHARS = 500;
const MAX_SKILL_INSTRUCTIONS_CHARS = 8000;

export const LOCAL_SLASH_HELP_COMMANDS: readonly SlashCommandItem[] = [
  {
    name: "plan",
    trigger: "/plan",
    description: "Draft a step-by-step plan before making code edits.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "goal",
    trigger: "/goal",
    description: "Run continuously until the stated goal is fully achieved.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "grill-me",
    trigger: "/grill-me",
    description: "Run an interactive interview to resolve plan design decisions.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "boost",
    trigger: "/boost",
    description: "Use deep thinking and rigorous verification for complex tasks.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "learn",
    trigger: "/learn",
    description: "Distill corrections or complex setups into reusable project rules.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "teamwork",
    trigger: "/teamwork",
    description: "Coordinate multiple autonomous agents on a large task.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "compact",
    trigger: "/compact",
    description: "Summarize and compact the current conversation context.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "schedule",
    trigger: "/schedule",
    description: "Schedule a one-shot timer or recurring cron prompt.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "browser",
    trigger: "/browser",
    description: "Enable web browsing and page interaction for the task.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "new",
    trigger: "/new",
    description: "Start a fresh Agent conversation in the current project.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "model",
    trigger: "/model",
    description: "Open the Model & Effort picker.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "usage",
    trigger: "/usage",
    description: "Open the menu drawer to view live quota usage.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
];

/** Extract the active leading slash token (without whitespace) for inline autocomplete. */
export function extractLeadingSlashQuery(draft: string): string | null {
  const match = /^\/([A-Za-z0-9._:-]*)$/.exec(draft.trimStart());
  return match ? match[1] : null;
}

/** Match TUI-only slash commands handled directly by bro-mobile in Agent Mode. */
export function matchLocalSlashAction(text: string): LocalSlashAction | null {
  const normalized = text.trim().toLowerCase();
  if (normalized === "/new" || normalized === "/clear") {
    return "new_chat";
  }
  if (normalized === "/model") {
    return "open_models";
  }
  if (normalized === "/usage") {
    return "open_usage";
  }
  return null;
}

/** Merge host-discovered commands with local mobile shortcuts (avoiding duplicate names). */
export function mergeSlashCommands(
  hostCommands: readonly SlashCommandItem[],
): SlashCommandItem[] {
  const seen = new Set(hostCommands.map((item) => item.name.toLowerCase()));
  const extra = LOCAL_SLASH_HELP_COMMANDS.filter((item) => !seen.has(item.name.toLowerCase()));
  return [...hostCommands, ...extra];
}

/** Filter and rank slash commands for the inline "/" composer tray. */
export function filterSlashCommands(
  draft: string,
  commands: readonly SlashCommandItem[],
  limit = 6,
): SlashCommandItem[] {
  const query = extractLeadingSlashQuery(draft);
  if (query === null || limit <= 0) {
    return [];
  }
  const needle = query.toLowerCase();
  const ranked: Array<{ item: SlashCommandItem; matchTier: number; index: number }> = [];

  for (let i = 0; i < commands.length; i += 1) {
    const item = commands[i];
    const nameLower = item.name.toLowerCase();
    const descLower = item.description.toLowerCase();
    let matchTier: number;
    if (!needle) {
      matchTier = 0;
    } else if (nameLower.startsWith(needle)) {
      matchTier = 0;
    } else if (nameLower.includes(needle)) {
      matchTier = 1;
    } else if (descLower.includes(needle)) {
      matchTier = 2;
    } else {
      continue;
    }
    ranked.push({ item, matchTier, index: i });
  }

  ranked.sort((a, b) => {
    if (a.matchTier !== b.matchTier) {
      return a.matchTier - b.matchTier;
    }
    const srcDiff = SOURCE_PRIORITY[a.item.source] - SOURCE_PRIORITY[b.item.source];
    if (srcDiff !== 0) {
      return srcDiff;
    }
    return a.index - b.index;
  });

  return ranked.slice(0, limit).map((entry) => entry.item);
}

/** Filter slash commands for the browse modal by source tab and free-text query. */
export function searchSlashCommandsModal(
  commands: readonly SlashCommandItem[],
  query: string,
  sourceFilter: SlashSourceFilter,
): SlashCommandItem[] {
  const needle = query.trim().toLowerCase().replace(/^\/+/, "");
  return commands.filter((item) => {
    if (sourceFilter !== "all" && item.source !== sourceFilter) {
      return false;
    }
    if (!needle) {
      return true;
    }
    return (
      item.name.toLowerCase().includes(needle) ||
      item.description.toLowerCase().includes(needle) ||
      (item.plugin?.toLowerCase().includes(needle) ?? false)
    );
  });
}

/** Insert or replace a leading /command in the draft, preserving trailing arguments. */
export function applySlashCommandToDraft(draft: string, trigger: string): string {
  const trimmedStart = draft.trimStart();
  const restMatch = /^\/[A-Za-z0-9._:-]*(?:\s+([\s\S]*))?$/.exec(trimmedStart);
  if (restMatch) {
    const tail = restMatch[1]?.trimStart() ?? "";
    return tail ? `${trigger} ${tail}` : `${trigger} `;
  }
  const existing = draft.trim();
  return existing ? `${trigger} ${existing}` : `${trigger} `;
}

/** Format a compact source label for UI badges. */
export function formatSlashSourceLabel(
  item: SlashCommandItem,
  provider: TerminalProvider = "agy",
): string {
  if (item.source === "workspace") {
    return "Project";
  }
  if (item.source === "user") {
    return "User";
  }
  if (item.source === "plugin") {
    return item.plugin ? `Plugin · ${item.plugin}` : "Plugin";
  }
  return provider === "shell" ? "agy" : provider;
}

/** Normalize raw skill name input into a valid lowercase hyphenated slug. */
export function slugifySkillName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

/** Validate fields before submitting POST /skills; returns error text or null. */
export function validateCreateSkillInput(input: {
  name: string;
  description: string;
  instructions: string;
}): string | null {
  const slug = slugifySkillName(input.name);
  if (!SKILL_NAME_RE.test(slug)) {
    return "Skill name must start with a letter or digit and use lowercase letters, digits, or hyphens.";
  }
  const desc = input.description.trim();
  if (!desc) {
    return "Enter a short description of when to use this skill.";
  }
  if (desc.length > MAX_SKILL_DESCRIPTION_CHARS) {
    return `Description must be ${MAX_SKILL_DESCRIPTION_CHARS} characters or fewer.`;
  }
  const body = input.instructions.trim();
  if (!body) {
    return "Enter step-by-step instructions for the skill.";
  }
  if (body.length > MAX_SKILL_INSTRUCTIONS_CHARS) {
    return `Instructions must be ${MAX_SKILL_INSTRUCTIONS_CHARS} characters or fewer.`;
  }
  return null;
}
