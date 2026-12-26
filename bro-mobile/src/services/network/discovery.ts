import type { DiscoveryBeacon, PairingQR } from "../../types/protocol";
import type { SavedProjectRecord } from "../session/projects";

export const DISCOVERY_UDP_PORT = 48765;
export const DISCOVERY_REQUEST_MAGIC = "BROGRAMMER_DISCOVER_V1";
export const BEACON_STALE_MS = 8000;
export const MAX_BEACON_SKEW_SEC = 30;

const ALLOWED_BEACON_KEYS = new Set([
  "v",
  "app",
  "host_id",
  "host_name",
  "project_id",
  "project_name",
  "ip",
  "ips",
  "port",
  "session_boot_id",
  "ts",
  "auth_tag",
  "tls_fp",
]);

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const SHA256_INIT = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);

const IPV4_OCTET_RE = /^(0|[1-9]\d{0,2})$/;

function encodeUtf8(input: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    let code = input.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
      }
    }
    if (code <= 0x7f) {
      bytes.push(code);
    } else if (code <= 0x7ff) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code <= 0xffff) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return new Uint8Array(bytes);
}

function decodeUtf8(bytes: Uint8Array): string {
  let out = "";
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i++];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
    } else if ((b0 & 0xe0) === 0xc0 && i < bytes.length) {
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (bytes[i++] & 0x3f));
    } else if ((b0 & 0xf0) === 0xe0 && i + 1 < bytes.length) {
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
    } else if ((b0 & 0xf8) === 0xf0 && i + 2 < bytes.length) {
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      const b3 = bytes[i++];
      const cp =
        ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
      const adj = cp - 0x10000;
      out += String.fromCharCode(0xd800 + (adj >> 10), 0xdc00 + (adj & 0x3ff));
    } else {
      out += "\ufffd";
    }
  }
  return out;
}

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

