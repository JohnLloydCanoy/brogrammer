import * as SecureStore from "expo-secure-store";
import {
  DEFAULT_MAX_SAVED_PROJECTS,
  makeProjectKey,
  migrateLegacyProjectPairings,
  removeSavedProjectRecord,
  sortProjectsNewestFirst,
  upsertSavedProjectRecord,
  type SavedProjectRecord,
} from "../session/projects";
import type { PairingQR } from "../../types/protocol";

const HOST_STORAGE_KEY = "brogrammer_host_endpoint";
const API_KEY_STORAGE_KEY = "brogrammer_api_key";
const ACTIVE_CONVERSATION_STORAGE_KEY = "brogrammer_active_conversation_id";
const PROJECT_PAIRINGS_STORAGE_KEY = "brogrammer_project_pairings";
export const HOST_KEYS_STORAGE_KEY = "brogrammer_host_keys";
export const ACTIVE_PROJECT_STORAGE_KEY = "brogrammer_active_project_id";
export const MAX_SAVED_PROJECT_PAIRINGS = DEFAULT_MAX_SAVED_PROJECTS;

export interface PairingStoreAdapter {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

const defaultAdapter: PairingStoreAdapter = {
  getItemAsync: (key) => SecureStore.getItemAsync(key),
  setItemAsync: (key, value) => SecureStore.setItemAsync(key, value),
  deleteItemAsync: (key) => SecureStore.deleteItemAsync(key),
};

async function readProjectRecordMap(
  adapter: PairingStoreAdapter,
): Promise<Record<string, SavedProjectRecord>> {
  const raw = await adapter.getItemAsync(PROJECT_PAIRINGS_STORAGE_KEY);
  if (!raw) {
    return {};
  }
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Stored project pairings metadata is corrupted.");
  }
  return migrateLegacyProjectPairings(parsed as Record<string, unknown>);
}

async function writeProjectRecordList(
  records: readonly SavedProjectRecord[],
  adapter: PairingStoreAdapter,
): Promise<void> {
  const map: Record<string, SavedProjectRecord> = {};
  for (const record of records) {
    map[record.projectId] = record;
  }
  await adapter.setItemAsync(PROJECT_PAIRINGS_STORAGE_KEY, JSON.stringify(map));
}

async function readHostKeyMap(
  adapter: PairingStoreAdapter,
): Promise<Record<string, string>> {
  const raw = await adapter.getItemAsync(HOST_KEYS_STORAGE_KEY);
  if (!raw) {
    return {};
  }
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Stored host keys metadata is corrupted.");
  }
  const result: Record<string, string> = {};
  for (const [hostId, key] of Object.entries(parsed as Record<string, unknown>)) {
    if (!hostId.trim() || typeof key !== "string" || key.trim().length < 32) {
      throw new Error(`Stored host key for "${hostId}" is corrupted.`);
    }
    result[hostId.trim()] = key.trim();
  }
  return result;
}

function normalizeFallbackIps(primaryIp: string, rawIps: unknown): string[] | undefined {
  if (rawIps === undefined) {
    return undefined;
  }
  if (!Array.isArray(rawIps) || rawIps.length > 4) {
    throw new Error("Stored pairing fallback IPs are corrupted.");
  }
  const deduped: string[] = [];
  for (const entry of rawIps) {
    if (typeof entry !== "string" || !entry.trim()) {
      throw new Error("Stored pairing fallback IPs are corrupted.");
    }
    const trimmed = entry.trim();
    if (trimmed !== primaryIp && !deduped.includes(trimmed)) {
      deduped.push(trimmed);
    }
  }
  return deduped.length > 0 ? deduped : undefined;
}

export async function savePairing(
  qr: PairingQR,
  adapter: PairingStoreAdapter = defaultAdapter,
): Promise<void> {
  const ips = normalizeFallbackIps(qr.ip, qr.ips);
  const endpointPayload: { ip: string; ips?: string[]; port: number; tls_fp?: string } = {
    ip: qr.ip,
    port: qr.port,
  };
  if (ips) {
    endpointPayload.ips = ips;
  }
  if (qr.tls_fp) {
    endpointPayload.tls_fp = qr.tls_fp;
  }
  const endpoint = JSON.stringify(endpointPayload);
  await Promise.all([
    adapter.setItemAsync(HOST_STORAGE_KEY, endpoint),
    adapter.setItemAsync(API_KEY_STORAGE_KEY, qr.key),
  ]);
}

