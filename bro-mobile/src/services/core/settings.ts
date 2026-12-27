import * as SecureStore from "expo-secure-store";
import {
  DEFAULT_UI_THEME,
  normalizeUiTheme,
  type UiThemeId,
} from "../../constants/homeThemes";
import {
  DEFAULT_SURFACE_THEME,
  normalizeSurfaceTheme,
  type SurfaceThemeId,
} from "../../constants/surfaceThemes";
import { DEFAULT_CONVERSATION_RETENTION_HOURS } from "../session/sessions";
import type { LiveSendMode } from "../voice/speechCleaner";
import type { PairingStoreAdapter } from "./storage";

export { DEFAULT_CONVERSATION_RETENTION_HOURS };
export const MAX_CONVERSATION_RETENTION_HOURS = 8760;
export const SETTINGS_PROFILE_STORAGE_KEY = "brogrammer_user_settings";

export interface AppSettings {
  displayName: string;
  autoListen: boolean;
  spokenReadback: boolean;
  requireOfflineSpeech: boolean;
  liveSendMode: LiveSendMode;
  conversationRetentionHours: number;
  surfaceTheme: SurfaceThemeId;
  uiTheme: UiThemeId;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  displayName: "",
  autoListen: false,
  spokenReadback: true,
  requireOfflineSpeech: false,
  liveSendMode: "auto",
  conversationRetentionHours: DEFAULT_CONVERSATION_RETENTION_HOURS,
  surfaceTheme: DEFAULT_SURFACE_THEME,
  uiTheme: DEFAULT_UI_THEME,
};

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
  return {
    displayName: typeof input.displayName === "string" ? input.displayName.trim() : "",
    autoListen:
      typeof input.autoListen === "boolean"
        ? input.autoListen
        : DEFAULT_APP_SETTINGS.autoListen,
    spokenReadback:
      typeof input.spokenReadback === "boolean"
        ? input.spokenReadback
        : DEFAULT_APP_SETTINGS.spokenReadback,
    requireOfflineSpeech:
      typeof input.requireOfflineSpeech === "boolean"
        ? input.requireOfflineSpeech
        : DEFAULT_APP_SETTINGS.requireOfflineSpeech,
    liveSendMode: input.liveSendMode === "safe" ? "safe" : "auto",
    conversationRetentionHours: normalizeRetentionHours(input.conversationRetentionHours),
    surfaceTheme: normalizeSurfaceTheme(input.surfaceTheme),
    uiTheme: normalizeUiTheme(input.uiTheme),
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
    autoListen: typeof obj.autoListen === "boolean" ? obj.autoListen : undefined,
    spokenReadback: typeof obj.spokenReadback === "boolean" ? obj.spokenReadback : undefined,
    requireOfflineSpeech:
      typeof obj.requireOfflineSpeech === "boolean" ? obj.requireOfflineSpeech : undefined,
    liveSendMode:
      obj.liveSendMode === "safe" || obj.liveSendMode === "auto"
        ? obj.liveSendMode
        : undefined,
    conversationRetentionHours:
      typeof obj.conversationRetentionHours === "number"
        ? obj.conversationRetentionHours
        : undefined,
    surfaceTheme:
      typeof obj.surfaceTheme === "string" ? (obj.surfaceTheme as SurfaceThemeId) : undefined,
    uiTheme:
      typeof obj.uiTheme === "string" ? (obj.uiTheme as UiThemeId) : undefined,
  };
}

export async function loadSettings(
  adapter: PairingStoreAdapter = defaultSettingsAdapter,
): Promise<AppSettings> {
  const rawProfile = await adapter.getItemAsync(SETTINGS_PROFILE_STORAGE_KEY);
  const profile = rawProfile ? parseStoredProfile(rawProfile) : {};
  return normalizeSettings(profile);
}

export async function saveSettings(
  settings: Partial<AppSettings>,
  adapter: PairingStoreAdapter = defaultSettingsAdapter,
): Promise<AppSettings> {
  const normalized = normalizeSettings(settings);
  const serializedProfile = JSON.stringify({
    displayName: normalized.displayName,
    autoListen: normalized.autoListen,
    spokenReadback: normalized.spokenReadback,
    requireOfflineSpeech: normalized.requireOfflineSpeech,
    liveSendMode: normalized.liveSendMode,
    conversationRetentionHours: normalized.conversationRetentionHours,
    surfaceTheme: normalized.surfaceTheme,
    uiTheme: normalized.uiTheme,
  });
  await adapter.setItemAsync(SETTINGS_PROFILE_STORAGE_KEY, serializedProfile);
  return normalized;
}
