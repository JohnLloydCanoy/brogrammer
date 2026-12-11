jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_CONVERSATION_RETENTION_HOURS,
  DEFAULT_GEMINI_FALLBACK_MODEL_ID,
  DEFAULT_GEMINI_MODEL_ID,
  GEMINI_API_KEY_STORAGE_KEY,
  GEMINI_BACKUP_API_KEY_STORAGE_KEY,
  MAX_CONVERSATION_RETENTION_HOURS,
  clearGeminiApiKey,
  clearGeminiBackupApiKey,
  hasConfiguredGeminiKey,
  loadSettings,
  normalizeRetentionHours,
  parseRetentionHoursInput,
  saveSettings,
  testGeminiApiKey,
} from "../services/settings";
import { clearPairing, loadPairing, savePairing, type PairingStoreAdapter } from "../services/storage";
import type { PairingQR } from "../types/protocol";

function createMemoryStore(): { store: PairingStoreAdapter; data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    store: {
      getItemAsync: async (k) => data.get(k) ?? null,
      setItemAsync: async (k, v) => {
        data.set(k, v);
      },
      deleteItemAsync: async (k) => {
        data.delete(k);
      },
    },
  };
}

describe("settings storage and isolation", () => {
  it("returns default settings when nothing is stored", async () => {
    const { store } = createMemoryStore();
    expect(await loadSettings(store)).toEqual(DEFAULT_APP_SETTINGS);
    expect(DEFAULT_GEMINI_MODEL_ID).toBe("gemini-3.5-flash-lite");
    expect(DEFAULT_GEMINI_FALLBACK_MODEL_ID).toBe("gemini-2.5-flash-lite");
  });

  it("saves, normalizes, and loads settings and deletes empty API keys", async () => {
    const { store, data } = createMemoryStore();
    const saved = await saveSettings(
      {
        displayName: "  Alex  ",
        geminiApiKey: "  AIzaTestKey123  ",
        geminiBackupApiKey: "  AIzaBackupKey456  ",
        geminiModelId: "   ",
        geminiFallbackModelId: "   ",
        autoListen: false,
        spokenReadback: true,
        autoReviseBeforeSend: false,
      },
      store,
    );

    expect(saved).toEqual({
      displayName: "Alex",
      geminiApiKey: "AIzaTestKey123",
      geminiBackupApiKey: "AIzaBackupKey456",
      geminiModelId: "gemini-3.5-flash-lite",
      geminiFallbackModelId: "gemini-2.5-flash-lite",
      autoListen: false,
      spokenReadback: true,
      autoReviseBeforeSend: false,
      conversationRetentionHours: 24,
    });
    expect(await loadSettings(store)).toEqual(saved);
    expect(data.get(GEMINI_API_KEY_STORAGE_KEY)).toBe("AIzaTestKey123");
    expect(data.get(GEMINI_BACKUP_API_KEY_STORAGE_KEY)).toBe("AIzaBackupKey456");

    await saveSettings({ ...saved, geminiApiKey: "   ", geminiBackupApiKey: "" }, store);
    expect(data.has(GEMINI_API_KEY_STORAGE_KEY)).toBe(false);
    expect(data.has(GEMINI_BACKUP_API_KEY_STORAGE_KEY)).toBe(false);
    expect((await loadSettings(store)).geminiApiKey).toBe("");
    expect((await loadSettings(store)).geminiBackupApiKey).toBe("");
  });

  it("defaults autoReviseBeforeSend and fallback model when loading legacy stored profiles", async () => {
    const { store } = createMemoryStore();
    await store.setItemAsync(
      "brogrammer_user_settings",
      JSON.stringify({
        displayName: "Legacy",
        geminiModelId: "gemini-3.5-flash-lite",
        autoListen: false,
        spokenReadback: true,
      }),
    );

    expect(await loadSettings(store)).toEqual({
      displayName: "Legacy",
      geminiApiKey: "",
      geminiBackupApiKey: "",
      geminiModelId: "gemini-3.5-flash-lite",
      geminiFallbackModelId: "gemini-2.5-flash-lite",
      autoListen: false,
      spokenReadback: true,
      autoReviseBeforeSend: true,
      conversationRetentionHours: 24,
    });
  });

  it("throws explicitly when stored settings JSON is corrupted", async () => {
    const { store } = createMemoryStore();
    await store.setItemAsync("brogrammer_user_settings", "[]");
    await expect(loadSettings(store)).rejects.toThrow("Stored user settings are corrupted.");
  });

  it("clears primary or backup Gemini API key independently while preserving profile", async () => {
    const { store } = createMemoryStore();
    await saveSettings(
      {
        displayName: "Sam",
        geminiApiKey: "AIzaSecret999",
        geminiBackupApiKey: "AIzaBackup777",
        geminiModelId: "gemini-2.5-flash-lite",
        geminiFallbackModelId: "gemini-2.0-flash-lite",
        autoListen: false,
        spokenReadback: false,
      },
      store,
    );

    await clearGeminiApiKey(store);
    expect(await loadSettings(store)).toEqual({
      displayName: "Sam",
      geminiApiKey: "",
      geminiBackupApiKey: "AIzaBackup777",
      geminiModelId: "gemini-2.5-flash-lite",
      geminiFallbackModelId: "gemini-2.0-flash-lite",
      autoListen: false,
      spokenReadback: false,
      autoReviseBeforeSend: true,
      conversationRetentionHours: 24,
    });
    expect(hasConfiguredGeminiKey(await loadSettings(store))).toBe(true);

    await clearGeminiBackupApiKey(store);
    expect(hasConfiguredGeminiKey(await loadSettings(store))).toBe(false);
  });

  it("preserves all settings and backup key across clearPairing()", async () => {
    const { store } = createMemoryStore();
    const qr: PairingQR = { ip: "192.168.1.53", port: 8765, key: "a".repeat(64) };
    const userSettings = {
      displayName: "Jordan",
      geminiApiKey: "AIzaKeepMeAcrossUnpair",
      geminiBackupApiKey: "AIzaBackupAcrossUnpair",
      geminiModelId: "gemini-3.5-flash-lite",
      geminiFallbackModelId: "gemini-2.5-flash-lite",
      autoListen: true,
      spokenReadback: false,
      autoReviseBeforeSend: false,
      conversationRetentionHours: 48,
    };

    await savePairing(qr, store);
    await saveSettings(userSettings, store);
    await clearPairing(store);

    expect(await loadPairing(store)).toBeNull();
    expect(await loadSettings(store)).toEqual(userSettings);
  });

  it("normalizes, saves, and loads conversationRetentionHours with 24h default and 0=off", async () => {
    expect(DEFAULT_CONVERSATION_RETENTION_HOURS).toBe(24);
    expect(normalizeRetentionHours(0)).toBe(0);
    expect(normalizeRetentionHours(0.4)).toBe(1);
    expect(normalizeRetentionHours(2.6)).toBe(3);
    expect(normalizeRetentionHours(99_999)).toBe(MAX_CONVERSATION_RETENTION_HOURS);
    expect(normalizeRetentionHours(-5)).toBe(24);
    expect(normalizeRetentionHours(Number.NaN)).toBe(24);
    expect(normalizeRetentionHours(Number.POSITIVE_INFINITY)).toBe(24);

    const { store } = createMemoryStore();
    const savedZero = await saveSettings({ conversationRetentionHours: 0 }, store);
    expect(savedZero.conversationRetentionHours).toBe(0);
    expect((await loadSettings(store)).conversationRetentionHours).toBe(0);

    const savedCustom = await saveSettings({ conversationRetentionHours: 72 }, store);
    expect(savedCustom.conversationRetentionHours).toBe(72);
    expect((await loadSettings(store)).conversationRetentionHours).toBe(72);

    expect(parseRetentionHoursInput("0")).toEqual({ ok: true, hours: 0 });
    expect(parseRetentionHoursInput(" 24 ")).toEqual({ ok: true, hours: 24 });
    expect(parseRetentionHoursInput("72")).toEqual({ ok: true, hours: 72 });
    expect(parseRetentionHoursInput("").ok).toBe(false);
    expect(parseRetentionHoursInput("-5").ok).toBe(false);
    expect(parseRetentionHoursInput("1.5").ok).toBe(false);
    expect(parseRetentionHoursInput("abc").ok).toBe(false);
    expect(parseRetentionHoursInput("99999").ok).toBe(false);
  });
});

