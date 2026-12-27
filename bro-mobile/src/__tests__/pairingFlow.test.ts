jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import { probePairingHost } from "../services/network/api";
import { computeBeaconAuthTag, verifyBeaconHmac } from "../services/network/discovery";
import {
  confirmPendingPairing,
  disconnectSessionLocally,
  shouldAutoStartListening,
  shouldShowReconnectBanner,
} from "../services/network/pairingFlow";
import { loadSettings, saveSettings } from "../services/core/settings";
import { clearPairing, loadPairing, savePairing, type PairingStoreAdapter } from "../services/core/storage";
import { BrogrammerWsClient, type WsConnectionStatus, type WsLike } from "../services/network/wsClient";
import type { DiscoveryBeacon, PairingQR } from "../types/protocol";

const VALID_QR: PairingQR = {
  ip: "192.168.1.53",
  port: 8765,
  key: "c".repeat(64),
};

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

class FakeWebSocket implements WsLike {
  readyState = 0;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;

  open() {
    this.readyState = 1;
    this.onopen?.({});
  }

  drop() {
    this.readyState = 3;
    this.onclose?.({});
  }

  send(_data: string) {}

  close(_code?: number, _reason?: string) {
    this.readyState = 3;
  }
}

describe("QR pairing confirmation flow", () => {
  it("probes host details without saving until user confirms pairing", async () => {
    const store = createMemoryStore();
    const mockFetch: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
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
          sessions: [
            {
              conversation_id: "conv-1",
              created_at: "2026-12-10T00:00:00Z",
              updated_at: "2026-12-10T00:05:00Z",
              last_prompt: "git status",
            },
          ],
        }),
      } as Response;
    }) as typeof fetch;

    const host = await probePairingHost(VALID_QR, { fetchFn: mockFetch });
    expect(host.project_name).toBe("brogrammer");
    expect(host.sessions).toHaveLength(1);
    // Canceling after probe leaves SecureStore completely empty.
    expect(await loadPairing(store)).toBeNull();

    const outcome = await confirmPendingPairing({ qr: VALID_QR, host }, store);
    expect(outcome).toEqual({
      qr: VALID_QR,
      host,
      pairingConfirmed: true,
    });
    expect(await loadPairing(store)).toEqual(VALID_QR);
  });
});

describe("disconnectSessionLocally escape hatch", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("stops WS reconnect attempts while host is unreachable and clears local state", async () => {
    const store = createMemoryStore();
    await savePairing(VALID_QR, store);

    const sockets: FakeWebSocket[] = [];
    const statuses: WsConnectionStatus[] = [];
    let probeCalls = 0;

    const client = new BrogrammerWsClient(
      VALID_QR,
      "boot-1",
      {
        onMessage: () => {},
        onStatusChange: (status) => statuses.push(status),
      },
      {
        wsFactory: () => {
          const ws = new FakeWebSocket();
          sockets.push(ws);
          return ws;
        },
        probeHealth: async () => {
          probeCalls += 1;
          throw new Error("Host unreachable");
        },
      },
    );

    client.connect();
    sockets[0].open();
    sockets[0].drop();
    expect(statuses[statuses.length - 1]).toBe("reconnecting");

    let localStateReset = false;
    let unpaired = false;
    await disconnectSessionLocally({
      disconnectClient: () => client.disconnect(),
      resetLocalState: () => {
        localStateReset = true;
      },
      clearStoredPairing: () => clearPairing(store),
      onUnpaired: () => {
        unpaired = true;
      },
    });

    await jest.advanceTimersByTimeAsync(5000);
    expect(probeCalls).toBe(0);
    expect(sockets).toHaveLength(1);
    expect(sockets[0].readyState).toBe(3);
    expect(statuses[statuses.length - 1]).toBe("disconnected");
    expect(localStateReset).toBe(true);
    expect(unpaired).toBe(true);
    expect(await loadPairing(store)).toBeNull();
  });

  it("preserves user Settings during local unpair", async () => {
    const store = createMemoryStore();
    const userSettings = {
      displayName: "Alex",
      autoListen: true,
      spokenReadback: true,
      requireOfflineSpeech: false,
      liveSendMode: "auto" as const,
      conversationRetentionHours: 24,
      surfaceTheme: "forest" as const,
      uiTheme: "inkGrid" as const,
    };

    await savePairing(VALID_QR, store);
    await saveSettings(userSettings, store);

    await disconnectSessionLocally({
      disconnectClient: () => {},
      resetLocalState: () => {},
      clearStoredPairing: () => clearPairing(store),
    });

    expect(await loadPairing(store)).toBeNull();
    expect(await loadSettings(store)).toEqual(userSettings);
  });
});

describe("auto-listen trigger and reconnect banner helpers", () => {
  it("starts auto-listen only when pairing was confirmed and Auto-Listen is enabled", () => {
    expect(shouldAutoStartListening(true, { autoListen: true })).toBe(true);
    expect(shouldAutoStartListening(true, { autoListen: false })).toBe(false);
    expect(shouldAutoStartListening(false, { autoListen: true })).toBe(false);
  });

  it("shows reconnect banner only when reconnecting or disconnected", () => {
    expect(shouldShowReconnectBanner("reconnecting")).toBe(true);
    expect(shouldShowReconnectBanner("disconnected")).toBe(true);
    expect(shouldShowReconnectBanner("connecting")).toBe(false);
    expect(shouldShowReconnectBanner("connected")).toBe(false);
    expect(shouldShowReconnectBanner("ended")).toBe(false);
  });
});

describe("discovered host HMAC gate", () => {
  it("rejects spoofed beacons before reusing a saved host key", () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const base: Omit<DiscoveryBeacon, "auth_tag"> = {
      v: 1,
      app: "brogrammer",
      host_id: "host-1",
      host_name: "Laptop",
      project_id: "proj-1",
      project_name: "brogrammer",
      ip: "192.168.1.53",
      port: 8765,
      session_boot_id: "boot-1",
      ts: nowSec,
    };
    const genuine: DiscoveryBeacon = {
      ...base,
      auth_tag: computeBeaconAuthTag(base, VALID_QR.key),
    };
    const spoofed: DiscoveryBeacon = {
      ...base,
      ip: "192.168.1.99",
      auth_tag: genuine.auth_tag,
    };

    expect(verifyBeaconHmac(genuine, VALID_QR.key, nowSec)).toBe(true);
    expect(verifyBeaconHmac(spoofed, VALID_QR.key, nowSec)).toBe(false);
  });
});