function sha256(message: Uint8Array): Uint8Array {
  const bitLen = message.length * 8;
  const paddedLen = Math.ceil((message.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(message);
  padded[message.length] = 0x80;

  const view = new DataView(padded.buffer);
  const hiBits = Math.floor(bitLen / 0x100000000);
  const loBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, hiBits, false);
  view.setUint32(paddedLen - 4, loBits, false);

  const hash = new Uint32Array(SHA256_INIT);
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = hash[0];
    let b = hash[1];
    let c = hash[2];
    let d = hash[3];
    let e = hash[4];
    let f = hash[5];
    let g = hash[6];
    let h = hash[7];

    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    hash[0] = (hash[0] + a) >>> 0;
    hash[1] = (hash[1] + b) >>> 0;
    hash[2] = (hash[2] + c) >>> 0;
    hash[3] = (hash[3] + d) >>> 0;
    hash[4] = (hash[4] + e) >>> 0;
    hash[5] = (hash[5] + f) >>> 0;
    hash[6] = (hash[6] + g) >>> 0;
    hash[7] = (hash[7] + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i += 1) {
    outView.setUint32(i * 4, hash[i], false);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

function hmacSha256Hex(keyStr: string, messageStr: string): string {
  const blockSize = 64;
  let keyBytes = encodeUtf8(keyStr);
  if (keyBytes.length > blockSize) {
    keyBytes = sha256(keyBytes);
  }

  const ipad = new Uint8Array(blockSize);
  const opad = new Uint8Array(blockSize);
  for (let i = 0; i < blockSize; i += 1) {
    const k = i < keyBytes.length ? keyBytes[i] : 0;
    ipad[i] = k ^ 0x36;
    opad[i] = k ^ 0x5c;
  }

  const msgBytes = encodeUtf8(messageStr);
  const innerInput = new Uint8Array(blockSize + msgBytes.length);
  innerInput.set(ipad);
  innerInput.set(msgBytes, blockSize);
  const innerHash = sha256(innerInput);

  const outerInput = new Uint8Array(blockSize + innerHash.length);
  outerInput.set(opad);
  outerInput.set(innerHash, blockSize);
  return bytesToHex(sha256(outerInput));
}

function constantTimeEqual(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i += 1) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

/** Return true iff ip is a strict IPv4 address within RFC1918 private space. */
export function isPrivateLanIp(ip: string): boolean {
  const parts = ip.split(".");
  if (parts.length !== 4) {
    return false;
  }
  const octets: number[] = [];
  for (const part of parts) {
    if (!IPV4_OCTET_RE.test(part)) {
      return false;
    }
    const n = Number(part);
    if (n < 0 || n > 255) {
      return false;
    }
    octets.push(n);
  }
  return (
    octets[0] === 10 ||
    (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
    (octets[0] === 192 && octets[1] === 168)
  );
}

/** Compute the canonical HMAC-SHA256 tag matching bro-cli sign_beacon_hmac. */
export function computeBeaconAuthTag(
  beacon: Omit<DiscoveryBeacon, "auth_tag">,
  apiKey: string,
): string {
  const base =
    `${beacon.v}|${beacon.host_id}|${beacon.project_id}|` +
    `${beacon.ip}|${beacon.port}|${beacon.session_boot_id}|${beacon.ts}`;
  const canonical = beacon.tls_fp ? `${base}|${beacon.tls_fp}` : base;
  return hmacSha256Hex(apiKey, canonical);
}

function isBoundedString(value: unknown, maxLen: number): value is string {
  return typeof value === "string" && value.length >= 1 && value.length <= maxLen;
}

/** Strictly parse and validate a raw UDP discovery beacon JSON string. */
export function parseDiscoveryBeacon(raw: string): DiscoveryBeacon | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return null;
  }

  const record = parsed as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!ALLOWED_BEACON_KEYS.has(key)) {
      return null;
    }
  }

  if (record.v !== 1 || record.app !== "brogrammer") {
    return null;
  }
  if (
    !isBoundedString(record.host_id, 128) ||
    !isBoundedString(record.host_name, 128) ||
    !isBoundedString(record.project_id, 128) ||
    !isBoundedString(record.project_name, 128)
  ) {
    return null;
  }
  if (typeof record.ip !== "string" || !isPrivateLanIp(record.ip)) {
    return null;
  }
  if (
    typeof record.port !== "number" ||
    !Number.isInteger(record.port) ||
    record.port < 1 ||
    record.port > 65535
  ) {
    return null;
  }
  if (typeof record.session_boot_id !== "string" || record.session_boot_id.length < 1) {
    return null;
  }
  if (
    typeof record.ts !== "number" ||
    !Number.isInteger(record.ts) ||
    record.ts < 0
  ) {
    return null;
  }
  if (!isBoundedString(record.auth_tag, 64) || record.auth_tag.length < 32) {
    return null;
  }

  let tlsFp: string | undefined;
  if ("tls_fp" in record && record.tls_fp !== undefined) {
    if (typeof record.tls_fp !== "string" || !/^[0-9a-f]{64}$/.test(record.tls_fp)) {
      return null;
    }
    tlsFp = record.tls_fp;
  }

  let ips: string[] | undefined;
  if ("ips" in record && record.ips !== undefined) {
    if (!Array.isArray(record.ips) || record.ips.length > 4) {
      return null;
    }
    const deduped: string[] = [];
    for (const entry of record.ips) {
      if (typeof entry !== "string" || entry.trim().length === 0) {
        return null;
      }
      const trimmed = entry.trim();
      if (trimmed !== record.ip && !deduped.includes(trimmed)) {
        deduped.push(trimmed);
      }
    }
    if (deduped.length > 0) {
      ips = deduped;
    }
  }

  const beacon: DiscoveryBeacon = {
    v: 1,
    app: "brogrammer",
    host_id: record.host_id,
    host_name: record.host_name,
    project_id: record.project_id,
    project_name: record.project_name,
    ip: record.ip,
    port: record.port,
    session_boot_id: record.session_boot_id,
    ts: record.ts,
    auth_tag: record.auth_tag,
  };
  if (ips) {
    beacon.ips = ips;
  }
  if (tlsFp) {
    beacon.tls_fp = tlsFp;
  }
  return beacon;
}

