jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import {
  LEGACY_PROJECT_PREFIX,
  applyVerifiedBeaconIpUpdate,
  makeProjectKey,
  migrateLegacyProjectPairings,
  removeSavedProjectRecord,
  sortProjectsNewestFirst,
  upsertSavedProjectRecord,
  type SavedProjectRecord,
} from "../services/session/projects";
import type { PairingQR } from "../types/protocol";

const KEY_A = "a".repeat(64);
const KEY_B = "b".repeat(64);
const QR_A: PairingQR = { ip: "192.168.1.10", port: 8765, key: KEY_A };
const QR_B: PairingQR = { ip: "192.168.1.20", port: 8766, key: KEY_B };

function makeRecord(overrides: Partial<SavedProjectRecord> = {}): SavedProjectRecord {
  return {
    projectId: "proj000000000001",
    hostId: "host0000000000000000000000000001",
    projectName: "brogrammer",
    qr: QR_A,
    updatedAt: "2026-12-22T09:00:00.000Z",
    ...overrides,
  };
}

describe("projects helpers", () => {
  it("builds project keys using projectId when present else legacy prefix", () => {
    expect(makeProjectKey("brogrammer", "abc123")).toBe("abc123");
    expect(makeProjectKey("brogrammer", "   ")).toBe(`${LEGACY_PROJECT_PREFIX}brogrammer`);
    expect(makeProjectKey("brogrammer", null)).toBe(`${LEGACY_PROJECT_PREFIX}brogrammer`);
    expect(() => makeProjectKey("   ", "")).toThrow();
  });

  it("sorts newest first and removes records by projectId", () => {
    const older = makeRecord({ projectId: "p1", updatedAt: "2026-12-20T00:00:00.000Z" });
    const newer = makeRecord({ projectId: "p2", updatedAt: "2026-12-22T00:00:00.000Z" });
    const sorted = sortProjectsNewestFirst([older, newer]);
    expect(sorted.map((r) => r.projectId)).toEqual(["p2", "p1"]);

    expect(removeSavedProjectRecord(sorted, "p2").map((r) => r.projectId)).toEqual(["p1"]);
    expect(removeSavedProjectRecord(sorted, "missing")).toHaveLength(2);
  });

  it("deduplicates by projectId, upgrades legacy entry when real projectId arrives, and caps length", () => {
    const legacy = makeRecord({
      projectId: `${LEGACY_PROJECT_PREFIX}brogrammer`,
      hostId: null,
      projectName: "brogrammer",
      updatedAt: "2026-12-21T00:00:00.000Z",
    });
    const other = makeRecord({
      projectId: "other00000000001",
      projectName: "other",
      updatedAt: "2026-12-21T12:00:00.000Z",
    });
    const upgraded = makeRecord({
      projectId: "real000000000001",
      projectName: "brogrammer",
      qr: QR_B,
      updatedAt: "2026-12-22T00:00:00.000Z",
    });

    const result = upsertSavedProjectRecord([legacy, other], upgraded);
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual(upgraded);
    expect(result.some((r) => r.projectId.startsWith(LEGACY_PROJECT_PREFIX))).toBe(false);

    const capped = upsertSavedProjectRecord(
      [other, makeRecord({ projectId: "old", projectName: "old", updatedAt: "2026-12-01T00:00:00.000Z" })],
      upgraded,
      2,
    );
    expect(capped.map((r) => r.projectId)).toEqual(["real000000000001", "other00000000001"]);
  });

  it("migrates legacy entries and passes through migrated entries while rejecting corrupted entries", () => {
    const migratedRecord = makeRecord({
      projectId: "real000000000001",
      projectName: "new-app",
    });
    const out = migrateLegacyProjectPairings({
      "old-app": { qr: QR_A, updatedAt: "2026-12-20T10:00:00.000Z" },
      real000000000001: migratedRecord,
    });

    expect(out[`${LEGACY_PROJECT_PREFIX}old-app`]).toEqual({
      projectId: `${LEGACY_PROJECT_PREFIX}old-app`,
      hostId: null,
      projectName: "old-app",
      qr: QR_A,
      updatedAt: "2026-12-20T10:00:00.000Z",
    });
    expect(out["real000000000001"]).toEqual(migratedRecord);

    expect(() =>
      migrateLegacyProjectPairings({ bad: { qr: { ip: "", port: 80, key: "short" }, updatedAt: "2026-12-20T10:00:00.000Z" } }),
    ).toThrow(/corrupted/i);
    expect(() =>
      migrateLegacyProjectPairings({
        bad: { projectId: "p1", hostId: "", projectName: "x", qr: QR_A, updatedAt: "2026-12-20T10:00:00.000Z" },
      }),
    ).toThrow(/corrupted/i);
  });

  it("updates saved QR IP/ips/port only when both projectId and hostId match", () => {
    const saved = makeRecord({
      projectId: "proj-match",
      hostId: "host-match",
      qr: { ip: "192.168.1.10", ips: ["10.0.0.1"], port: 8765, key: KEY_A },
    });

    const wrongHost = applyVerifiedBeaconIpUpdate(
      [saved],
      { host_id: "host-other", project_id: "proj-match", ip: "192.168.1.99", port: 9000 },
      QR_A,
    );
    expect(wrongHost.updated).toBeNull();
    expect(wrongHost.records[0].qr.ip).toBe("192.168.1.10");

    const wrongProject = applyVerifiedBeaconIpUpdate(
      [saved],
      { host_id: "host-match", project_id: "proj-other", ip: "192.168.1.99", port: 9000 },
      QR_A,
    );
    expect(wrongProject.updated).toBeNull();

    const matched = applyVerifiedBeaconIpUpdate(
      [saved],
      {
        host_id: "host-match",
        project_id: "proj-match",
        ip: "192.168.1.99",
        ips: ["10.0.0.2"],
        port: 9000,
      },
      QR_B,
    );
    expect(matched.updated).not.toBeNull();
    expect(matched.updated?.qr).toEqual({
      ip: "192.168.1.99",
      ips: ["10.0.0.2"],
      port: 9000,
      key: KEY_B,
    });
    expect(matched.records[0].qr.ip).toBe("192.168.1.99");
  });
});
