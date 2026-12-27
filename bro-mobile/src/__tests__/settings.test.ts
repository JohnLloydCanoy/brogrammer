jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_CONVERSATION_RETENTION_HOURS,
  MAX_CONVERSATION_RETENTION_HOURS,
  SETTINGS_PROFILE_STORAGE_KEY,
  loadSettings,
  normalizeRetentionHours,
  parseRetentionHoursInput,
  saveSettings,
} from "../services/core/settings";
import { clearPairing, loadPairing, savePairing, type PairingStoreAdapter } from "../services/core/storage";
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

describe("storage and settings persistence", () => {
  it("defaults autoListen to false, requireOfflineSpeech to false, and spokenReadback to true", () => {
    expect(DEFAULT_APP_SETTINGS.autoListen).toBe(false);
    expect(DEFAULT_APP_SETTINGS.spokenReadback).toBe(true);
    expect(DEFAULT_APP_SETTINGS.requireOfflineSpeech).toBe(false);
    expect(DEFAULT_APP_SETTINGS.liveSendMode).toBe("auto");
    expect(DEFAULT_APP_SETTINGS.conversationRetentionHours).toBe(
      DEFAULT_CONVERSATION_RETENTION_HOURS,
    );
    expect(DEFAULT_APP_SETTINGS.surfaceTheme).toBe("forest");
    expect(DEFAULT_APP_SETTINGS.uiTheme).toBe("inkGrid");
  });

  it("roundtrips clean settings and ignores legacy Gemini fields on load", async () => {
    const { store, data } = createMemoryStore();
    await expect(loadSettings(store)).resolves.toEqual(DEFAULT_APP_SETTINGS);

    // Simulate an existing v0.3.0 profile with legacy Gemini fields.
    data.set(
      SETTINGS_PROFILE_STORAGE_KEY,
      JSON.stringify({
        displayName: "  Alex  ",
        autoListen: true,
        spokenReadback: false,
        conversationRetentionHours: 48,
        geminiModelId: "gemini-3.5-flash-lite",
        autoReviseBeforeSend: true,
        liveSendMode: "bogus",
        surfaceTheme: "invalid-theme",
        uiTheme: "invalid-ui-theme",
      }),
    );

    await expect(loadSettings(store)).resolves.toEqual({
      displayName: "Alex",
      autoListen: true,
      spokenReadback: false,
      requireOfflineSpeech: false,
      liveSendMode: "auto",
      conversationRetentionHours: 48,
      surfaceTheme: "forest",
      uiTheme: "inkGrid",
    });

    await saveSettings(
      {
        displayName: "Sam",
        autoListen: false,
        spokenReadback: true,
        requireOfflineSpeech: true,
        liveSendMode: "safe",
        conversationRetentionHours: 72,
        surfaceTheme: "navy",
        uiTheme: "kongGrid",
      },
      store,
    );
    const storedJson = JSON.parse(data.get(SETTINGS_PROFILE_STORAGE_KEY) ?? "{}") as Record<
      string,
      unknown
    >;
    expect(Object.keys(storedJson).sort()).toEqual([
      "autoListen",
      "conversationRetentionHours",
      "displayName",
      "liveSendMode",
      "requireOfflineSpeech",
      "spokenReadback",
      "surfaceTheme",
      "uiTheme",
    ]);
    expect(storedJson.liveSendMode).toBe("safe");
    expect(storedJson.requireOfflineSpeech).toBe(true);
    expect(storedJson.surfaceTheme).toBe("navy");
    expect(storedJson.uiTheme).toBe("kongGrid");
  });

  it("normalizes and validates conversation retention hours", () => {
    expect(normalizeRetentionHours(-5)).toBe(DEFAULT_CONVERSATION_RETENTION_HOURS);
    expect(normalizeRetentionHours(0)).toBe(0);
    expect(normalizeRetentionHours(99999)).toBe(MAX_CONVERSATION_RETENTION_HOURS);

    expect(parseRetentionHoursInput("0")).toEqual({ ok: true, hours: 0 });
    expect(parseRetentionHoursInput("24")).toEqual({ ok: true, hours: 24 });
    expect(parseRetentionHoursInput("abc").ok).toBe(false);
    expect(parseRetentionHoursInput("9000").ok).toBe(false);
  });

  it("saves, loads, and clears pairing credentials", async () => {
    const { store } = createMemoryStore();
    const qr: PairingQR = { ip: "192.168.1.50", port: 8765, key: "secret-key" };

    await savePairing(qr, store);
    await expect(loadPairing(store)).resolves.toEqual(qr);

    await clearPairing(store);
    await expect(loadPairing(store)).resolves.toBeNull();
  });
});