/** Verify a beacon's HMAC-SHA256 tag and freshness window in constant time. */
export function verifyBeaconHmac(
  beacon: DiscoveryBeacon,
  apiKey: string,
  nowSec: number = Math.floor(Date.now() / 1000),
  maxSkewSec: number = MAX_BEACON_SKEW_SEC,
): boolean {
  if (!apiKey || !Number.isFinite(nowSec) || !Number.isFinite(maxSkewSec) || maxSkewSec < 0) {
    return false;
  }
  if (Math.abs(nowSec - beacon.ts) > maxSkewSec) {
    return false;
  }
  const expected = computeBeaconAuthTag(beacon, apiKey);
  return constantTimeEqual(beacon.auth_tag, expected);
}

export interface VerifiedBeaconProjectUpdate {
  beacon: DiscoveryBeacon;
  updatedQr: PairingQR;
}

/** Return HMAC-verified endpoint updates for saved projects whose beacon metadata changed. */
export function findVerifiedBeaconProjectUpdates(
  beacons: readonly DiscoveryBeacon[],
  savedProjects: readonly SavedProjectRecord[],
  nowSec?: number,
): VerifiedBeaconProjectUpdate[] {
  const updates: VerifiedBeaconProjectUpdate[] = [];
  for (const beacon of beacons) {
    const existing = savedProjects.find(
      (p) =>
        p.projectId === beacon.project_id &&
        p.hostId !== null &&
        p.hostId === beacon.host_id,
    );
    if (!existing) {
      continue;
    }
    const nextTlsFp = beacon.tls_fp ?? existing.qr.tls_fp;
    if (
      existing.qr.ip === beacon.ip &&
      existing.qr.port === beacon.port &&
      JSON.stringify(existing.qr.ips ?? []) === JSON.stringify(beacon.ips ?? []) &&
      (existing.qr.tls_fp ?? undefined) === (nextTlsFp ?? undefined)
    ) {
      continue;
    }
    if (!verifyBeaconHmac(beacon, existing.qr.key, nowSec)) {
      continue;
    }
    const updatedQr: PairingQR = {
      ip: beacon.ip,
      ...(beacon.ips?.length ? { ips: [...beacon.ips] } : {}),
      port: beacon.port,
      key: existing.qr.key,
      ...(nextTlsFp ? { tls_fp: nextTlsFp } : {}),
    };
    updates.push({ beacon, updatedQr });
  }
  return updates;
}

interface UdpModuleLike {
  createSocket: (options: { type: "udp4"; reusePort?: boolean }) => LanDiscoverySocket;
}

export interface LanDiscoverySocket {
  bind(port: number, address?: string, callback?: (err?: unknown) => void): void;
  setBroadcast?(flag: boolean): void;
  on(
    event: "message",
    handler: (msg: Uint8Array | string, rinfo?: { address: string; port: number }) => void,
  ): void;
  on(event: "error", handler: (err: unknown) => void): void;
  send(
    msg: string,
    offset: number,
    length: number,
    port: number,
    address: string,
    callback?: (err?: unknown) => void,
  ): void;
  close(callback?: () => void): void;
}

function loadUdpModule(): UdpModuleLike | null {
  try {
    // Lazy require avoids crashing Expo Go or Node Jest where native UDP is absent.
    const rn = require("react-native") as { NativeModules?: { UdpSockets?: unknown } };
    if (!rn?.NativeModules?.UdpSockets) {
      return null;
    }
    const mod = require("react-native-udp") as UdpModuleLike | { default?: UdpModuleLike };
    const candidate =
      "createSocket" in mod ? mod : mod?.default;
    return candidate && typeof candidate.createSocket === "function" ? candidate : null;
  } catch {
    return null;
  }
}

export function isDiscoveryAvailable(): boolean {
  return loadUdpModule() !== null;
}

