jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import {
  PairingError,
  fetchHealth,
  fetchModels,
  fetchSessions,
  fetchUsage,
  pairWithHost,
  parsePairingQR,
  probePairingHost,
  verifyPairing,
} from "../services/api";
import { clearPairing, loadPairing, savePairing, type PairingStoreAdapter } from "../services/storage";
import type { PairingQR } from "../types/protocol";

const VALID_KEY = "a".repeat(64);
const VALID_QR: PairingQR = { ip: "192.168.1.53", port: 8765, key: VALID_KEY };

function createMemoryStore(): PairingStoreAdapter {
  const data = new Map<string, string>();
  return {
    getItemAsync: async (k) => data.get(k) ?? null,
    setItemAsync: async (k, v) => {
      data.set(k, v);
    },
    deleteItemAsync: async (k) => {
      data.delete(k);
    },
  };
}

describe("parsePairingQR", () => {
  it("parses valid PairingQR JSON", () => {
    expect(parsePairingQR(JSON.stringify(VALID_QR))).toEqual(VALID_QR);
  });

  it("rejects malformed JSON, invalid ports, short keys, and extra fields", () => {
    expect(() => parsePairingQR("{bad")).toThrow(PairingError);
    expect(() => parsePairingQR(JSON.stringify({ ...VALID_QR, port: 70000 }))).toThrow(PairingError);
    expect(() => parsePairingQR(JSON.stringify({ ...VALID_QR, key: "short" }))).toThrow(PairingError);
    expect(() => parsePairingQR(JSON.stringify({ ...VALID_QR, extra: 1 }))).toThrow(PairingError);
  });
});

describe("storage roundtrip", () => {
  it("saves, loads, and clears pairing credentials cleanly", async () => {
    const store = createMemoryStore();
    expect(await loadPairing(store)).toBeNull();
    await savePairing(VALID_QR, store);
    expect(await loadPairing(store)).toEqual(VALID_QR);
    await clearPairing(store);
    expect(await loadPairing(store)).toBeNull();
  });
});

describe("pairWithHost REST flow", () => {
  it("calls /health then /pair/verify with Bearer header and saves credentials", async () => {
    const calls: Array<{ url: string; method?: string; auth?: string }> = [];
    const mockFetch: typeof fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url, method: init?.method, auth: headers.Authorization });

      if (url.endsWith("/health")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ status: "ok", session_boot_id: "boot-1" }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          project_name: "brogrammer",
          session_boot_id: "boot-1",
          sessions: [],
        }),
      } as Response;
    }) as typeof fetch;

    const store = createMemoryStore();
    const verified = await pairWithHost(VALID_QR, { fetchFn: mockFetch, storage: store });

    expect(verified.project_name).toBe("brogrammer");
    expect(calls).toEqual([
      {
        url: "http://192.168.1.53:8765/health",
        method: "GET",
        auth: `Bearer ${VALID_KEY}`,
      },
      {
        url: "http://192.168.1.53:8765/pair/verify",
        method: "POST",
        auth: `Bearer ${VALID_KEY}`,
      },
    ]);
    expect(calls.every((c) => !c.url.includes("key="))).toBe(true);
    expect(await loadPairing(store)).toEqual(VALID_QR);
  });

  it("throws unauthorized error on 401 and does not save credentials", async () => {
    const mockFetch: typeof fetch = (async () =>
      ({ ok: false, status: 401, json: async () => ({}) }) as Response) as typeof fetch;

    await expect(verifyPairing(VALID_QR, 1000, mockFetch)).rejects.toMatchObject({
      code: "unauthorized",
    });
  });

  it("throws Wi-Fi / Firewall hint when /health times out or fails", async () => {
    const mockFetch: typeof fetch = (async () => {
      throw new Error("Network request failed");
    }) as typeof fetch;

    await expect(fetchHealth(VALID_QR, 500, mockFetch)).rejects.toMatchObject({
      code: "unreachable",
      message: expect.stringContaining("Check same Wi-Fi / Firewall"),
    });
  });

  it("fetches /models (with optional refresh=true) and /usage endpoints with Bearer auth", async () => {
    const requestedUrls: string[] = [];
    const mockFetch: typeof fetch = (async (input, init) => {
      const url = String(input);
      requestedUrls.push(url);
      expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${VALID_KEY}`);
      if (url.includes("/models")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            fetched_at: "2026-12-11T03:00:00Z",
            models: [{ id: "gemini-4-neon-high", display_name: "Gemini 4 Neon (High)" }],
          }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          fetched_at: "2026-12-11T03:00:00Z",
          buckets: [
            {
              group: "Gemini Models",
              five_hour: { remaining_percent: 48, reset_at: "2026-12-11T04:36:37Z" },
              weekly: { remaining_percent: 49, reset_at: "2026-12-13T08:14:22Z" },
            },
          ],
        }),
      } as Response;
    }) as typeof fetch;

    const models = await fetchModels(VALID_QR, { refresh: true, fetchFn: mockFetch });
    expect(models.models).toHaveLength(1);
    const usage = await fetchUsage(VALID_QR, 5000, mockFetch);
    expect(usage.buckets[0].five_hour?.remaining_percent).toBe(48);
    expect(requestedUrls).toEqual([
      "http://192.168.1.53:8765/models?refresh=true",
      "http://192.168.1.53:8765/usage",
    ]);
  });

  it("forwards optional max_age_hours on /pair/verify and /sessions and rejects invalid values", async () => {
    const urls: string[] = [];
    const mockFetch: typeof fetch = (async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.endsWith("/health")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ status: "ok", session_boot_id: "boot-1" }),
        } as Response;
      }
      if (url.includes("/pair/verify")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            project_name: "brogrammer",
            session_boot_id: "boot-1",
            sessions: [],
          }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ sessions: [] }),
      } as Response;
    }) as typeof fetch;

    const store = createMemoryStore();
    await verifyPairing(VALID_QR, 3000, mockFetch, 24);
    await fetchSessions(VALID_QR, 3000, mockFetch, 0);
    await probePairingHost(VALID_QR, { fetchFn: mockFetch, maxAgeHours: 12 });
    await pairWithHost(VALID_QR, { fetchFn: mockFetch, storage: store, maxAgeHours: 48 });

    expect(urls).toEqual([
      "http://192.168.1.53:8765/pair/verify?max_age_hours=24",
      "http://192.168.1.53:8765/sessions?max_age_hours=0",
      "http://192.168.1.53:8765/health",
      "http://192.168.1.53:8765/pair/verify?max_age_hours=12",
      "http://192.168.1.53:8765/health",
      "http://192.168.1.53:8765/pair/verify?max_age_hours=48",
    ]);

    await expect(async () => verifyPairing(VALID_QR, 3000, mockFetch, -1)).rejects.toThrow(
      RangeError,
    );
    await expect(async () => fetchSessions(VALID_QR, 3000, mockFetch, Number.NaN)).rejects.toThrow(
      RangeError,
    );
  });
});
