jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import {
  DISCOVERY_REQUEST_MAGIC,
  DISCOVERY_UDP_PORT,
  computeBeaconAuthTag,
  createLanDiscoveryClient,
  findVerifiedBeaconProjectUpdates,
  isDiscoveryAvailable,
  isPrivateLanIp,
  parseDiscoveryBeacon,
  verifyBeaconHmac,
  type LanDiscoverySocket,
} from "../services/network/discovery";
import { PairingError, exchangePairingPin, fetchTerminals } from "../services/network/api";
import type { SavedProjectRecord } from "../services/session/projects";
import type { DiscoveryBeacon } from "../types/protocol";

const TEST_KEY = "a".repeat(64);
const PYTHON_VECTOR_TAG = "0785600c7b784dea343be4e0f434ef112bdb59ee2325feac6b1570ace7cb2c8b";

function makeBeacon(overrides: Partial<DiscoveryBeacon> = {}): DiscoveryBeacon {
  const base: Omit<DiscoveryBeacon, "auth_tag"> = {
    v: 1,
    app: "brogrammer",
    host_id: "host-123",
    host_name: "DevLaptop",
    project_id: "proj-456",
    project_name: "brogrammer",
    ip: "192.168.1.42",
    port: 8765,
    session_boot_id: "boot-789",
    ts: 1766400000,
    ...overrides,
  };
  return {
    ...base,
    auth_tag: overrides.auth_tag ?? computeBeaconAuthTag(base, TEST_KEY),
  };
}

class FakeUdpSocket implements LanDiscoverySocket {
  handlers: Record<string, Array<(...args: unknown[]) => void>> = {};
  sent: Array<{ msg: string; port: number; address: string }> = [];
  closed = false;

  bind(_port: number, _address?: string, callback?: (err?: unknown) => void): void {
    callback?.();
  }

  setBroadcast(_flag: boolean): void {}

  on(event: "message" | "error", handler: (...args: any[]) => void): void {
    this.handlers[event] = this.handlers[event] ?? [];
    this.handlers[event].push(handler);
  }

  emitMessage(payload: string | Uint8Array): void {
    for (const handler of this.handlers.message ?? []) {
      handler(payload);
    }
  }

  send(
    msg: string,
    _offset: number,
    _length: number,
    port: number,
    address: string,
    callback?: (err?: unknown) => void,
  ): void {
    this.sent.push({ msg, port, address });
    callback?.();
  }

  close(callback?: () => void): void {
    this.closed = true;
    callback?.();
  }
}