describe("testGeminiApiKey", () => {
  it("rejects empty API keys without making a network request", async () => {
    const fetchFn = jest.fn();
    const res = await testGeminiApiKey("   ", DEFAULT_GEMINI_MODEL_ID, {
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(res).toEqual({ ok: false, message: "Enter a Gemini API key first." });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("verifies valid key using x-goog-api-key header without leaking key in URL", async () => {
    const calls: Array<{ url: string; method?: string; keyHeader?: string }> = [];
    const mockFetch: typeof fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url, method: init?.method, keyHeader: headers["x-goog-api-key"] });
      return { ok: true, status: 200 } as Response;
    }) as typeof fetch;

    const res = await testGeminiApiKey("  AIzaValidKey  ", "gemini-3.5-flash-lite", {
      fetchFn: mockFetch,
    });
    expect(res).toEqual({
      ok: true,
      status: 200,
      message: "Connected to gemini-3.5-flash-lite.",
    });
    expect(calls).toEqual([
      {
        url: "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite",
        method: "GET",
        keyHeader: "AIzaValidKey",
      },
    ]);
    expect(calls[0].url).not.toContain("AIzaValidKey");
  });

  it("maps 401/403, 404, 429, and network errors without leaking the API key", async () => {
    const secretKey = "AIzaNeverLeakThisSecret";

    const unauth = await testGeminiApiKey(secretKey, "gemini-3.5-flash-lite", {
      fetchFn: (async () => ({ ok: false, status: 403 }) as Response) as typeof fetch,
    });
    expect(unauth.ok).toBe(false);
    expect(unauth.status).toBe(403);
    expect(unauth.message).not.toContain(secretKey);

    const notFound = await testGeminiApiKey(secretKey, "gemini-missing", {
      fetchFn: (async () => ({ ok: false, status: 404 }) as Response) as typeof fetch,
    });
    expect(notFound.ok).toBe(false);
    expect(notFound.status).toBe(404);
    expect(notFound.message).toContain("gemini-missing");
    expect(notFound.message).not.toContain(secretKey);

    const rateLimited = await testGeminiApiKey(secretKey, "gemini-3.5-flash-lite", {
      fetchFn: (async () => ({ ok: false, status: 429 }) as Response) as typeof fetch,
    });
    expect(rateLimited.ok).toBe(false);
    expect(rateLimited.status).toBe(429);

    const networkErr = await testGeminiApiKey(secretKey, "gemini-3.5-flash-lite", {
      fetchFn: (async () => {
        throw new Error("Network request failed");
      }) as typeof fetch,
    });
    expect(networkErr.ok).toBe(false);
    expect(networkErr.message).toContain("internet connection");
    expect(networkErr.message).not.toContain(secretKey);
  });
});
