import type {
  CommandsResponse,
  ContextMapResponse,
  CreateSkillRequest,
  CreateSkillResponse,
  HealthResponse,
  ModelsResponse,
  PairVerifyResponse,
  PairingQR,
  SessionsResponse,
  UsageResponse,
} from "../types/protocol";
import { savePairing, type PairingStoreAdapter } from "./storage";

const ALLOWED_QR_KEYS = new Set(["ip", "port", "key"]);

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

  return { ip, port, key };
}

export function buildHostBaseUrl(qr: Pick<PairingQR, "ip" | "port">): string {
  return `http://${qr.ip}:${qr.port}`;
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

async function readHttpErrorDetail(
  response: Response,
  path: string,
): Promise<string> {
  try {
    const body = (await response.json()) as { detail?: unknown } | null;
    if (body && typeof body.detail === "string" && body.detail.trim()) {
      return body.detail.trim();
    }
  } catch {
    // Non-JSON error body; fall back to status line below.
  }
  return `Host returned HTTP ${response.status} for ${path}.`;
}

async function requestJson<T>(
  qr: PairingQR,
  path: string,
  method: "GET" | "POST",
  timeoutMs: number,
  fetchFn: typeof fetch = fetch,
  body?: unknown,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const url = `${buildHostBaseUrl(qr)}${path}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${qr.key}`,
    Accept: "application/json",
  };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  try {
    const response = await fetchFn(url, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: controller.signal,
    });
    if (response.status === 401) {
      throw new PairingError(
        "unauthorized",
        "API key rejected by host. Re-scan the latest QR code.",
      );
    }
    if (!response.ok) {
      const detail = await readHttpErrorDetail(response, path);
      throw new PairingError("http_error", detail);
    }
    return (await response.json()) as T;
  } catch (err) {
    if (err instanceof PairingError) {
      throw err;
    }
    throw new PairingError(
      "unreachable",
      "Could not reach laptop host. Check same Wi-Fi / Firewall.",
    );
  } finally {
    clearTimeout(timer);
  }
}

export function fetchHealth(
  qr: PairingQR,
  timeoutMs = 2000,
  fetchFn: typeof fetch = fetch,
): Promise<HealthResponse> {
  return requestJson<HealthResponse>(qr, "/health", "GET", timeoutMs, fetchFn);
}

export function verifyPairing(
  qr: PairingQR,
  timeoutMs = 3000,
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
): Promise<ContextMapResponse> {
  return requestJson<ContextMapResponse>(qr, "/context-map", "GET", timeoutMs, fetchFn);
}

export function fetchModels(
  qr: PairingQR,
  options?: { refresh?: boolean; timeoutMs?: number; fetchFn?: typeof fetch },
): Promise<ModelsResponse> {
  const path = options?.refresh ? "/models?refresh=true" : "/models";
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
): Promise<UsageResponse> {
  return requestJson<UsageResponse>(qr, "/usage", "GET", timeoutMs, fetchFn);
}

export function fetchCommands(
  qr: PairingQR,
  timeoutMs = 4000,
  fetchFn: typeof fetch = fetch,
): Promise<CommandsResponse> {
  return requestJson<CommandsResponse>(qr, "/commands", "GET", timeoutMs, fetchFn);
}

export function createSkill(
  qr: PairingQR,
  payload: CreateSkillRequest,
  timeoutMs = 5000,
  fetchFn: typeof fetch = fetch,
): Promise<CreateSkillResponse> {
  return requestJson<CreateSkillResponse>(qr, "/skills", "POST", timeoutMs, fetchFn, payload);
}

export async function probePairingHost(
  qr: PairingQR,
  deps?: { fetchFn?: typeof fetch; maxAgeHours?: number },
): Promise<PairVerifyResponse> {
  const fetchFn = deps?.fetchFn ?? fetch;
  await fetchHealth(qr, 2000, fetchFn);
  return verifyPairing(qr, 3000, fetchFn, deps?.maxAgeHours);
}

export async function pairWithHost(
  qr: PairingQR,
  deps?: { fetchFn?: typeof fetch; storage?: PairingStoreAdapter; maxAgeHours?: number },
): Promise<PairVerifyResponse> {
  const verified = await probePairingHost(qr, {
    fetchFn: deps?.fetchFn,
    maxAgeHours: deps?.maxAgeHours,
  });
  await savePairing(qr, deps?.storage);
  return verified;
}
