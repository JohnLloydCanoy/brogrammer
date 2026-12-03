import * as SecureStore from "expo-secure-store";
import type { PairingQR } from "../types/protocol";

const HOST_STORAGE_KEY = "brogrammer_host_endpoint";
const API_KEY_STORAGE_KEY = "brogrammer_api_key";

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

export async function savePairing(
  qr: PairingQR,
  adapter: PairingStoreAdapter = defaultAdapter,
): Promise<void> {
  const endpoint = JSON.stringify({ ip: qr.ip, port: qr.port });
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
  return {
    ip: (parsed as { ip: string }).ip,
    port: (parsed as { port: number }).port,
    key,
  };
}

export async function clearPairing(
  adapter: PairingStoreAdapter = defaultAdapter,
): Promise<void> {
  await Promise.all([
    adapter.deleteItemAsync(HOST_STORAGE_KEY),
    adapter.deleteItemAsync(API_KEY_STORAGE_KEY),
  ]);
}