describe("LAN discovery beacon crypto and validation", () => {
  it("matches Python sign_beacon_hmac output on the shared test vector", () => {
    const beacon = makeBeacon({ auth_tag: "" });
    const tag = computeBeaconAuthTag(beacon, TEST_KEY);
    expect(tag).toBe(PYTHON_VECTOR_TAG);
  });

  it("validates strict RFC1918 private IPs", () => {
    expect(isPrivateLanIp("10.0.0.1")).toBe(true);
    expect(isPrivateLanIp("172.16.0.1")).toBe(true);
    expect(isPrivateLanIp("172.31.255.254")).toBe(true);
    expect(isPrivateLanIp("192.168.1.42")).toBe(true);
    expect(isPrivateLanIp("172.15.0.1")).toBe(false);
    expect(isPrivateLanIp("172.32.0.1")).toBe(false);
    expect(isPrivateLanIp("100.64.0.1")).toBe(false);
    expect(isPrivateLanIp("127.0.0.1")).toBe(false);
    expect(isPrivateLanIp("8.8.8.8")).toBe(false);
    expect(isPrivateLanIp("192.168.01.1")).toBe(false);
    expect(isPrivateLanIp("192.168.1.999")).toBe(false);
  });

  it("parses valid beacons and rejects secret keys, pins, unknown fields, and public IPs", () => {
    const valid = makeBeacon({ ips: ["192.168.1.42", "10.0.0.5"] });
    const parsed = parseDiscoveryBeacon(JSON.stringify(valid));
    expect(parsed).toEqual({ ...valid, ips: ["10.0.0.5"] });

    expect(parseDiscoveryBeacon("not-json")).toBeNull();
    expect(parseDiscoveryBeacon(JSON.stringify({ ...valid, key: "secret" }))).toBeNull();
    expect(parseDiscoveryBeacon(JSON.stringify({ ...valid, pin: "123456" }))).toBeNull();
    expect(parseDiscoveryBeacon(JSON.stringify({ ...valid, extra: true }))).toBeNull();
    expect(parseDiscoveryBeacon(JSON.stringify({ ...valid, ip: "8.8.8.8" }))).toBeNull();
    expect(parseDiscoveryBeacon(JSON.stringify({ ...valid, port: 0 }))).toBeNull();
    expect(parseDiscoveryBeacon(JSON.stringify({ ...valid, v: 2 }))).toBeNull();
  });

  it("verifies HMAC tag and enforces timestamp skew window", () => {
    const beacon = makeBeacon({ ts: 1766400000 });
    expect(verifyBeaconHmac(beacon, TEST_KEY, 1766400000)).toBe(true);
    expect(verifyBeaconHmac(beacon, TEST_KEY, 1766400030)).toBe(true);
    expect(verifyBeaconHmac(beacon, TEST_KEY, 1766400031)).toBe(false);
    expect(verifyBeaconHmac(beacon, TEST_KEY, 1766399969)).toBe(false);
    expect(verifyBeaconHmac(beacon, "b".repeat(64), 1766400000)).toBe(false);
    expect(verifyBeaconHmac({ ...beacon, ip: "192.168.1.99" }, TEST_KEY, 1766400000)).toBe(false);
  });

  it("returns false cleanly when native UDP module is unavailable in Jest", () => {
    expect(isDiscoveryAvailable()).toBe(false);
    const client = createLanDiscoveryClient({ onBeacons: () => {} });
    expect(client.start()).toBe(false);
    client.stop();
  });

  it("deduplicates beacons by project_id:session_boot_id, probes, and expires stale entries", () => {
    let now = 1000;
    const snapshots: DiscoveryBeacon[][] = [];
    const sock = new FakeUdpSocket();
    const client = createLanDiscoveryClient({
      staleMs: 5000,
      pruneIntervalMs: 60_000,
      nowMs: () => now,
      socketFactory: () => sock,
      onBeacons: (list) => snapshots.push(list),
    });

    expect(client.start()).toBe(true);
    expect(sock.sent).toEqual([
      { msg: DISCOVERY_REQUEST_MAGIC, port: DISCOVERY_UDP_PORT, address: "255.255.255.255" },
    ]);

    const b1 = makeBeacon({ ip: "192.168.1.42" });
    const b1Updated = makeBeacon({ ip: "192.168.1.50" });
    sock.emitMessage(JSON.stringify(b1));
    now = 3000;
    sock.emitMessage(Uint8Array.from(JSON.stringify(b1Updated), (ch) => ch.charCodeAt(0)));
    expect(snapshots[snapshots.length - 1]).toHaveLength(1);
    expect(snapshots[snapshots.length - 1][0].ip).toBe("192.168.1.50");

    // Advance past stale window relative to b1Updated (3000 + 5000 = 8000) and emit another host.
    now = 9000;
    const b2 = makeBeacon({ project_id: "proj-999", session_boot_id: "boot-999", ip: "10.0.0.2" });
    sock.emitMessage(JSON.stringify(b2));
    expect(snapshots[snapshots.length - 1].map((b) => b.project_id)).toEqual(["proj-999"]);

    client.stop();
    expect(sock.closed).toBe(true);
  });
});

