import type {
  AttachmentUploadRequest,
  AttachmentUploadResponse,
  CommandsResponse,
  ContextMapResponse,
  CreateSkillRequest,
  CreateSkillResponse,
  DiscoveryBeacon,
  FileContentResponse,
  HealthResponse,
  ModelsResponse,
  PairExchangeRequest,
  PairExchangeResponse,
  PairVerifyResponse,
  PairingQR,
  SessionsResponse,
  TerminalProvider,
  TerminalsResponse,
  UsageResponse,
} from "../../types/protocol";
import { fetchJsonWithTimeout } from "./http";
import { savePairing, type PairingStoreAdapter } from "../core/storage";
import { ensureTlsPinsForHost, isValidTlsFingerprint, normalizeTlsFingerprint } from "./tlsPinning";

const ALLOWED_QR_KEYS = new Set(["ip", "ips", "port", "key", "tls_fp"]);
const PAIRING_TIMEOUT_MS = 5000;
const PAIRING_RETRY_DELAY_MS = 400;
export const DEFAULT_HEALTH_PROBE_TIMEOUT_MS = 2500;
export const DEFAULT_FALLBACK_STAGGER_MS = 150;

export function rotatePairingQrPrimary(qr: PairingQR, winningIp: string): PairingQR {
  const target = winningIp.trim();
  const seen = new Set<string>([target]);
  const fallbacks: string[] = [];
  for (const raw of [qr.ip, ...(qr.ips ?? [])]) {
    const candidate = raw.trim();
    if (!candidate || seen.has(candidate)) {
      continue;
    }
    seen.add(candidate);
    fallbacks.push(candidate);
    if (fallbacks.length >= 4) {
      break;
    }
  }
  return {
    ip: target,
    ...(fallbacks.length > 0 ? { ips: fallbacks } : {}),
    port: qr.port,
    key: qr.key,
    ...(qr.tls_fp ? { tls_fp: qr.tls_fp } : {}),
  };
}

export class PairingError extends Error {
  readonly code: "invalid_qr" | "unreachable" | "unauthorized" | "http_error";

  constructor(
    code: "invalid_qr" | "unreachable" | "unauthorized" | "http_error",
    message: string,
  ) {
    super(message);
    this.name = "PairingError";
    this.code = code;
  }
}

export function parsePairingQR(raw: string): PairingQR {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new PairingError("invalid_qr", "QR code is not valid JSON.");
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new PairingError("invalid_qr", "QR payload must be a JSON object.");
  }

  const record = parsed as Record<string, unknown>;
  for (const field of Object.keys(record)) {
    if (!ALLOWED_QR_KEYS.has(field)) {
      throw new PairingError("invalid_qr", `Unexpected QR field: ${field}`);
    }
  }

  const ip = typeof record.ip === "string" ? record.ip.trim() : "";
  const port = record.port;
  const key = typeof record.key === "string" ? record.key.trim() : "";

  if (!ip) {
    throw new PairingError("invalid_qr", "QR payload is missing host IP.");
  }
  if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new PairingError("invalid_qr", "QR payload has an invalid port.");
  }
  if (key.length < 32) {
    throw new PairingError("invalid_qr", "QR payload has an invalid API key.");
  }

  let ips: string[] | undefined;
  if ("ips" in record && record.ips !== undefined) {
    if (!Array.isArray(record.ips) || record.ips.length > 4) {
      throw new PairingError("invalid_qr", "QR payload has invalid fallback IPs.");
    }
    const deduped: string[] = [];
    for (const entry of record.ips) {
      if (typeof entry !== "string" || !entry.trim()) {
        throw new PairingError("invalid_qr", "QR payload has invalid fallback IPs.");
      }
      const trimmed = entry.trim();
      if (trimmed !== ip && !deduped.includes(trimmed)) {
        deduped.push(trimmed);
      }
    }
    if (deduped.length > 0) {
      ips = deduped;
    }
  }

  let tlsFp: string | undefined;
  if ("tls_fp" in record && record.tls_fp !== undefined) {
    if (!isValidTlsFingerprint(record.tls_fp)) {
      throw new PairingError("invalid_qr", "QR payload has an invalid TLS fingerprint.");
    }
    tlsFp = normalizeTlsFingerprint(record.tls_fp);
  }

  const qr: PairingQR = ips ? { ip, ips, port, key } : { ip, port, key };
  if (tlsFp) {
    qr.tls_fp = tlsFp;
  }
  return qr;
}