export async function loadPairing(
  adapter: PairingStoreAdapter = defaultAdapter,
): Promise<PairingQR | null> {
  const [rawEndpoint, key] = await Promise.all([
    adapter.getItemAsync(HOST_STORAGE_KEY),
    adapter.getItemAsync(API_KEY_STORAGE_KEY),
  ]);
  if (!rawEndpoint || !key) {
    return null;
  }
  const parsed: unknown = JSON.parse(rawEndpoint);
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    typeof (parsed as { ip?: unknown }).ip !== "string" ||
    typeof (parsed as { port?: unknown }).port !== "number"
  ) {
    throw new Error("Stored pairing metadata is corrupted.");
  }
  const ip = (parsed as { ip: string }).ip;
  const port = (parsed as { port: number }).port;
  const ips = normalizeFallbackIps(ip, (parsed as { ips?: unknown }).ips);
  const tlsFpRaw = (parsed as { tls_fp?: unknown }).tls_fp;
  if (tlsFpRaw !== undefined && (typeof tlsFpRaw !== "string" || !/^[0-9a-fA-F]{64}$/.test(tlsFpRaw))) {
    throw new Error("Stored pairing TLS fingerprint is corrupted.");
  }
  return {
    ip,
    ...(ips ? { ips } : {}),
    port,
    key,
    ...(typeof tlsFpRaw === "string" ? { tls_fp: tlsFpRaw.toLowerCase() } : {}),
  };
}

export async function clearPairing(
  adapter: PairingStoreAdapter = defaultAdapter,
): Promise<void> {
  await Promise.all([
    adapter.deleteItemAsync(HOST_STORAGE_KEY),
    adapter.deleteItemAsync(API_KEY_STORAGE_KEY),
    adapter.deleteItemAsync(ACTIVE_CONVERSATION_STORAGE_KEY),
    adapter.deleteItemAsync(ACTIVE_PROJECT_STORAGE_KEY),
  ]);
}

export async function saveActiveConversationId(
  conversationId: string | null,
  adapter: PairingStoreAdapter = defaultAdapter,
): Promise<void> {
  const trimmed = conversationId?.trim() ?? "";
  if (!trimmed) {
    await adapter.deleteItemAsync(ACTIVE_CONVERSATION_STORAGE_KEY);
    return;
  }
  await adapter.setItemAsync(ACTIVE_CONVERSATION_STORAGE_KEY, trimmed);
}

export async function loadActiveConversationId(
  adapter: PairingStoreAdapter = defaultAdapter,
): Promise<string | null> {
  const raw = await adapter.getItemAsync(ACTIVE_CONVERSATION_STORAGE_KEY);
  const trimmed = raw?.trim() ?? "";
  return trimmed ? trimmed : null;
}

export async function saveProjectRecord(
  record: SavedProjectRecord,
  adapter: PairingStoreAdapter = defaultAdapter,
): Promise<void> {
  const existing = Object.values(await readProjectRecordMap(adapter));
  const next = upsertSavedProjectRecord(existing, record, MAX_SAVED_PROJECT_PAIRINGS);
  await writeProjectRecordList(next, adapter);
}

export async function loadAllProjectRecords(
  adapter: PairingStoreAdapter = defaultAdapter,
): Promise<SavedProjectRecord[]> {
  const map = await readProjectRecordMap(adapter);
  return sortProjectsNewestFirst(Object.values(map));
}

export async function loadProjectRecord(
  projectId: string,
  adapter: PairingStoreAdapter = defaultAdapter,
): Promise<SavedProjectRecord | null> {
  const trimmed = projectId.trim();
  if (!trimmed) {
    return null;
  }
  const map = await readProjectRecordMap(adapter);
  return map[trimmed] ?? null;
}

