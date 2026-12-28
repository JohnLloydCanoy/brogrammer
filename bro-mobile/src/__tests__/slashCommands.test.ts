import {
  applySlashCommandToDraft,
  extractLeadingSlashQuery,
  filterSlashCommands,
  formatSlashSourceLabel,
  matchLocalSlashAction,
  mergeSlashCommands,
  searchSlashCommandsModal,
  slugifySkillName,
  validateCreateSkillInput,
} from "../services/session/slashCommands";
import type { SlashCommandItem } from "../types/protocol";

const SAMPLE_COMMANDS: SlashCommandItem[] = [
  {
    name: "plan",
    trigger: "/plan",
    description: "Draft a step-by-step plan before editing.",
    source: "builtin",
    kind: "command",
    editable: false,
  },
  {
    name: "gardener-plan",
    trigger: "/gardener-plan",
    description: "Strict planning workflow with approval gate.",
    source: "plugin",
    kind: "skill",
    editable: false,
    plugin: "the-gardener",
  },
  {
    name: "quick-check",
    trigger: "/quick-check",
    description: "Run project tests and summarize failures.",
    source: "workspace",
    kind: "skill",
    editable: true,
  },
  {
    name: "global-lint",
    trigger: "/global-lint",
    description: "Personal lint workflow.",
    source: "user",
    kind: "skill",
    editable: true,
  },
];

describe("slashCommands service", () => {
  it("extracts leading slash token only before arguments", () => {
    expect(extractLeadingSlashQuery("/")).toBe("");
    expect(extractLeadingSlashQuery("  /gar")).toBe("gar");
    expect(extractLeadingSlashQuery("/gardener-plan")).toBe("gardener-plan");
    expect(extractLeadingSlashQuery("/plan add tests")).toBeNull();
    expect(extractLeadingSlashQuery("run /plan")).toBeNull();
  });

  it("ranks workspace and user skills ahead of builtin and plugin items", () => {
    const all = filterSlashCommands("/", SAMPLE_COMMANDS, 6);
    expect(all.map((item) => item.name)).toEqual([
      "quick-check",
      "global-lint",
      "plan",
      "gardener-plan",
    ]);

    const filtered = filterSlashCommands("/gar", SAMPLE_COMMANDS, 6);
    expect(filtered.map((item) => item.trigger)).toEqual(["/gardener-plan"]);
  });

  it("filters modal commands by source and query", () => {
    expect(searchSlashCommandsModal(SAMPLE_COMMANDS, "", "workspace")).toHaveLength(1);
    expect(searchSlashCommandsModal(SAMPLE_COMMANDS, "gardener", "plugin")).toHaveLength(1);
    expect(searchSlashCommandsModal(SAMPLE_COMMANDS, "/lint", "all").map((c) => c.name)).toEqual([
      "global-lint",
    ]);
  });

  it("applies slash command trigger to draft cleanly", () => {
    expect(applySlashCommandToDraft("/gar", "/gardener-plan")).toBe("/gardener-plan ");
    expect(applySlashCommandToDraft("/pl refactor auth", "/plan")).toBe("/plan refactor auth");
    expect(applySlashCommandToDraft("check auth.ts", "/quick-check")).toBe(
      "/quick-check check auth.ts",
    );
  });

  it("matches TUI-only local mobile slash actions and merges local shortcuts", () => {
    expect(matchLocalSlashAction("/new")).toBe("new_chat");
    expect(matchLocalSlashAction(" /CLEAR ")).toBe("new_chat");
    expect(matchLocalSlashAction("/model")).toBe("open_models");
    expect(matchLocalSlashAction("/usage")).toBe("open_usage");
    expect(matchLocalSlashAction("/plan fix bug")).toBeNull();

    const merged = mergeSlashCommands(SAMPLE_COMMANDS);
    expect(merged.some((item) => item.trigger === "/new")).toBe(true);
    expect(merged.some((item) => item.trigger === "/model")).toBe(true);
    expect(merged.some((item) => item.trigger === "/usage")).toBe(true);
    expect(merged.filter((item) => item.trigger === "/plan")).toHaveLength(1);

    const builtinsOnly = mergeSlashCommands([]);
    expect(builtinsOnly.some((item) => item.trigger === "/plan")).toBe(true);
    expect(builtinsOnly.some((item) => item.trigger === "/boost")).toBe(true);
    expect(builtinsOnly.some((item) => item.trigger === "/new")).toBe(true);
  });

  it("slugifies and validates new skill creation input", () => {
    expect(slugifySkillName("  Quick_Check! 2  ")).toBe("quick-check-2");
    expect(formatSlashSourceLabel(SAMPLE_COMMANDS[1])).toBe("Plugin · the-gardener");
    expect(formatSlashSourceLabel(SAMPLE_COMMANDS[2])).toBe("Project");

    expect(
      validateCreateSkillInput({
        name: "!!!",
        description: "desc",
        instructions: "do thing",
      }),
    ).toBeTruthy();
    expect(
      validateCreateSkillInput({
        name: "quick-check",
        description: "   ",
        instructions: "do thing",
      }),
    ).toBeTruthy();
    expect(
      validateCreateSkillInput({
        name: "quick-check",
        description: "Run checks",
        instructions: "   ",
      }),
    ).toBeTruthy();
    expect(
      validateCreateSkillInput({
        name: "quick-check",
        description: "Run checks",
        instructions: "Run pytest",
      }),
    ).toBeNull();
  });
});