export function buildHostBaseUrl(qr: Pick<PairingQR, "ip" | "port" | "tls_fp">): string {
  const scheme = qr.tls_fp ? "https" : "http";
  return `${scheme}://${qr.ip}:${qr.port}`;
}

function appendMaxAgeQuery(path: string, maxAgeHours?: number): string {
  if (maxAgeHours === undefined) {
    return path;
  }
  if (!Number.isFinite(maxAgeHours) || maxAgeHours < 0) {
    throw new RangeError("maxAgeHours must be a finite non-negative number.");
  }
  return `${path}?max_age_hours=${encodeURIComponent(String(maxAgeHours))}`;
}

function extractHttpErrorDetail(bodyJson: unknown, status: number, path: string): string {
  if (typeof bodyJson === "object" && bodyJson !== null && "detail" in bodyJson) {
    const detail = (bodyJson as { detail?: unknown }).detail;
    if (typeof detail === "string" && detail.trim()) {
      return detail.trim();
    }
  }
  return `Host returned HTTP ${status} for ${path}.`;
}

async function requestJson<T>(
  qr: PairingQR,
  path: string,
  method: "GET" | "POST",
  timeoutMs: number,
  fetchFn: typeof fetch = fetch,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  ensureTlsPinsForHost(qr);
  const url = `${buildHostBaseUrl(qr)}${path}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${qr.key}`,
    Accept: "application/json",
  };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetchJsonWithTimeout<T>(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    timeoutMs,
    signal,
    fetchFn,
  });

  if (res.ok) {
    return res.data;
  }
  if (res.kind === "http") {
    if (res.status === 401) {
      throw new PairingError(
        "unauthorized",
        "API key rejected by host. Re-scan the latest QR code.",
      );
    }
    throw new PairingError("http_error", extractHttpErrorDetail(res.bodyJson, res.status, path));
  }
  throw new PairingError(
    "unreachable",
    "Could not reach laptop host. Check same Wi-Fi / Firewall.",
  );
}

