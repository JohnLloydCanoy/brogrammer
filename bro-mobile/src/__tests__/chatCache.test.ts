jest.mock("expo-file-system", () => ({
  Directory: jest.fn(),
  File: jest.fn(),
  Paths: { document: "file:///documents" },
}));

import {
  CONVERSATION_INDEX_FILE,
  MAX_CACHED_ENTRIES,
  clearAllConversationCache,
  isValidConversationCacheId,
  loadConversationEntries,
  loadConversationIndex,
  pruneConversationCacheForProject,
  sanitizeEntriesForCache,
  saveConversationEntries,
  upsertConversationIndex,
  type ChatCacheFsAdapter,
} from "../services/session/chatCache";
import type { FeedEntry } from "../services/session/sessionState";

function createMemoryCacheFs(): { fs: ChatCacheFsAdapter; files: Map<string, string> } {
  const files = new Map<string, string>();
  const fs: ChatCacheFsAdapter = {
    readText: (filename) => files.get(filename) ?? null,
    writeText: (filename, content) => {
      files.set(filename, content);
    },
    listFilenames: () => Array.from(files.keys()),
    deleteFileIfExists: (filename) => {
      files.delete(filename);
    },
  };
  return { fs, files };
}

function makeEntry(idx: number, overrides?: Partial<FeedEntry>): FeedEntry {
  return {
    taskId: `t-${idx}`,
    mode: "agent",
    commandText: `Prompt ${idx}`,
    segments: [{ stream: "agent", data: `Reply ${idx}` }],
    running: false,
    ...overrides,
  };
}

describe("chatCache", () => {
  it("validates safe conversation IDs and rejects traversal or invalid names", () => {
    expect(isValidConversationCacheId("conv-123_abc")).toBe(true);
    expect(isValidConversationCacheId("0dd98e4d-9140-4106-9a63-a2106abc5b1f")).toBe(true);
    expect(isValidConversationCacheId("")).toBe(false);
    expect(isValidConversationCacheId("../secret")).toBe(false);
    expect(isValidConversationCacheId("a/b")).toBe(false);
    expect(isValidConversationCacheId("a".repeat(129))).toBe(false);
  });

  it("drops localSystem entries, caps to latest 50, and clears running flag", () => {
    const raw: FeedEntry[] = [
      ...Array.from({ length: MAX_CACHED_ENTRIES + 5 }, (_, i) => makeEntry(i)),
      makeEntry(999, { localSystem: true }),
      makeEntry(1000, { running: true }),
    ];

    const sanitized = sanitizeEntriesForCache(raw);
    expect(sanitized).toHaveLength(MAX_CACHED_ENTRIES);
    expect(sanitized.some((e) => e.localSystem)).toBe(false);
    expect(sanitized[sanitized.length - 1]).toMatchObject({
      taskId: "t-1000",
      running: false,
    });
  });

  it("roundtrips entries and throws on corrupted JSON", () => {
    const { fs, files } = createMemoryCacheFs();
    saveConversationEntries("conv-1", [makeEntry(1, { running: true })], fs);
    expect(loadConversationEntries("conv-1", fs)).toEqual([makeEntry(1, { running: false })]);
    expect(loadConversationEntries("conv-missing", fs)).toEqual([]);

    files.set("conv-bad.json", "{not-json");
    expect(() => loadConversationEntries("conv-bad", fs)).toThrow();
  });

  it("upserts, sorts newest-first, and prunes only the specified project", () => {
    const { fs, files } = createMemoryCacheFs();
    saveConversationEntries("c-old", [makeEntry(1)], fs);
    saveConversationEntries("c-keep", [makeEntry(2)], fs);
    saveConversationEntries("c-other", [makeEntry(3)], fs);

    upsertConversationIndex(
      [
        {
          conversationId: "c-old",
          projectName: "proj-a",
          label: "Old",
          updatedAt: "2026-12-20T08:00:00Z",
        },
        {
          conversationId: "c-other",
          projectName: "proj-b",
          label: "Other",
          updatedAt: "2026-12-21T09:00:00Z",
        },
      ],
      fs,
    );

    const merged = upsertConversationIndex(
      [
        {
          conversationId: "c-keep",
          projectName: "proj-a",
          label: "Keep",
          updatedAt: "2026-12-21T10:00:00Z",
        },
      ],
      fs,
    );
    expect(merged.map((m) => m.conversationId)).toEqual(["c-keep", "c-other", "c-old"]);

    const pruned = pruneConversationCacheForProject("proj-a", new Set(["c-keep"]), fs);
    expect(pruned.map((m) => m.conversationId)).toEqual(["c-keep", "c-other"]);
    expect(files.has("c-old.json")).toBe(false);
    expect(files.has("c-keep.json")).toBe(true);
    expect(files.has("c-other.json")).toBe(true);
    expect(files.has(CONVERSATION_INDEX_FILE)).toBe(true);
  });

  it("clears all cached json files cleanly", () => {
    const { fs, files } = createMemoryCacheFs();
    saveConversationEntries("c-1", [makeEntry(1)], fs);
    upsertConversationIndex(
      [
        {
          conversationId: "c-1",
          projectName: "proj-a",
          label: "One",
          updatedAt: "2026-12-21T10:00:00Z",
        },
      ],
      fs,
    );

    clearAllConversationCache(fs);
    expect(files.size).toBe(0);
    expect(loadConversationIndex(fs)).toEqual([]);
  });
});
