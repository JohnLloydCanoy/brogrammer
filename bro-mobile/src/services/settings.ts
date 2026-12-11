import * as SecureStore from "expo-secure-store";
import { DEFAULT_CONVERSATION_RETENTION_HOURS } from "./sessions";
import type { PairingStoreAdapter } from "./storage";

export const DEFAULT_GEMINI_MODEL_ID = "gemini-3.5-flash-lite";
export const DEFAULT_GEMINI_FALLBACK_MODEL_ID = "gemini-2.5-flash-lite";
export { DEFAULT_CONVERSATION_RETENTION_HOURS };
export const MAX_CONVERSATION_RETENTION_HOURS = 8760;
export const SETTINGS_PROFILE_STORAGE_KEY = "brogrammer_user_settings";
export const GEMINI_API_KEY_STORAGE_KEY = "brogrammer_gemini_api_key";
export const GEMINI_BACKUP_API_KEY_STORAGE_KEY = "brogrammer_gemini_backup_api_key";

const GEMINI_TEST_TIMEOUT_MS = 8000;

export interface AppSettings {
  displayName: string;
  geminiApiKey: string;
  geminiBackupApiKey: string;
  geminiModelId: string;
  geminiFallbackModelId: string;
  autoListen: boolean;
  spokenReadback: boolean;
  autoReviseBeforeSend: boolean;
  conversationRetentionHours: number;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  displayName: "",
  geminiApiKey: "",
  geminiBackupApiKey: "",
  geminiModelId: DEFAULT_GEMINI_MODEL_ID,
  geminiFallbackModelId: DEFAULT_GEMINI_FALLBACK_MODEL_ID,
  autoListen: true,
  spokenReadback: true,
  autoReviseBeforeSend: true,
  conversationRetentionHours: DEFAULT_CONVERSATION_RETENTION_HOURS,
};

export interface GeminiKeyTestResult {
  ok: boolean;
  status?: number;
  message: string;
}

const defaultSettingsAdapter: PairingStoreAdapter = {
  getItemAsync: (key) => SecureStore.getItemAsync(key),
  setItemAsync: (key, value) => SecureStore.setItemAsync(key, value),
  deleteItemAsync: (key) => SecureStore.deleteItemAsync(key),
};

export function normalizeRetentionHours(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return DEFAULT_CONVERSATION_RETENTION_HOURS;
  }
  if (value === 0) {
    return 0;
  }
  return Math.min(MAX_CONVERSATION_RETENTION_HOURS, Math.max(1, Math.round(value)));
}

export type RetentionHoursParseResult =
  | { ok: true; hours: number }
  | { ok: false; error: string };

export function parseRetentionHoursInput(raw: string): RetentionHoursParseResult {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return {
      ok: false,
      error: `Enter a whole number of hours (0 to disable, or 1–${MAX_CONVERSATION_RETENTION_HOURS}).`,
    };
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed > MAX_CONVERSATION_RETENTION_HOURS) {
    return {
      ok: false,
      error: `Conversation auto-delete must be between 0 and ${MAX_CONVERSATION_RETENTION_HOURS} hours.`,
    };
  }
  return { ok: true, hours: parsed };
}

export function normalizeSettings(input: Partial<AppSettings>): AppSettings {
  const model = typeof input.geminiModelId === "string" ? input.geminiModelId.trim() : "";
  const fallbackModel =
    typeof input.geminiFallbackModelId === "string" ? input.geminiFallbackModelId.trim() : "";
  return {
    displayName: typeof input.displayName === "string" ? input.displayName.trim() : "",
    geminiApiKey: typeof input.geminiApiKey === "string" ? input.geminiApiKey.trim() : "",
    geminiBackupApiKey:
      typeof input.geminiBackupApiKey === "string" ? input.geminiBackupApiKey.trim() : "",
    geminiModelId: model || DEFAULT_GEMINI_MODEL_ID,
    geminiFallbackModelId: fallbackModel || DEFAULT_GEMINI_FALLBACK_MODEL_ID,
    autoListen:
      typeof input.autoListen === "boolean"
        ? input.autoListen
        : DEFAULT_APP_SETTINGS.autoListen,
    spokenReadback:
      typeof input.spokenReadback === "boolean"
        ? input.spokenReadback
        : DEFAULT_APP_SETTINGS.spokenReadback,
    autoReviseBeforeSend:
      typeof input.autoReviseBeforeSend === "boolean"
        ? input.autoReviseBeforeSend
        : DEFAULT_APP_SETTINGS.autoReviseBeforeSend,
    conversationRetentionHours: normalizeRetentionHours(input.conversationRetentionHours),
  };
}

function parseStoredProfile(raw: string): Partial<AppSettings> {
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Stored user settings are corrupted.");
  }
  const obj = parsed as Record<string, unknown>;
  return {
    displayName: typeof obj.displayName === "string" ? obj.displayName : undefined,
    geminiModelId: typeof obj.geminiModelId === "string" ? obj.geminiModelId : undefined,
    geminiFallbackModelId:
      typeof obj.geminiFallbackModelId === "string" ? obj.geminiFallbackModelId : undefined,
    autoListen: typeof obj.autoListen === "boolean" ? obj.autoListen : undefined,
    spokenReadback: typeof obj.spokenReadback === "boolean" ? obj.spokenReadback : undefined,
    autoReviseBeforeSend:
      typeof obj.autoReviseBeforeSend === "boolean" ? obj.autoReviseBeforeSend : undefined,
    conversationRetentionHours:
      typeof obj.conversationRetentionHours === "number"
        ? obj.conversationRetentionHours
        : undefined,
  };
}

