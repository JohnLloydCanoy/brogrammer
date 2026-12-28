jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import { fetchCommands } from "../services/network/api";
import {
  applyAtMentionToDraft,
  applyBangCommandToDraft,
  extractLeadingBangQuery,
  extractTrailingAtQuery,
  resolveChatSuggestions,
} from "../services/session/chatSuggestions";
import type { PairingQR, SlashCommandItem } from "../types/protocol";

const SAMPLE_FILES = [
  "README.md",
  "bro-cli/src/bro_cli/api/routes.py",
  "bro-mobile/src/screens/ChatScreen.tsx",
  "bro-mobile/src/components/chat/TerminalChatOverlay.tsx",
  "bro-mobile/src/services/session/slashCommands.ts",
];

const SAMPLE_AGY_HOST_COMMANDS: SlashCommandItem[] = [
  {
    name: "deploy-check",
    trigger: "/deploy-check",
    description: "Run project deploy checks.",
    source: "workspace",
    kind: "skill",
    editable: true,
  },
];

const SAMPLE_CLAUDE_HOST_COMMANDS: SlashCommandItem[] = [
  {
    name: "ship",
    trigger: "/ship",
    description: "Ship checklist for Claude.",
    source: "workspace",
    kind: "command",
    editable: false,
  },
];

const SAMPLE_CODEX_HOST_COMMANDS: SlashCommandItem[] = [
  {
    name: "audit",
    trigger: "/audit",
    description: "Audit checklist for Codex.",
    source: "workspace",
    kind: "command",
    editable: false,
  },
];

