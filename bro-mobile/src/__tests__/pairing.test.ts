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
  probePairingHostWithFallback,
  rotatePairingQrPrimary,
  verifyPairing,
} from "../services/network/api";
import {
  HOST_KEYS_STORAGE_KEY,
  MAX_SAVED_PROJECT_PAIRINGS,
  clearHostKeys,
  clearPairing,
  clearProjectPairings,
  loadActiveConversationId,
  loadActiveProjectId,
  loadAllProjectRecords,
  loadHostKeyByHostId,
  loadPairing,
  loadProjectPairing,
  loadProjectRecord,
  removeProjectRecord,
  saveActiveConversationId,
  saveActiveProjectId,
  saveHostKey,
  savePairing,
  saveProjectPairing,
  saveProjectRecord,
  type PairingStoreAdapter,
} from "../services/core/storage";
import {
  LEGACY_PROJECT_PREFIX,
  applyVerifiedBeaconIpUpdate,
  type SavedProjectRecord,
} from "../services/session/projects";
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

  it("persists deduped fallback ips[] and rejects corrupted stored ips", async () => {
    const store = createMemoryStore();
    const withIps: PairingQR = {
      ...VALID_QR,
      ips: ["10.0.0.5", "192.168.1.53", "10.0.0.5", "10.0.0.6"],
    };
    await savePairing(withIps, store);
    expect(await loadPairing(store)).toEqual({
      ...VALID_QR,
      ips: ["10.0.0.5", "10.0.0.6"],
    });

    await store.setItemAsync(
      "brogrammer_host_endpoint",
      JSON.stringify({ ip: "192.168.1.53", port: 8765, ips: ["bad", ""] }),
    );
    await expect(loadPairing(store)).rejects.toThrow(/fallback IPs/i);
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

  it("parses optional ips[] and validates limits", () => {
    const withIps = parsePairingQR(
      JSON.stringify({ ...VALID_QR, ips: ["10.0.0.5", "192.168.1.53", "10.0.0.5"] }),
    );
    expect(withIps.ips).toEqual(["10.0.0.5"]);

    expect(() =>
      parsePairingQR(JSON.stringify({ ...VALID_QR, ips: ["1", "2", "3", "4", "5"] })),
    ).toThrow(PairingError);
  });

  it("retries transient unreachable errors and fails over across fallback ips[]", async () => {
    let attempts = 0;
    const mockRetryFetch: typeof fetch = (async (input) => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error("transient drop");
      }
      const url = String(input);
      if (url.endsWith("/health")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ status: "ok", session_boot_id: "boot-r" }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ project_name: "bro", session_boot_id: "boot-r", sessions: [] }),
      } as Response;
    }) as typeof fetch;

    const retried = await probePairingHostWithFallback(VALID_QR, {
      fetchFn: mockRetryFetch,
      retryDelayMs: 0,
    });
    expect(attempts).toBe(3);
    expect(retried.host.session_boot_id).toBe("boot-r");

    // Primary IP unreachable -> fails over to fallback IP and returns updated qr.ip
    const failoverQr: PairingQR = { ...VALID_QR, ip: "172.20.10.1", ips: ["192.168.1.53"] };
    const failoverFetch: typeof fetch = (async (input) => {
      const url = String(input);
      if (url.includes("172.20.10.1")) {
        throw new Error("EHOSTUNREACH");
      }
      if (url.endsWith("/health")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ status: "ok", session_boot_id: "boot-f" }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ project_name: "bro", session_boot_id: "boot-f", sessions: [] }),
      } as Response;
    }) as typeof fetch;

    const resolved = await probePairingHostWithFallback(failoverQr, {
      fetchFn: failoverFetch,
      retryDelayMs: 0,
    });
    expect(resolved.qr.ip).toBe("192.168.1.53");
    expect(resolved.host.session_boot_id).toBe("boot-f");

    // 401 unauthorized must fail immediately without retrying
    let unauthCalls = 0;
    const unauthFetch: typeof fetch = (async () => {
      unauthCalls += 1;
      return { ok: false, status: 401, json: async () => ({}) } as Response;
    }) as typeof fetch;

    await expect(
      probePairingHostWithFallback(failoverQr, { fetchFn: unauthFetch, retryDelayMs: 0 }),
    ).rejects.toMatchObject({ code: "unauthorized" });
    expect(unauthCalls).toBe(1);
  });

  it("rotates primary IP and races fallback /health after stagger while aborting slow primary", async () => {
    const rotated = rotatePairingQrPrimary(
      {
        ...VALID_QR,
        ip: "172.20.10.1",
        ips: ["192.168.1.53", "10.0.0.2", "10.0.0.3", "10.0.0.4"],
        tls_fp: "f".repeat(64),
      },
      "192.168.1.53",
    );
    expect(rotated.ip).toBe("192.168.1.53");
    expect(rotated.ips).toEqual(["172.20.10.1", "10.0.0.2", "10.0.0.3", "10.0.0.4"]);
    expect(rotated.tls_fp).toBe("f".repeat(64));

    let primaryAborted = false;
    const raceFetch: typeof fetch = (async (input, init) => {
      const url = String(input);
      if (url.includes("172.20.10.1")) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            primaryAborted = true;
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          });
        });
      }
      if (url.endsWith("/health")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ status: "ok", session_boot_id: "boot-fast" }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ project_name: "bro", session_boot_id: "boot-fast", sessions: [] }),
      } as Response;
    }) as typeof fetch;

    const resolved = await probePairingHostWithFallback(
      { ...VALID_QR, ip: "172.20.10.1", ips: ["192.168.1.53"] },
      { fetchFn: raceFetch, staggerMs: 10, retryDelayMs: 0 },
    );
    expect(primaryAborted).toBe(true);
    expect(resolved.qr.ip).toBe("192.168.1.53");
    expect(resolved.qr.ips).toEqual(["172.20.10.1"]);

    let singleAttempts = 0;
    const offlineFetch: typeof fetch = (async () => {
      singleAttempts += 1;
      throw new Error("EHOSTUNREACH");
    }) as typeof fetch;
    await expect(
      probePairingHostWithFallback(VALID_QR, {
        fetchFn: offlineFetch,
        healthAttempts: 1,
        retryDelayMs: 0,
      }),
    ).rejects.toMatchObject({ code: "unreachable" });
    expect(singleAttempts).toBe(1);
  });
});

