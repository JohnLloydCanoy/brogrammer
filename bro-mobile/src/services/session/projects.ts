import type { DiscoveryBeacon, PairingQR } from "../../types/protocol";

export const LEGACY_PROJECT_PREFIX = "legacy:";
export const DEFAULT_MAX_SAVED_PROJECTS = 20;
export const DEFAULT_PROJECT_PROBE_TIMEOUT_MS = 1500;

export function isProjectOnline(
  projectId: string,
  activeProjectId: string | null,
  onlineProjectIds?: ReadonlySet<string>,
): boolean {
  return projectId === activeProjectId || Boolean(onlineProjectIds?.has(projectId));
}

export async function probeOnlineProjectIds(
  projects: readonly SavedProjectRecord[],
  options: {
    activeProjectId?: string | null;
    timeoutMs?: number;
    probeHealth: (qr: PairingQR, timeoutMs: number) => Promise<unknown>;
  },
): Promise<Set<string>> {
  const activeId = options.activeProjectId?.trim() || null;
  const timeoutMs = options.timeoutMs ?? DEFAULT_PROJECT_PROBE_TIMEOUT_MS;
  const online = new Set<string>();
  if (activeId) {
    online.add(activeId);
  }
  const toProbe = projects.filter((project) => project.projectId !== activeId);
  if (toProbe.length === 0) {
    return online;
  }
  const settled = await Promise.allSettled(
    toProbe.map((project) => options.probeHealth(project.qr, timeoutMs)),
  );
  for (let i = 0; i < settled.length; i += 1) {
    if (settled[i].status === "fulfilled") {
      online.add(toProbe[i].projectId);
    }
  }
  return online;
}

export interface SavedProjectRecord {
  projectId: string;
  hostId: string | null;
  projectName: string;
  qr: PairingQR;
  updatedAt: string;
}

export function isValidPairingQr(value: unknown): value is PairingQR {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const rec = value as Record<string, unknown>;
  if (typeof rec.ip !== "string" || !rec.ip.trim()) {
    return false;
  }
  if (
    typeof rec.port !== "number" ||
    !Number.isInteger(rec.port) ||
    rec.port < 1 ||
    rec.port > 65535
  ) {
    return false;
  }
  if (typeof rec.key !== "string" || rec.key.trim().length < 32) {
    return false;
  }
  if (
    rec.ips !== undefined &&
    (!Array.isArray(rec.ips) ||
      rec.ips.some((item) => typeof item !== "string" || !item.trim()))
  ) {
    return false;
  }
  if (
    rec.tls_fp !== undefined &&
    (typeof rec.tls_fp !== "string" || !/^[0-9a-fA-F]{64}$/.test(rec.tls_fp))
  ) {
    return false;
  }
  return true;
}

export function makeProjectKey(projectName: string, projectId?: string | null): string {
  const trimmedId = projectId?.trim() ?? "";
  if (trimmedId) {
    return trimmedId;
  }
  const trimmedName = projectName.trim();
  if (!trimmedName) {
    throw new Error("Project name or projectId is required.");
  }
  return `${LEGACY_PROJECT_PREFIX}${trimmedName}`;
}

