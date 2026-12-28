const TLS_FINGERPRINT_RE = /^[0-9a-fA-F]{64}$/;

export interface NativeTlsPinningModule {
  setPin(host: string, port: number, fingerprintHex: string): void;
  clearPin?(host: string, port: number): void;
  clearAllPins?(): void;
}

export function isValidTlsFingerprint(value: unknown): value is string {
  return typeof value === "string" && TLS_FINGERPRINT_RE.test(value.trim());
}

export function normalizeTlsFingerprint(value: string): string {
  const trimmed = value.trim().toLowerCase();
  if (!TLS_FINGERPRINT_RE.test(trimmed)) {
    throw new Error("Invalid SHA-256 TLS fingerprint.");
  }
  return trimmed;
}

export function formatShortTlsFingerprint(fp: string): string {
  const normalized = normalizeTlsFingerprint(fp);
  return `${normalized.slice(0, 4)}:${normalized.slice(4, 8)}:${normalized.slice(8, 12)}`;
}

function getRuntimeReactNative(): {
  nativeModule: NativeTlsPinningModule | null;
  platformOS: string;
} {
  try {
    // Lazy require keeps pure-Node Jest tests independent from react-native.
    const rn = require("react-native") as {
      NativeModules?: { BrogrammerTlsPinning?: NativeTlsPinningModule };
      Platform?: { OS?: string };
    };
    return {
      nativeModule: rn.NativeModules?.BrogrammerTlsPinning ?? null,
      platformOS: rn.Platform?.OS ?? "unknown",
    };
  } catch {
    return { nativeModule: null, platformOS: "node" };
  }
}

export function ensureTlsPinsForHost(
  host: { ip: string; ips?: readonly string[]; port: number; tls_fp?: string },
  options?: { nativeModule?: NativeTlsPinningModule | null; platformOS?: string },
): void {
  if (!host.tls_fp) {
    return;
  }
  const normalizedFp = normalizeTlsFingerprint(host.tls_fp);
  const runtime =
    options?.nativeModule !== undefined || options?.platformOS !== undefined
      ? {
          nativeModule: options?.nativeModule ?? null,
          platformOS: options?.platformOS ?? "unknown",
        }
      : getRuntimeReactNative();

  if (!runtime.nativeModule) {
    if (runtime.platformOS === "android") {
      throw new Error(
        "TLS certificate pinning requires a rebuilt Brogrammer Android APK (or start the host with --no-tls temporarily).",
      );
    }
    return;
  }

  const candidates = [host.ip, ...(host.ips ?? [])];
  const seen = new Set<string>();
  for (const rawIp of candidates) {
    const ip = rawIp.trim();
    if (!ip || seen.has(ip)) {
      continue;
    }
    seen.add(ip);
    runtime.nativeModule.setPin(ip, host.port, normalizedFp);
  }
}