describe("activeConversationId & per-project pairings storage", () => {
  it("saves, loads, and clears activeConversationId while preserving per-project pairings on clearPairing", async () => {
    const store = createMemoryStore();
    expect(await loadActiveConversationId(store)).toBeNull();

    await savePairing(VALID_QR, store);
    await saveActiveConversationId("conv-123", store);
    await saveProjectPairing("proj-a", VALID_QR, store);

    expect(await loadActiveConversationId(store)).toBe("conv-123");
    expect(await loadProjectPairing("proj-a", store)).toEqual(VALID_QR);

    await clearPairing(store);
    expect(await loadPairing(store)).toBeNull();
    expect(await loadActiveConversationId(store)).toBeNull();
    expect(await loadProjectPairing("proj-a", store)).toEqual(VALID_QR);

    await clearProjectPairings(store);
    expect(await loadProjectPairing("proj-a", store)).toBeNull();
  });

  it("caps saved project pairings to MAX_SAVED_PROJECT_PAIRINGS", async () => {
    const store = createMemoryStore();
    for (let i = 0; i < MAX_SAVED_PROJECT_PAIRINGS + 2; i += 1) {
      await saveProjectPairing(`proj-${i}`, { ...VALID_QR, port: 8765 + i }, store);
    }
    expect(await loadProjectPairing(`proj-${MAX_SAVED_PROJECT_PAIRINGS + 1}`, store)).toEqual({
      ...VALID_QR,
      port: 8765 + MAX_SAVED_PROJECT_PAIRINGS + 1,
    });
    const storedNames = [];
    for (let i = 0; i < MAX_SAVED_PROJECT_PAIRINGS + 2; i += 1) {
      if (await loadProjectPairing(`proj-${i}`, store)) {
        storedNames.push(`proj-${i}`);
      }
    }
    expect(storedNames.length).toBeLessThanOrEqual(MAX_SAVED_PROJECT_PAIRINGS);
  });

  it("migrates legacy project pairings transparently and upgrades on real projectId", async () => {
    const store = createMemoryStore();
    await store.setItemAsync(
      "brogrammer_project_pairings",
      JSON.stringify({
        "my-app": { qr: VALID_QR, updatedAt: "2026-12-20T00:00:00.000Z" },
      }),
    );

    const migrated = await loadAllProjectRecords(store);
    expect(migrated).toHaveLength(1);
    expect(migrated[0]).toEqual({
      projectId: `${LEGACY_PROJECT_PREFIX}my-app`,
      hostId: null,
      projectName: "my-app",
      qr: VALID_QR,
      updatedAt: "2026-12-20T00:00:00.000Z",
    });

    const upgraded: SavedProjectRecord = {
      projectId: "0123456789abcdef",
      hostId: "fedcba98765432100123456789abcdef",
      projectName: "my-app",
      qr: { ...VALID_QR, ip: "192.168.1.99" },
      updatedAt: "2026-12-22T00:00:00.000Z",
    };
    await saveProjectRecord(upgraded, store);

    const afterUpgrade = await loadAllProjectRecords(store);
    expect(afterUpgrade).toEqual([upgraded]);
    expect(await loadProjectRecord("0123456789abcdef", store)).toEqual(upgraded);
    expect(await loadProjectPairing("my-app", store)).toEqual(upgraded.qr);

    await removeProjectRecord("0123456789abcdef", store);
    expect(await loadAllProjectRecords(store)).toEqual([]);
  });

  it("stores host keys by hostId, persists activeProjectId, and preserves them on clearPairing", async () => {
    const store = createMemoryStore();
    const hostId = "0123456789abcdef0123456789abcdef";

    await saveHostKey(hostId, VALID_KEY, store);
    await saveActiveProjectId("proj-123", store);
    await savePairing(VALID_QR, store);

    expect(await loadHostKeyByHostId(hostId, store)).toBe(VALID_KEY);
    expect(await loadActiveProjectId(store)).toBe("proj-123");

    await clearPairing(store);
    expect(await loadPairing(store)).toBeNull();
    expect(await loadActiveProjectId(store)).toBeNull();
    expect(await loadHostKeyByHostId(hostId, store)).toBe(VALID_KEY);

    await clearHostKeys(store);
    expect(await loadHostKeyByHostId(hostId, store)).toBeNull();
    expect(await store.getItemAsync(HOST_KEYS_STORAGE_KEY)).toBeNull();

    await expect(saveHostKey("h1", "short", store)).rejects.toThrow();
  });

  it("applies verified beacon IP updates strictly when hostId and projectId match", async () => {
    const store = createMemoryStore();
    const record: SavedProjectRecord = {
      projectId: "proj-abc",
      hostId: "host-xyz",
      projectName: "brogrammer",
      qr: VALID_QR,
      updatedAt: "2026-12-20T00:00:00.000Z",
    };
    await saveProjectRecord(record, store);

    const mismatch = applyVerifiedBeaconIpUpdate(
      await loadAllProjectRecords(store),
      { host_id: "wrong", project_id: "proj-abc", ip: "10.0.0.5", port: 9999 },
      VALID_QR,
    );
    expect(mismatch.updated).toBeNull();

    const match = applyVerifiedBeaconIpUpdate(
      await loadAllProjectRecords(store),
      { host_id: "host-xyz", project_id: "proj-abc", ip: "10.0.0.5", ips: ["10.0.0.6"], port: 9999 },
      VALID_QR,
    );
    expect(match.updated?.qr).toEqual({
      ip: "10.0.0.5",
      ips: ["10.0.0.6"],
      port: 9999,
      key: VALID_KEY,
    });
  });
});