export function sortProjectsNewestFirst(
  records: readonly SavedProjectRecord[],
): SavedProjectRecord[] {
  return [...records].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function upsertSavedProjectRecord(
  records: readonly SavedProjectRecord[],
  next: SavedProjectRecord,
  maxItems: number = DEFAULT_MAX_SAVED_PROJECTS,
): SavedProjectRecord[] {
  const trimmedId = next.projectId.trim();
  const trimmedName = next.projectName.trim();
  if (!trimmedId || !trimmedName) {
    throw new Error("Saved project record requires non-empty projectId and projectName.");
  }
  const isRealId = !trimmedId.startsWith(LEGACY_PROJECT_PREFIX);
  const legacyKey = `${LEGACY_PROJECT_PREFIX}${trimmedName}`;
  const normalized: SavedProjectRecord = {
    ...next,
    projectId: trimmedId,
    projectName: trimmedName,
    hostId: next.hostId?.trim() ? next.hostId.trim() : null,
  };

  // When a real projectId arrives, replace any legacy:<projectName> placeholder cleanly.
  const filtered = records.filter((item) => {
    if (item.projectId === trimmedId) {
      return false;
    }
    if (isRealId && item.projectId === legacyKey) {
      return false;
    }
    return true;
  });

  const sorted = sortProjectsNewestFirst([normalized, ...filtered]);
  return maxItems > 0 ? sorted.slice(0, maxItems) : [];
}

export function removeSavedProjectRecord(
  records: readonly SavedProjectRecord[],
  projectId: string,
): SavedProjectRecord[] {
  const trimmed = projectId.trim();
  if (!trimmed) {
    return [...records];
  }
  return records.filter((item) => item.projectId !== trimmed);
}

export function migrateLegacyProjectPairings(
  raw: Record<string, unknown>,
): Record<string, SavedProjectRecord> {
  const result: Record<string, SavedProjectRecord> = {};

  for (const [key, entry] of Object.entries(raw)) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      throw new Error(`Stored project pairing for "${key}" is corrupted.`);
    }
    const rec = entry as Record<string, unknown>;
    const isMigratedShape =
      "projectId" in rec || "projectName" in rec || "hostId" in rec;

    if (isMigratedShape) {
      const projectId = typeof rec.projectId === "string" ? rec.projectId.trim() : "";
      const projectName = typeof rec.projectName === "string" ? rec.projectName.trim() : "";
      const hostIdRaw = rec.hostId;
      const hostIdValid =
        hostIdRaw === null ||
        (typeof hostIdRaw === "string" && hostIdRaw.trim().length > 0);
      const updatedAt = typeof rec.updatedAt === "string" ? rec.updatedAt.trim() : "";

      if (
        !projectId ||
        !projectName ||
        !hostIdValid ||
        !isValidPairingQr(rec.qr) ||
        !updatedAt
      ) {
        throw new Error(`Stored project pairing for "${key}" is corrupted.`);
      }

      result[projectId] = {
        projectId,
        hostId: hostIdRaw === null ? null : (hostIdRaw as string).trim(),
        projectName,
        qr: rec.qr,
        updatedAt,
      };
      continue;
    }

    const updatedAt = typeof rec.updatedAt === "string" ? rec.updatedAt.trim() : "";
    if (!isValidPairingQr(rec.qr) || !updatedAt) {
      throw new Error(`Stored project pairing for "${key}" is corrupted.`);
    }
    const projectName = key.startsWith(LEGACY_PROJECT_PREFIX)
      ? key.slice(LEGACY_PROJECT_PREFIX.length).trim()
      : key.trim();
    if (!projectName) {
      throw new Error(`Stored project pairing for "${key}" is corrupted.`);
    }
    const projectId = `${LEGACY_PROJECT_PREFIX}${projectName}`;
    result[projectId] = {
      projectId,
      hostId: null,
      projectName,
      qr: rec.qr,
      updatedAt,
    };
  }

  return result;
}

export function applyVerifiedBeaconIpUpdate(
  records: readonly SavedProjectRecord[],
  beacon: Pick<DiscoveryBeacon, "host_id" | "project_id" | "ip" | "ips" | "port" | "tls_fp">,
  verifiedQr: PairingQR,
): { records: SavedProjectRecord[]; updated: SavedProjectRecord | null } {
  const existing = records.find(
    (item) =>
      item.projectId === beacon.project_id &&
      item.hostId !== null &&
      item.hostId === beacon.host_id,
  );
  if (!existing) {
    return { records: [...records], updated: null };
  }

  const tlsFp = beacon.tls_fp ?? verifiedQr.tls_fp;
  const nextQr: PairingQR = {
    ip: beacon.ip,
    port: beacon.port,
    key: verifiedQr.key,
    ...(beacon.ips && beacon.ips.length > 0 ? { ips: [...beacon.ips] } : {}),
    ...(tlsFp ? { tls_fp: tlsFp } : {}),
  };

  const updated: SavedProjectRecord = {
    ...existing,
    qr: nextQr,
    updatedAt: new Date().toISOString(),
  };

  return {
    records: upsertSavedProjectRecord(records, updated),
    updated,
  };
}