export function fetchHealth(
  qr: PairingQR,
  timeoutMs = PAIRING_TIMEOUT_MS,
  fetchFn: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<HealthResponse> {
  return requestJson<HealthResponse>(qr, "/health", "GET", timeoutMs, fetchFn, undefined, signal);
}

export function verifyPairing(
  qr: PairingQR,
  timeoutMs = PAIRING_TIMEOUT_MS,
  fetchFn: typeof fetch = fetch,
  maxAgeHours?: number,
): Promise<PairVerifyResponse> {
  return requestJson<PairVerifyResponse>(
    qr,
    appendMaxAgeQuery("/pair/verify", maxAgeHours),
    "POST",
    timeoutMs,
    fetchFn,
  );
}

export function fetchSessions(
  qr: PairingQR,
  timeoutMs = 3000,
  fetchFn: typeof fetch = fetch,
  maxAgeHours?: number,
): Promise<SessionsResponse> {
  return requestJson<SessionsResponse>(
    qr,
    appendMaxAgeQuery("/sessions", maxAgeHours),
    "GET",
    timeoutMs,
    fetchFn,
  );
}

export function fetchContextMap(
  qr: PairingQR,
  timeoutMs = 3000,
  fetchFn: typeof fetch = fetch,
  refresh = false,
): Promise<ContextMapResponse> {
  const path = refresh ? "/context-map?refresh=1" : "/context-map";
  return requestJson<ContextMapResponse>(qr, path, "GET", timeoutMs, fetchFn);
}

export interface FetchFileContentOptions {
  allowImages?: boolean;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

export function fetchFileContent(
  qr: PairingQR,
  filePath: string,
  timeoutMsOrOptions: number | FetchFileContentOptions = 6000,
  fetchFn: typeof fetch = fetch,
): Promise<FileContentResponse> {
  const isOpts = typeof timeoutMsOrOptions === "object" && timeoutMsOrOptions !== null;
  const resolvedTimeout = isOpts ? (timeoutMsOrOptions.timeoutMs ?? 6000) : timeoutMsOrOptions;
  const resolvedFetch = isOpts ? (timeoutMsOrOptions.fetchFn ?? fetch) : fetchFn;
  const allowImages = isOpts ? Boolean(timeoutMsOrOptions.allowImages) : false;
  const query = `path=${encodeURIComponent(filePath)}${allowImages ? "&allow_images=true" : ""}`;
  return requestJson<FileContentResponse>(
    qr,
    `/file?${query}`,
    "GET",
    resolvedTimeout,
    resolvedFetch,
  );
}

export function uploadAttachment(
  qr: PairingQR,
  payload: AttachmentUploadRequest,
  timeoutMs = 15000,
  fetchFn: typeof fetch = fetch,
): Promise<AttachmentUploadResponse> {
  return requestJson<AttachmentUploadResponse>(
    qr,
    "/attachments",
    "POST",
    timeoutMs,
    fetchFn,
    payload,
  );
}

export function fetchModels(
  qr: PairingQR,
  options?: {
    provider?: "agy" | "claude" | "codex";
    refresh?: boolean;
    timeoutMs?: number;
    fetchFn?: typeof fetch;
  },
): Promise<ModelsResponse> {
  const params: string[] = [];
  if (options?.provider) {
    params.push(`provider=${encodeURIComponent(options.provider)}`);
  }
  if (options?.refresh) {
    params.push("refresh=true");
  }
  const path = params.length > 0 ? `/models?${params.join("&")}` : "/models";
  return requestJson<ModelsResponse>(
    qr,
    path,
    "GET",
    options?.timeoutMs ?? 10_000,
    options?.fetchFn ?? fetch,
  );
}

export function fetchUsage(
  qr: PairingQR,
  timeoutMs = 10_000,
  fetchFn: typeof fetch = fetch,
  provider?: TerminalProvider,
): Promise<UsageResponse> {
  const path = provider
    ? `/usage?provider=${encodeURIComponent(provider)}`
    : "/usage";
  return requestJson<UsageResponse>(qr, path, "GET", timeoutMs, fetchFn);
}

export function fetchCommands(
  qr: PairingQR,
  timeoutMs = 4000,
  fetchFn: typeof fetch = fetch,
  provider?: "agy" | "claude" | "codex",
): Promise<CommandsResponse> {
  const path = provider
    ? `/commands?provider=${encodeURIComponent(provider)}`
    : "/commands";
  return requestJson<CommandsResponse>(qr, path, "GET", timeoutMs, fetchFn);
}

export function createSkill(
  qr: PairingQR,
  payload: CreateSkillRequest,
  timeoutMs = 5000,
  fetchFn: typeof fetch = fetch,
): Promise<CreateSkillResponse> {
  return requestJson<CreateSkillResponse>(qr, "/skills", "POST", timeoutMs, fetchFn, payload);
}

export function fetchTerminals(
  qr: PairingQR,
  timeoutMs = 4000,
  fetchFn: typeof fetch = fetch,
): Promise<TerminalsResponse> {
  return requestJson<TerminalsResponse>(qr, "/terminals", "GET", timeoutMs, fetchFn);
}

export async function exchangePairingPin(
  host: Pick<DiscoveryBeacon, "ip" | "ips" | "port" | "tls_fp">,
  pin: string,
  options?: { deviceName?: string; timeoutMs?: number; fetchFn?: typeof fetch },
): Promise<{ qr: PairingQR; host: PairVerifyResponse }> {
  const trimmedPin = pin.trim();
  if (!/^[0-9]{6}$/.test(trimmedPin)) {
    throw new PairingError("invalid_qr", "Enter a valid 6-digit pairing PIN.");
  }

  ensureTlsPinsForHost(host);
  const scheme = host.tls_fp ? "https" : "http";
  const fetchFn = options?.fetchFn ?? fetch;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_HEALTH_PROBE_TIMEOUT_MS;
  const candidates = [host.ip, ...(host.ips ?? []).filter((ip) => ip !== host.ip)];
  const body: PairExchangeRequest = { pin: trimmedPin };
  const deviceName = options?.deviceName?.trim();
  if (deviceName) {
    body.device_name = deviceName.slice(0, 128);
  }

  let lastUnreachable = false;
  for (const candidateIp of candidates) {
    const url = `${scheme}://${candidateIp}:${host.port}/pair/exchange`;
    const res = await fetchJsonWithTimeout<PairExchangeResponse>(url, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      timeoutMs,
      fetchFn,
    });

    if (res.ok) {
      if (!res.data || typeof res.data.key !== "string" || res.data.key.length < 32) {
        throw new PairingError("http_error", "Host returned an invalid pairing key.");
      }
      const tlsFpRaw = res.data.tls_fp ?? host.tls_fp;
      let tlsFp: string | undefined;
      if (tlsFpRaw !== undefined) {
        if (!isValidTlsFingerprint(tlsFpRaw)) {
          throw new PairingError("http_error", "Host returned an invalid TLS fingerprint.");
        }
        tlsFp = normalizeTlsFingerprint(tlsFpRaw);
      }
      const fallbackIps = candidates.filter((ip) => ip !== candidateIp).slice(0, 4);
      const qr: PairingQR = {
        ip: candidateIp,
        ...(fallbackIps.length > 0 ? { ips: fallbackIps } : {}),
        port: host.port,
        key: res.data.key,
        ...(tlsFp ? { tls_fp: tlsFp } : {}),
      };
      const verified: PairVerifyResponse = {
        host_id: res.data.host_id,
        project_id: res.data.project_id,
        project_name: res.data.project_name,
        session_boot_id: res.data.session_boot_id,
        sessions: res.data.sessions,
      };
      return { qr, host: verified };
    }

    if (res.kind === "http") {
      if (res.status === 403) {
        throw new PairingError(
          "unauthorized",
          extractHttpErrorDetail(res.bodyJson, 403, "/pair/exchange"),
        );
      }
      if (res.status === 410) {
        throw new PairingError(
          "http_error",
          "PIN expired or locked — restart `brogrammer start` on your laptop to generate a new PIN.",
        );
      }
      if (res.status === 429) {
        throw new PairingError(
          "http_error",
          "Too many PIN attempts from this device. Wait or restart `brogrammer start`.",
        );
      }
      throw new PairingError(
        "http_error",
        extractHttpErrorDetail(res.bodyJson, res.status, "/pair/exchange"),
      );
    }
    lastUnreachable = true;
  }

  if (lastUnreachable) {
    throw new PairingError(
      "unreachable",
      "Could not reach laptop host. Check same Wi-Fi / Firewall.",
    );
  }
  throw new PairingError("unreachable", "No host IP candidates available.");
}

async function retryOnUnreachable<T>(
  fn: () => Promise<T>,
  attempts = 2,
  delayMs = PAIRING_RETRY_DELAY_MS,
): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!(err instanceof PairingError) || err.code !== "unreachable" || i === attempts - 1) {
        throw err;
      }
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
  throw lastErr;
}