describe("exchangePairingPin and fetchTerminals", () => {
  it("exchanges a valid 6-digit PIN and falls back across candidate IPs", async () => {
    const calledUrls: string[] = [];
    const mockFetch: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes("192.168.1.42")) {
        throw new Error("unreachable");
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          key: TEST_KEY,
          host_id: "host-123",
          project_id: "proj-456",
          project_name: "brogrammer",
          session_boot_id: "boot-789",
          sessions: [],
        }),
      } as Response;
    }) as typeof fetch;

    const result = await exchangePairingPin(
      { ip: "192.168.1.42", ips: ["10.0.0.5"], port: 8765 },
      "012345",
      { fetchFn: mockFetch, deviceName: "Pixel" },
    );

    expect(calledUrls).toEqual([
      "http://192.168.1.42:8765/pair/exchange",
      "http://10.0.0.5:8765/pair/exchange",
    ]);
    expect(result.qr).toEqual({
      ip: "10.0.0.5",
      ips: ["192.168.1.42"],
      port: 8765,
      key: TEST_KEY,
    });
    expect(result.host.host_id).toBe("host-123");
    expect(result.host.project_id).toBe("proj-456");
  });

  it("maps HTTP 403, 410, 429, and unreachable errors clearly", async () => {
    const makeStatusFetch = (status: number, detail?: string): typeof fetch =>
      (async () =>
        ({
          ok: false,
          status,
          json: async () => (detail ? { detail } : {}),
        }) as Response) as typeof fetch;

    await expect(
      exchangePairingPin({ ip: "192.168.1.42", port: 8765 }, "123456", {
        fetchFn: makeStatusFetch(403, "Invalid PIN"),
      }),
    ).rejects.toMatchObject({ name: "PairingError", code: "unauthorized", message: "Invalid PIN" });

    await expect(
      exchangePairingPin({ ip: "192.168.1.42", port: 8765 }, "123456", {
        fetchFn: makeStatusFetch(410),
      }),
    ).rejects.toMatchObject({
      code: "http_error",
      message: expect.stringContaining("brogrammer start"),
    });

    await expect(
      exchangePairingPin({ ip: "192.168.1.42", port: 8765 }, "123456", {
        fetchFn: makeStatusFetch(429),
      }),
    ).rejects.toMatchObject({
      code: "http_error",
      message: expect.stringContaining("Too many PIN attempts"),
    });

    await expect(
      exchangePairingPin({ ip: "192.168.1.42", port: 8765 }, "abc"),
    ).rejects.toBeInstanceOf(PairingError);
  });

  it("fetches authenticated terminals list", async () => {
    let seenAuth = "";
    const mockFetch: typeof fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      seenAuth = String((init?.headers as Record<string, string>)?.Authorization ?? "");
      return {
        ok: true,
        status: 200,
        json: async () => ({ terminals: [] }),
      } as Response;
    }) as typeof fetch;

    const res = await fetchTerminals({ ip: "192.168.1.42", port: 8765, key: TEST_KEY }, 1000, mockFetch);
    expect(seenAuth).toBe(`Bearer ${TEST_KEY}`);
    expect(res).toEqual({ terminals: [] });
  });

  it("finds only HMAC-verified endpoint updates for matching saved projects", () => {
    const tlsFp = "f".repeat(64);
    const saved: SavedProjectRecord[] = [
      {
        projectId: "proj-456",
        hostId: "host-123",
        projectName: "brogrammer",
        qr: { ip: "192.168.1.42", port: 8765, key: TEST_KEY, tls_fp: tlsFp },
        updatedAt: "2026-12-26T00:00:00Z",
      },
    ];

    const unchanged = makeBeacon({ ip: "192.168.1.42", port: 8765, tls_fp: tlsFp });
    const changed = makeBeacon({ ip: "192.168.1.99", ips: ["10.0.0.8"], port: 8765 });
    const spoofed = makeBeacon({
      ip: "192.168.1.111",
      port: 8765,
      auth_tag: "0".repeat(64),
    });
    const wrongHost = makeBeacon({ host_id: "other-host", ip: "192.168.1.77", port: 8765 });

    const updates = findVerifiedBeaconProjectUpdates(
      [unchanged, changed, spoofed, wrongHost],
      saved,
      1766400000,
    );
    expect(updates).toHaveLength(1);
    expect(updates[0].beacon).toEqual(changed);
    expect(updates[0].updatedQr).toEqual({
      ip: "192.168.1.99",
      ips: ["10.0.0.8"],
      port: 8765,
      key: TEST_KEY,
      tls_fp: tlsFp,
    });

    // Expired beacon must be rejected.
    expect(findVerifiedBeaconProjectUpdates([changed], saved, 1766400099)).toEqual([]);
  });
});