export interface LanDiscoveryClientOptions {
  udpPort?: number;
  staleMs?: number;
  pruneIntervalMs?: number;
  onBeacons: (beacons: DiscoveryBeacon[]) => void;
  onError?: (error: Error) => void;
  socketFactory?: () => LanDiscoverySocket;
  nowMs?: () => number;
}

export interface LanDiscoveryClient {
  start: () => boolean;
  probe: () => void;
  stop: () => void;
}

function beaconKey(beacon: DiscoveryBeacon): string {
  return `${beacon.project_id}:${beacon.session_boot_id}`;
}

export function createLanDiscoveryClient(options: LanDiscoveryClientOptions): LanDiscoveryClient {
  const udpPort = options.udpPort ?? DISCOVERY_UDP_PORT;
  const staleMs = options.staleMs ?? BEACON_STALE_MS;
  const pruneIntervalMs = options.pruneIntervalMs ?? Math.min(2000, staleMs);
  const nowMs = options.nowMs ?? (() => Date.now());

  const entries = new Map<string, { beacon: DiscoveryBeacon; seenAt: number }>();
  let socket: LanDiscoverySocket | null = null;
  let bound = false;
  let pruneTimer: ReturnType<typeof setInterval> | null = null;

  const emitBeacons = () => {
    const list = Array.from(entries.values())
      .sort((a, b) => a.beacon.project_name.localeCompare(b.beacon.project_name))
      .map((entry) => entry.beacon);
    options.onBeacons(list);
  };

  const pruneStale = () => {
    const cutoff = nowMs() - staleMs;
    let changed = false;
    for (const [key, entry] of entries) {
      if (entry.seenAt <= cutoff) {
        entries.delete(key);
        changed = true;
      }
    }
    if (changed) {
      emitBeacons();
    }
  };

  const toError = (err: unknown): Error =>
    err instanceof Error ? err : new Error(String(err));

  const probe = () => {
    if (!socket || !bound) {
      return;
    }
    try {
      socket.send(
        DISCOVERY_REQUEST_MAGIC,
        0,
        DISCOVERY_REQUEST_MAGIC.length,
        udpPort,
        "255.255.255.255",
        (err) => {
          if (err) {
            options.onError?.(toError(err));
          }
        },
      );
    } catch (err) {
      options.onError?.(toError(err));
    }
  };

  const stop = () => {
    if (pruneTimer !== null) {
      clearInterval(pruneTimer);
      pruneTimer = null;
    }
    bound = false;
    if (socket) {
      const current = socket;
      socket = null;
      try {
        current.close();
      } catch (err) {
        options.onError?.(toError(err));
      }
    }
    entries.clear();
  };

  const start = (): boolean => {
    if (socket !== null) {
      return true;
    }
    let nextSocket: LanDiscoverySocket;
    if (options.socketFactory) {
      nextSocket = options.socketFactory();
    } else {
      const udp = loadUdpModule();
      if (!udp) {
        return false;
      }
      nextSocket = udp.createSocket({ type: "udp4", reusePort: true });
    }

    socket = nextSocket;
    nextSocket.on("error", (err) => {
      options.onError?.(toError(err));
    });
    nextSocket.on("message", (msg) => {
      const raw = typeof msg === "string" ? msg : decodeUtf8(msg);
      const beacon = parseDiscoveryBeacon(raw);
      if (!beacon) {
        return;
      }
      pruneStale();
      entries.set(beaconKey(beacon), { beacon, seenAt: nowMs() });
      emitBeacons();
    });

    try {
      nextSocket.bind(udpPort, "0.0.0.0", (err) => {
        if (err) {
          options.onError?.(toError(err));
          stop();
          return;
        }
        bound = true;
        try {
          nextSocket.setBroadcast?.(true);
        } catch (broadcastErr) {
          options.onError?.(toError(broadcastErr));
        }
        probe();
      });
    } catch (err) {
      options.onError?.(toError(err));
      stop();
      return false;
    }

    pruneTimer = setInterval(pruneStale, pruneIntervalMs);
    return true;
  };

  return { start, probe, stop };
}