export async function probeHostHealthWithFallback(
  qr: PairingQR,
  options?: {
    fetchFn?: typeof fetch;
    timeoutMs?: number;
    attempts?: number;
    retryDelayMs?: number;
    staggerMs?: number;
  },
): Promise<{ qr: PairingQR; health: HealthResponse }> {
  const fetchFn = options?.fetchFn ?? fetch;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_HEALTH_PROBE_TIMEOUT_MS;
  const attempts = Math.max(1, options?.attempts ?? 2);
  const retryDelayMs = options?.retryDelayMs ?? PAIRING_RETRY_DELAY_MS;
  const staggerMs = options?.staggerMs ?? DEFAULT_FALLBACK_STAGGER_MS;
  const candidates = [
    qr.ip,
    ...(qr.ips ?? []).map((ip) => ip.trim()).filter((ip) => ip && ip !== qr.ip),
  ];

  const raceHealthOnce = async (): Promise<{ qr: PairingQR; health: HealthResponse }> => {
    if (candidates.length === 1) {
      const health = await fetchHealth(qr, timeoutMs, fetchFn);
      return { qr, health };
    }

    return new Promise<{ qr: PairingQR; health: HealthResponse }>((resolve, reject) => {
      const controller = new AbortController();
      let staggerTimer: ReturnType<typeof setTimeout> | null = null;
      let fallbacksLaunched = false;
      let settledCount = 0;
      let done = false;
      let lastUnreachable: unknown;

      const cleanup = () => {
        if (staggerTimer !== null) {
          clearTimeout(staggerTimer);
          staggerTimer = null;
        }
      };

      const launchFallbacks = () => {
        if (done || fallbacksLaunched) {
          return;
        }
        fallbacksLaunched = true;
        cleanup();
        for (let i = 1; i < candidates.length; i += 1) {
          launchCandidate(candidates[i]);
        }
      };

      const launchCandidate = (candidateIp: string) => {
        const candidateQr =
          candidateIp === qr.ip ? qr : rotatePairingQrPrimary(qr, candidateIp);
        fetchHealth(candidateQr, timeoutMs, fetchFn, controller.signal).then(
          (health) => {
            if (done) {
              return;
            }
            done = true;
            cleanup();
            controller.abort();
            resolve({ qr: candidateQr, health });
          },
          (err) => {
            if (done) {
              return;
            }
            if (err instanceof PairingError && err.code !== "unreachable") {
              done = true;
              cleanup();
              controller.abort();
              reject(err);
              return;
            }
            lastUnreachable = err;
            settledCount += 1;
            if (candidateIp === candidates[0] && !fallbacksLaunched) {
              launchFallbacks();
            }
            if (settledCount === candidates.length) {
              done = true;
              cleanup();
              reject(lastUnreachable);
            }
          },
        );
      };

      launchCandidate(candidates[0]);
      staggerTimer = setTimeout(launchFallbacks, staggerMs);
    });
  };

  return retryOnUnreachable(raceHealthOnce, attempts, retryDelayMs);
}