export async function loadSettings(
  adapter: PairingStoreAdapter = defaultSettingsAdapter,
): Promise<AppSettings> {
  const [rawProfile, rawKey, rawBackupKey] = await Promise.all([
    adapter.getItemAsync(SETTINGS_PROFILE_STORAGE_KEY),
    adapter.getItemAsync(GEMINI_API_KEY_STORAGE_KEY),
    adapter.getItemAsync(GEMINI_BACKUP_API_KEY_STORAGE_KEY),
  ]);
  const profile = rawProfile ? parseStoredProfile(rawProfile) : {};
  return normalizeSettings({
    ...profile,
    geminiApiKey: rawKey ?? "",
    geminiBackupApiKey: rawBackupKey ?? "",
  });
}

async function persistOptionalSecret(
  storageKey: string,
  value: string,
  adapter: PairingStoreAdapter,
): Promise<void> {
  if (value) {
    await adapter.setItemAsync(storageKey, value);
  } else {
    await adapter.deleteItemAsync(storageKey);
  }
}

export async function saveSettings(
  settings: Partial<AppSettings>,
  adapter: PairingStoreAdapter = defaultSettingsAdapter,
): Promise<AppSettings> {
  const normalized = normalizeSettings(settings);
  const serializedProfile = JSON.stringify({
    displayName: normalized.displayName,
    geminiModelId: normalized.geminiModelId,
    geminiFallbackModelId: normalized.geminiFallbackModelId,
    autoListen: normalized.autoListen,
    spokenReadback: normalized.spokenReadback,
    autoReviseBeforeSend: normalized.autoReviseBeforeSend,
    conversationRetentionHours: normalized.conversationRetentionHours,
  });
  await Promise.all([
    adapter.setItemAsync(SETTINGS_PROFILE_STORAGE_KEY, serializedProfile),
    persistOptionalSecret(GEMINI_API_KEY_STORAGE_KEY, normalized.geminiApiKey, adapter),
    persistOptionalSecret(
      GEMINI_BACKUP_API_KEY_STORAGE_KEY,
      normalized.geminiBackupApiKey,
      adapter,
    ),
  ]);
  return normalized;
}

export async function clearGeminiApiKey(
  adapter: PairingStoreAdapter = defaultSettingsAdapter,
): Promise<void> {
  await adapter.deleteItemAsync(GEMINI_API_KEY_STORAGE_KEY);
}

export async function clearGeminiBackupApiKey(
  adapter: PairingStoreAdapter = defaultSettingsAdapter,
): Promise<void> {
  await adapter.deleteItemAsync(GEMINI_BACKUP_API_KEY_STORAGE_KEY);
}

export function hasConfiguredGeminiKey(
  settings: Pick<AppSettings, "geminiApiKey"> & { geminiBackupApiKey?: string },
): boolean {
  return Boolean(settings.geminiApiKey.trim() || settings.geminiBackupApiKey?.trim());
}

function mapGeminiHttpError(status: number, model: string): GeminiKeyTestResult {
  if (status === 400 || status === 401 || status === 403) {
    return {
      ok: false,
      status,
      message: "Gemini API key was rejected. Check your key and try again.",
    };
  }
  if (status === 404) {
    return {
      ok: false,
      status,
      message: `Model "${model}" was not found for this Gemini API key.`,
    };
  }
  if (status === 429) {
    return {
      ok: false,
      status,
      message: "Gemini API rate limit reached (HTTP 429). Try again shortly.",
    };
  }
  return {
    ok: false,
    status,
    message: `Gemini API check failed (HTTP ${status}).`,
  };
}

export async function testGeminiApiKey(
  apiKey: string,
  modelId: string = DEFAULT_GEMINI_MODEL_ID,
  options?: { fetchFn?: typeof fetch; timeoutMs?: number },
): Promise<GeminiKeyTestResult> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    return { ok: false, message: "Enter a Gemini API key first." };
  }
  const resolvedModel = modelId.trim() || DEFAULT_GEMINI_MODEL_ID;
  const fetchFn = options?.fetchFn ?? fetch;
  const timeoutMs = options?.timeoutMs ?? GEMINI_TEST_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchFn(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(resolvedModel)}`,
      {
        method: "GET",
        headers: { "x-goog-api-key": trimmedKey },
        signal: controller.signal,
      },
    );
    if (res.ok) {
      return {
        ok: true,
        status: res.status,
        message: `Connected to ${resolvedModel}.`,
      };
    }
    return mapGeminiHttpError(res.status, resolvedModel);
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return {
        ok: false,
        message: "Gemini API check timed out. Check your internet connection.",
      };
    }
    return {
      ok: false,
      message: "Could not reach Gemini API. Check your internet connection.",
    };
  } finally {
    clearTimeout(timer);
  }
}
