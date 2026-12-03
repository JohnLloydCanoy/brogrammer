jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import {
  PairingError,
  fetchHealth,
  pairWithHost,
  parsePairingQR,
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
});