export async function probePairingHostWithFallback(
  qr: PairingQR,
  deps?: {
    fetchFn?: typeof fetch;
    maxAgeHours?: number;
    retryDelayMs?: number;
    healthTimeoutMs?: number;
    healthAttempts?: number;
    staggerMs?: number;
  },
): Promise<{ qr: PairingQR; host: PairVerifyResponse }> {
  const fetchFn = deps?.fetchFn ?? fetch;
  const retryDelayMs = deps?.retryDelayMs ?? PAIRING_RETRY_DELAY_MS;
  const { qr: healthyQr } = await probeHostHealthWithFallback(qr, {
    fetchFn,
    timeoutMs: deps?.healthTimeoutMs,
    attempts: deps?.healthAttempts,
    retryDelayMs,
    staggerMs: deps?.staggerMs,
  });
  const host = await retryOnUnreachable(
    () => verifyPairing(healthyQr, PAIRING_TIMEOUT_MS, fetchFn, deps?.maxAgeHours),
    2,
    retryDelayMs,
  );
  return { qr: healthyQr, host };
}

export async function probePairingHost(
  qr: PairingQR,
  deps?: { fetchFn?: typeof fetch; maxAgeHours?: number; retryDelayMs?: number },
): Promise<PairVerifyResponse> {
  const resolved = await probePairingHostWithFallback(qr, deps);
  return resolved.host;
}

export async function pairWithHost(
  qr: PairingQR,
  deps?: {
    fetchFn?: typeof fetch;
    storage?: PairingStoreAdapter;
    maxAgeHours?: number;
    retryDelayMs?: number;
  },
): Promise<PairVerifyResponse> {
  const resolved = await probePairingHostWithFallback(qr, {
    fetchFn: deps?.fetchFn,
    maxAgeHours: deps?.maxAgeHours,
    retryDelayMs: deps?.retryDelayMs,
  });
  await savePairing(resolved.qr, deps?.storage);
  return resolved.host;
}
