jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import {
  buildHostBaseUrl,
  exchangePairingPin,
  parsePairingQR,
} from "../services/network/api";
import {
  computeBeaconAuthTag,
  parseDiscoveryBeacon,
  verifyBeaconHmac,
} from "../services/network/discovery";
import {
  ensureTlsPinsForHost,
  formatShortTlsFingerprint,
  isValidTlsFingerprint,
} from "../services/network/tlsPinning";
import { buildWsUrl } from "../services/network/wsClient";
import {
  loadPairing,
  savePairing,
  type PairingStoreAdapter,
} from "../services/core/storage";
import { applyVerifiedBeaconIpUpdate, isValidPairingQr } from "../services/session/projects";

const SAMPLE_KEY = "k".repeat(64);
const SAMPLE_FP = "a1b2c3d4e5f60718".repeat(4);

function createMemoryStore(): PairingStoreAdapter {
  const map = new Map<string, string>();
  return {
    getItemAsync: async (k) => map.get(k) ?? null,
    setItemAsync: async (k, v) => {
      map.set(k, v);
    },
    deleteItemAsync: async (k) => {
      map.delete(k);
    },
  };
}

describe("TLS fingerprint pinning and HTTPS/WSS transport", () => {
  it("validates, normalizes, and formats SHA-256 TLS fingerprints", () => {
    expect(isValidTlsFingerprint(SAMPLE_FP)).toBe(true);
    expect(isValidTlsFingerprint(SAMPLE_FP.toUpperCase())).toBe(true);
    expect(isValidTlsFingerprint("short")).toBe(false);
    expect(isValidTlsFingerprint("z".repeat(64))).toBe(false);
    expect(formatShortTlsFingerprint(SAMPLE_FP.toUpperCase())).toBe("a1b2:c3d4:e5f6");
  });

  it("registers primary and fallback pins and fails explicitly on Android without native module", () => {
    const calls: Array<[string, number, string]> = [];
    ensureTlsPinsForHost(
      { ip: "192.168.1.42", ips: ["10.0.0.5", "192.168.1.42"], port: 8765, tls_fp: SAMPLE_FP.toUpperCase() },
      {
        platformOS: "android",
        nativeModule: {
          setPin: (host, port, fp) => calls.push([host, port, fp]),
        },
      },
    );
    expect(calls).toEqual([
      ["192.168.1.42", 8765, SAMPLE_FP],
      ["10.0.0.5", 8765, SAMPLE_FP],
    ]);

    expect(() =>
      ensureTlsPinsForHost(
        { ip: "192.168.1.42", port: 8765, tls_fp: SAMPLE_FP },
        { platformOS: "android", nativeModule: null },
      ),
    ).toThrow(/rebuilt Brogrammer Android APK/);

    // Plaintext hosts do not require native pinning module.
    expect(() =>
      ensureTlsPinsForHost(
        { ip: "192.168.1.42", port: 8765 },
        { platformOS: "android", nativeModule: null },
      ),
    ).not.toThrow();
  });

  it("switches REST, WS, and PIN exchange URLs to https/wss when tls_fp is present", async () => {
    expect(buildHostBaseUrl({ ip: "192.168.1.42", port: 8765 })).toBe("http://192.168.1.42:8765");
    expect(buildHostBaseUrl({ ip: "192.168.1.42", port: 8765, tls_fp: SAMPLE_FP })).toBe(
      "https://192.168.1.42:8765",
    );
    expect(buildWsUrl({ ip: "192.168.1.42", port: 8765 })).toBe("ws://192.168.1.42:8765/ws");
    expect(
      buildWsUrl({ ip: "192.168.1.42", port: 8765, tls_fp: SAMPLE_FP }, { resume: true }),
    ).toBe("wss://192.168.1.42:8765/ws?resume=1");

    const parsed = parsePairingQR(
      JSON.stringify({ ip: "192.168.1.42", port: 8765, key: SAMPLE_KEY, tls_fp: SAMPLE_FP.toUpperCase() }),
    );
    expect(parsed.tls_fp).toBe(SAMPLE_FP);
    expect(() =>
      parsePairingQR(JSON.stringify({ ip: "192.168.1.42", port: 8765, key: SAMPLE_KEY, tls_fp: "bad" })),
    ).toThrow(/TLS fingerprint/);

    const seenUrls: string[] = [];
    const { qr } = await exchangePairingPin(
      { ip: "192.168.1.42", port: 8765, tls_fp: SAMPLE_FP },
      "123456",
      {
        fetchFn: (async (url: RequestInfo | URL) => {
          seenUrls.push(String(url));
          return {
            ok: true,
            status: 200,
            json: async () => ({
              key: SAMPLE_KEY,
              host_id: "h1",
              project_id: "p1",
              project_name: "bro",
              session_boot_id: "b1",
              sessions: [],
              tls_fp: SAMPLE_FP,
            }),
          } as Response;
        }) as typeof fetch,
      },
    );
    expect(seenUrls).toEqual(["https://192.168.1.42:8765/pair/exchange"]);
    expect(qr.tls_fp).toBe(SAMPLE_FP);
  });

  it("persists tls_fp in storage, validates in project records, and includes tls_fp in beacon HMAC", async () => {
    const store = createMemoryStore();
    const qr = { ip: "192.168.1.42", port: 8765, key: SAMPLE_KEY, tls_fp: SAMPLE_FP };
    await savePairing(qr, store);
    expect(await loadPairing(store)).toEqual(qr);
    expect(isValidPairingQr(qr)).toBe(true);
    expect(isValidPairingQr({ ...qr, tls_fp: "not-hex" })).toBe(false);

    const baseBeacon = {
      v: 1 as const,
      app: "brogrammer" as const,
      host_id: "h1",
      host_name: "Laptop",
      project_id: "p1",
      project_name: "bro",
      ip: "192.168.1.50",
      port: 8765,
      session_boot_id: "boot-1",
      ts: 1700000000,
      tls_fp: SAMPLE_FP,
    };
    const authTag = computeBeaconAuthTag(baseBeacon, SAMPLE_KEY);
    const fullBeacon = { ...baseBeacon, auth_tag: authTag };
    const parsedBeacon = parseDiscoveryBeacon(JSON.stringify(fullBeacon));
    expect(parsedBeacon?.tls_fp).toBe(SAMPLE_FP);
    expect(verifyBeaconHmac(parsedBeacon!, SAMPLE_KEY, 1700000005)).toBe(true);
    // Tampering with tls_fp invalidates HMAC.
    expect(
      verifyBeaconHmac({ ...parsedBeacon!, tls_fp: "0".repeat(64) }, SAMPLE_KEY, 1700000005),
    ).toBe(false);

    const { updated } = applyVerifiedBeaconIpUpdate(
      [
        {
          projectId: "p1",
          hostId: "h1",
          projectName: "bro",
          qr,
          updatedAt: "2026-12-26T00:00:00Z",
        },
      ],
      fullBeacon,
      qr,
    );
    expect(updated?.qr.ip).toBe("192.168.1.50");
    expect(updated?.qr.tls_fp).toBe(SAMPLE_FP);
  });

  it("config plugin injects OkHttp pinning factory and package idempotently", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const plugin = require("../../plugins/withBrogrammerTlsPinning.js") as {
      injectMainApplication: (contents: string) => string;
    };
    const sampleKt = `package com.brogrammer.mobile

import android.app.Application
import com.facebook.react.PackageList

class MainApplication : Application() {
  override fun getPackages() = PackageList(this).packages.apply {
  }

  override fun onCreate() {
    super.onCreate()
  }
}
`;
    const once = plugin.injectMainApplication(sampleKt);
    const twice = plugin.injectMainApplication(once);
    expect(once).toBe(twice);
    expect(once).toContain("add(BrogrammerTlsPinningPackage())");
    expect(once).toContain("OkHttpClientProvider.setOkHttpClientFactory(BrogrammerOkHttpClientFactory())");
  });
});
