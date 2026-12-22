import { Directory, File, Paths } from "expo-file-system";
import type { FeedEntry } from "./sessionState";

export const CHAT_CACHE_DIR_NAME = "chat-cache";
export const CONVERSATION_INDEX_FILE = "index.json";
export const MAX_CACHED_ENTRIES = 50;
export const MAX_INDEX_CONVERSATIONS = 50;

const SAFE_CONVERSATION_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

export interface SavedConversationSummary {
  conversationId: string;
  projectName: string;
  label: string;
  updatedAt: string;
}

export interface ChatCacheFsAdapter {
  readText(filename: string): string | null;
  writeText(filename: string, content: string): void;
  listFilenames(): string[];
  deleteFileIfExists(filename: string): void;
}

export function isValidConversationCacheId(id: string): boolean {
  return SAFE_CONVERSATION_ID_RE.test(id);
}

export function sanitizeEntriesForCache(entries: readonly FeedEntry[]): FeedEntry[] {
  return entries
    .filter((entry) => !entry.localSystem)
    .slice(-MAX_CACHED_ENTRIES)
    .map((entry) => (entry.running ? { ...entry, running: false } : entry));
}

function getCacheDirectory(): Directory {
  return new Directory(Paths.document, CHAT_CACHE_DIR_NAME);
}

export function createExpoChatCacheFsAdapter(): ChatCacheFsAdapter {
  return {
    readText(filename: string): string | null {
      const file = new File(getCacheDirectory(), filename);
      if (!file.exists) {
        return null;
      }
      return file.textSync();
    },
    writeText(filename: string, content: string): void {
      const dir = getCacheDirectory();
      dir.create({ idempotent: true, intermediates: true });
      const file = new File(dir, filename);
      file.writeSync(content);
    },
    listFilenames(): string[] {
      const dir = getCacheDirectory();
      if (!dir.exists) {
        return [];
      }
      const names: string[] = [];
      for (const entry of dir.list()) {
        if (entry instanceof File) {
          names.push(entry.name);
        }
      }
      return names;
    },
    deleteFileIfExists(filename: string): void {
      const file = new File(getCacheDirectory(), filename);
      if (file.exists) {
        file.delete();
      }
    },
  };
}

function assertValidConversationId(conversationId: string): void {
  if (!isValidConversationCacheId(conversationId)) {
    throw new Error(`Invalid conversation cache ID: "${conversationId}".`);
  }
}

function isValidFeedEntry(value: unknown): value is FeedEntry {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const rec = value as Record<string, unknown>;
  return (
    typeof rec.taskId === "string" &&
    (rec.mode === "agent" || rec.mode === "shell") &&
    typeof rec.commandText === "string" &&
    Array.isArray(rec.segments) &&
    typeof rec.running === "boolean"
  );
}

function isValidConversationSummary(value: unknown): value is SavedConversationSummary {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const rec = value as Record<string, unknown>;
  return (
    typeof rec.conversationId === "string" &&
    isValidConversationCacheId(rec.conversationId) &&
    typeof rec.projectName === "string" &&
    rec.projectName.trim().length > 0 &&
    typeof rec.label === "string" &&
    typeof rec.updatedAt === "string"
  );
}

function sortNewestFirst(records: readonly SavedConversationSummary[]): SavedConversationSummary[] {
  return [...records].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function saveConversationEntries(
  conversationId: string,
  entries: readonly FeedEntry[],
  fs: ChatCacheFsAdapter = createExpoChatCacheFsAdapter(),
): void {
  assertValidConversationId(conversationId);
  const sanitized = sanitizeEntriesForCache(entries);
  fs.writeText(`${conversationId}.json`, JSON.stringify(sanitized));
}

export function loadConversationEntries(
  conversationId: string,
  fs: ChatCacheFsAdapter = createExpoChatCacheFsAdapter(),
): FeedEntry[] {
  assertValidConversationId(conversationId);
  const raw = fs.readText(`${conversationId}.json`);
  if (raw === null) {
    return [];
  }
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || !parsed.every(isValidFeedEntry)) {
    throw new Error(`Cached entries for conversation "${conversationId}" are corrupted.`);
  }
  return sanitizeEntriesForCache(parsed);
}

export function loadConversationIndex(
  fs: ChatCacheFsAdapter = createExpoChatCacheFsAdapter(),
): SavedConversationSummary[] {
  const raw = fs.readText(CONVERSATION_INDEX_FILE);
  if (raw === null) {
    return [];
  }
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || !parsed.every(isValidConversationSummary)) {
    throw new Error("Conversation cache index is corrupted.");
  }
  return sortNewestFirst(parsed);
}

export function upsertConversationIndex(
  records: readonly SavedConversationSummary[],
  fs: ChatCacheFsAdapter = createExpoChatCacheFsAdapter(),
): SavedConversationSummary[] {
  const existing = loadConversationIndex(fs);
  const byId = new Map<string, SavedConversationSummary>();
  for (const item of existing) {
    byId.set(item.conversationId, item);
  }
  for (const item of records) {
    if (isValidConversationCacheId(item.conversationId) && item.projectName.trim()) {
      byId.set(item.conversationId, item);
    }
  }
  const next = sortNewestFirst(Array.from(byId.values())).slice(0, MAX_INDEX_CONVERSATIONS);
  fs.writeText(CONVERSATION_INDEX_FILE, JSON.stringify(next));
  return next;
}

export function pruneConversationCacheForProject(
  projectName: string,
  validConversationIds: ReadonlySet<string>,
  fs: ChatCacheFsAdapter = createExpoChatCacheFsAdapter(),
): SavedConversationSummary[] {
  const existing = loadConversationIndex(fs);
  const kept: SavedConversationSummary[] = [];
  for (const item of existing) {
    if (item.projectName === projectName && !validConversationIds.has(item.conversationId)) {
      fs.deleteFileIfExists(`${item.conversationId}.json`);
      continue;
    }
    kept.push(item);
  }
  if (kept.length !== existing.length) {
    fs.writeText(CONVERSATION_INDEX_FILE, JSON.stringify(kept));
  }
  return kept;
}

export function clearAllConversationCache(
  fs: ChatCacheFsAdapter = createExpoChatCacheFsAdapter(),
): void {
  for (const name of fs.listFilenames()) {
    if (name.endsWith(".json")) {
      fs.deleteFileIfExists(name);
    }
  }
}