describe("chatSuggestions service", () => {
  test("hides all suggestion trays in shell tabs (Q2 = Option 2)", () => {
    for (const draft of ["/", "/plan", "@", "@src", "!", "!git", "?"]) {
      expect(
        resolveChatSuggestions({
          draft,
          provider: "shell",
          contextFiles: SAMPLE_FILES,
          recentBangCommands: ["!git status"],
        }),
      ).toBeNull();
    }
  });

  test("triggers ? help tray ONLY in agy tabs (Q3 = Option 2)", () => {
    const agyHelp = resolveChatSuggestions({
      draft: "?",
      provider: "agy",
      contextFiles: SAMPLE_FILES,
    });
    expect(agyHelp).not.toBeNull();
    expect(agyHelp?.trigger).toBe("?");
    expect(agyHelp?.items.map((item) => item.label)).toEqual(["Send ?", "/", "@", "!"]);
    expect(agyHelp?.items[0]).toMatchObject({ action: "submit", value: "?" });
    expect(agyHelp?.items[1]).toMatchObject({ action: "draft", value: "/" });

    expect(
      resolveChatSuggestions({ draft: "?", provider: "claude", contextFiles: SAMPLE_FILES }),
    ).toBeNull();
    expect(
      resolveChatSuggestions({ draft: "?", provider: "codex", contextFiles: SAMPLE_FILES }),
    ).toBeNull();
    expect(
      resolveChatSuggestions({ draft: "?", provider: "shell", contextFiles: SAMPLE_FILES }),
    ).toBeNull();
  });

  test("resolves / slash commands per provider with merged host items and badges", () => {
    const agyRes = resolveChatSuggestions({
      draft: "/dep",
      provider: "agy",
      providerCommands: { agy: SAMPLE_AGY_HOST_COMMANDS },
      contextFiles: SAMPLE_FILES,
    });
    expect(agyRes?.trigger).toBe("/");
    expect(agyRes?.footerKind).toBe("commands");
    expect(agyRes?.items[0]).toMatchObject({
      label: "/deploy-check",
      meta: "Project",
      value: "/deploy-check ",
    });

    const claudeRes = resolveChatSuggestions({
      draft: "/",
      provider: "claude",
      providerCommands: { claude: SAMPLE_CLAUDE_HOST_COMMANDS },
      contextFiles: SAMPLE_FILES,
    });
    expect(claudeRes?.footerKind).toBe("commands");
    expect(claudeRes?.items.some((item) => item.label === "/ship" && item.meta === "Project")).toBe(
      true,
    );
    expect(
      claudeRes?.items.some((item) => item.meta === "claude"),
    ).toBe(true);

    const codexRes = resolveChatSuggestions({
      draft: "/aud",
      provider: "codex",
      providerCommands: { codex: SAMPLE_CODEX_HOST_COMMANDS },
      contextFiles: SAMPLE_FILES,
    });
    expect(codexRes?.footerKind).toBe("commands");
    expect(codexRes?.items[0]).toMatchObject({
      label: "/audit",
      meta: "Project",
      value: "/audit ",
    });

    const codexBuiltin = resolveChatSuggestions({
      draft: "/pers",
      provider: "codex",
      contextFiles: SAMPLE_FILES,
    });
    expect(codexBuiltin?.items[0]).toMatchObject({
      label: "/personality",
      meta: "codex",
    });
  });

  test("resolves @ mentions mid-sentence, ignores emails, ranks basename prefix, and adds agy meta targets", () => {
    expect(extractTrailingAtQuery("user@example.com")).toBeNull();
    expect(extractTrailingAtQuery("explain @src/ap")).toEqual({
      query: "src/ap",
      startIndex: 8,
    });
    expect(applyAtMentionToDraft("explain @chat", "bro-mobile/src/screens/ChatScreen.tsx")).toBe(
      "explain @bro-mobile/src/screens/ChatScreen.tsx ",
    );

    const emailRes = resolveChatSuggestions({
      draft: "send mail to user@example.com",
      provider: "claude",
      contextFiles: SAMPLE_FILES,
    });
    expect(emailRes).toBeNull();

    const agyAt = resolveChatSuggestions({
      draft: "@",
      provider: "agy",
      contextFiles: SAMPLE_FILES,
    });
    expect(agyAt?.footerKind).toBe("files");
    expect(agyAt?.items.some((item) => item.label === "@rules" && item.value === "@rules ")).toBe(
      true,
    );
    expect(
      agyAt?.items.some(
        (item) => item.label === "@conversation:" && item.value === "@conversation:",
      ),
    ).toBe(true);

    const claudeAt = resolveChatSuggestions({
      draft: "check @routes",
      provider: "claude",
      contextFiles: SAMPLE_FILES,
    });
    expect(claudeAt?.items.some((item) => item.label === "@rules")).toBe(false);
    expect(claudeAt?.items[0]).toMatchObject({
      label: "@bro-cli/src/bro_cli/api/routes.py",
      value: "check @bro-cli/src/bro_cli/api/routes.py ",
    });

    const ranked = resolveChatSuggestions({
      draft: "@chat",
      provider: "codex",
      contextFiles: [
        "bro-mobile/src/components/chat/TerminalChatOverlay.tsx",
        "bro-mobile/src/screens/ChatScreen.tsx",
      ],
    });
    expect(ranked?.items[0].label).toBe("@bro-mobile/src/screens/ChatScreen.tsx");
  });

  test("resolves ! shell suggestions with deduplicated recent history and hides on non-match", () => {
    expect(extractLeadingBangQuery("!git")).toBe("git");
    expect(extractLeadingBangQuery("run !git")).toBeNull();
    expect(applyBangCommandToDraft("!gi", "!git status")).toBe("!git status");

    const bangRes = resolveChatSuggestions({
      draft: "!git",
      provider: "claude",
      contextFiles: SAMPLE_FILES,
      recentBangCommands: ["!git status", "!git branch -a", "!git STATUS"],
    });
    expect(bangRes?.items[0]).toMatchObject({
      label: "!git status",
      meta: "Recent",
    });
    expect(bangRes?.items[1]).toMatchObject({
      label: "!git branch -a",
      meta: "Recent",
    });
    expect(bangRes?.items.filter((item) => item.label.toLowerCase() === "!git status")).toHaveLength(
      1,
    );

    const customNoMatch = resolveChatSuggestions({
      draft: "!pytest -k my_unique_test_12345",
      provider: "codex",
      contextFiles: SAMPLE_FILES,
      recentBangCommands: ["!git status"],
    });
    expect(customNoMatch).toBeNull();
  });

  test("fetchCommands passes optional provider query parameter", async () => {
    const qr: PairingQR = { ip: "192.168.1.5", port: 8765, key: "abc" };
    const calledUrls: string[] = [];
    const mockFetch = (async (url: RequestInfo | URL) => {
      calledUrls.push(String(url));
      return new Response(JSON.stringify({ fetched_at: "2026-12-25T00:00:00Z", commands: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    await fetchCommands(qr, 4000, mockFetch);
    await fetchCommands(qr, 4000, mockFetch, "claude");
    await fetchCommands(qr, 4000, mockFetch, "codex");

    expect(calledUrls).toEqual([
      "http://192.168.1.5:8765/commands",
      "http://192.168.1.5:8765/commands?provider=claude",
      "http://192.168.1.5:8765/commands?provider=codex",
    ]);
  });

  test("returns full scrollable list (>6 items) and keeps /, @, ! actions paste-only", () => {
    const manyCommands: SlashCommandItem[] = Array.from({ length: 20 }, (_, i) => ({
      name: `cmd-${i}`,
      trigger: `/cmd-${i}`,
      description: `Command ${i}`,
      source: "workspace",
      kind: "command",
      editable: false,
    }));

    const slashRes = resolveChatSuggestions({
      draft: "/",
      provider: "agy",
      providerCommands: { agy: manyCommands },
      contextFiles: [],
    });
    expect(slashRes?.items.length).toBeGreaterThan(20);
    expect(slashRes?.items.every((item) => item.action === "draft")).toBe(true);

    const manyFiles = Array.from({ length: 15 }, (_, i) => `src/file_${i}.ts`);
    const atRes = resolveChatSuggestions({
      draft: "@",
      provider: "claude",
      contextFiles: manyFiles,
    });
    expect(atRes?.items.length).toBe(15);
    expect(atRes?.items.every((item) => item.action === "draft")).toBe(true);

    const bangRes = resolveChatSuggestions({
      draft: "!",
      provider: "codex",
      contextFiles: [],
    });
    expect(bangRes?.items.every((item) => item.action === "draft")).toBe(true);
  });
});