export async function removeProjectRecord(
  projectId: string,
  adapter: PairingStoreAdapter = defaultAdapter,
): Promise<void> {
  const trimmed = projectId.trim();
  if (!trimmed) {
    return;
  }
  const existing = Object.values(await readProjectRecordMap(adapter));
  const next = removeSavedProjectRecord(existing, trimmed);
  if (next.length === 0) {
    await adapter.deleteItemAsync(PROJECT_PAIRINGS_STORAGE_KEY);
    return;
  }
  await writeProjectRecordList(next, adapter);
}

export async function saveHostKey(
  hostId: string,
  key: string,
  adapter: PairingStoreAdapter = defaultAdapter,
): Promise<void> {
  const trimmedHostId = hostId.trim();
  const trimmedKey = key.trim();
  if (!trimmedHostId) {
    throw new Error("hostId is required to save host key.");
  }
  if (trimmedKey.length < 32) {
    throw new Error("Host key must be at least 32 characters.");
  }
  const map = await readHostKeyMap(adapter);
  map[trimmedHostId] = trimmedKey;
  await adapter.setItemAsync(HOST_KEYS_STORAGE_KEY, JSON.stringify(map));
}

export async function loadHostKeyByHostId(
  hostId: string,
  adapter: PairingStoreAdapter = defaultAdapter,
): Promise<string | null> {
  const trimmedHostId = hostId.trim();
  if (!trimmedHostId) {
    return null;
  }
  const map = await readHostKeyMap(adapter);
  return map[trimmedHostId] ?? null;
}

export async function clearHostKeys(
  adapter: PairingStoreAdapter = defaultAdapter,
): Promise<void> {
  await adapter.deleteItemAsync(HOST_KEYS_STORAGE_KEY);
}

export async function saveActiveProjectId(
  projectId: string | null,
  adapter: PairingStoreAdapter = defaultAdapter,
): Promise<void> {
  const trimmed = projectId?.trim() ?? "";
  if (!trimmed) {
    await adapter.deleteItemAsync(ACTIVE_PROJECT_STORAGE_KEY);
    return;
  }
  await adapter.setItemAsync(ACTIVE_PROJECT_STORAGE_KEY, trimmed);
}

export async function loadActiveProjectId(
  adapter: PairingStoreAdapter = defaultAdapter,
): Promise<string | null> {
  const raw = await adapter.getItemAsync(ACTIVE_PROJECT_STORAGE_KEY);
  const trimmed = raw?.trim() ?? "";
  return trimmed ? trimmed : null;
}

export async function saveProjectPairing(
  projectName: string,
  qr: PairingQR,
  adapter: PairingStoreAdapter = defaultAdapter,
): Promise<void> {
  const trimmed = projectName.trim();
  if (!trimmed) {
    throw new Error("Project name is required to save project pairing.");
  }
  const records = await loadAllProjectRecords(adapter);
  const matched =
    records.find((record) => record.projectId === trimmed) ??
    records.find((record) => record.projectName === trimmed);
  const record: SavedProjectRecord = matched
    ? { ...matched, qr, updatedAt: new Date().toISOString() }
    : {
        projectId: makeProjectKey(trimmed),
        hostId: null,
        projectName: trimmed,
        qr,
        updatedAt: new Date().toISOString(),
      };
  await saveProjectRecord(record, adapter);
}

export async function loadProjectPairing(
  projectName: string,
  adapter: PairingStoreAdapter = defaultAdapter,
): Promise<PairingQR | null> {
  const trimmed = projectName.trim();
  if (!trimmed) {
    return null;
  }
  const records = await loadAllProjectRecords(adapter);
  const matched =
    records.find((record) => record.projectId === trimmed) ??
    records.find((record) => record.projectName === trimmed);
  return matched?.qr ?? null;
}

export async function clearProjectPairings(
  adapter: PairingStoreAdapter = defaultAdapter,
): Promise<void> {
  await adapter.deleteItemAsync(PROJECT_PAIRINGS_STORAGE_KEY);
}
