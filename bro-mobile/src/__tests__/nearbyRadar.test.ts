import { HOME_THEMES } from "../constants/homeThemes";
import {
  RADAR_PIN_ANCHORS,
  buildPinSlotCells,
  computeRadarPinPositions,
  getBeaconKey,
  sanitizePinInput,
} from "../services/ui/nearbyRadar";
import type { DiscoveryBeacon } from "../types/protocol";

function makeBeacon(index: number): DiscoveryBeacon {
  return {
    v: 1,
    app: "brogrammer",
    host_id: `host-${index}`,
    host_name: `Host-${index}`,
    project_id: `proj-${index}`,
    project_name: `project-${index}`,
    ip: `192.168.1.${10 + index}`,
    port: 8765,
    session_boot_id: `boot-${index}`,
    ts: 1700000000,
    auth_tag: "deadbeef",
    tls_fp: "A49F2C810E7B",
  };
}

describe("nearbyRadar helpers", () => {
  it("positions first 3 beacons at the exact sandbox radar anchors", () => {
    const beacons = [makeBeacon(1), makeBeacon(2), makeBeacon(3)];
    const positions = computeRadarPinPositions(beacons, 204);
    expect(positions).toHaveLength(3);
    expect(positions[0]).toMatchObject({
      key: getBeaconKey(beacons[0]),
      left: Math.round((RADAR_PIN_ANCHORS[0].xPct / 100) * 204),
      top: Math.round((RADAR_PIN_ANCHORS[0].yPct / 100) * 204),
    });
    expect(positions[1]).toMatchObject({
      key: getBeaconKey(beacons[1]),
      left: Math.round((RADAR_PIN_ANCHORS[1].xPct / 100) * 204),
      top: Math.round((RADAR_PIN_ANCHORS[1].yPct / 100) * 204),
    });
    expect(positions[2]).toMatchObject({
      key: getBeaconKey(beacons[2]),
      left: Math.round((RADAR_PIN_ANCHORS[2].xPct / 100) * 204),
      top: Math.round((RADAR_PIN_ANCHORS[2].yPct / 100) * 204),
    });
  });

  it("places beacons beyond the 6 fixed anchors around the outer ring", () => {
    const beacons = Array.from({ length: 8 }, (_, idx) => makeBeacon(idx));
    const positions = computeRadarPinPositions(beacons, 200);
    expect(positions).toHaveLength(8);
    expect(new Set(positions.map((p) => p.key)).size).toBe(8);
    for (const pos of positions) {
      expect(pos.left).toBeGreaterThan(0);
      expect(pos.left).toBeLessThan(200);
      expect(pos.top).toBeGreaterThan(0);
      expect(pos.top).toBeLessThan(200);
    }
  });

  it("sanitizes PIN input to at most 6 ASCII digits", () => {
    expect(sanitizePinInput("48-29 1099")).toBe("482910");
    expect(sanitizePinInput("abc")).toBe("");
    expect(sanitizePinInput("123")).toBe("123");
  });

  it("builds 6 slot cells with accurate filled and active flags", () => {
    const emptyFocused = buildPinSlotCells("", true);
    expect(emptyFocused).toHaveLength(6);
    expect(emptyFocused[0]).toEqual({ index: 0, digit: "", filled: false, active: true });
    expect(emptyFocused[1]).toEqual({ index: 1, digit: "", filled: false, active: false });

    const partial = buildPinSlotCells("48", true);
    expect(partial[0]).toEqual({ index: 0, digit: "4", filled: true, active: false });
    expect(partial[1]).toEqual({ index: 1, digit: "8", filled: true, active: false });
    expect(partial[2]).toEqual({ index: 2, digit: "", filled: false, active: true });

    const full = buildPinSlotCells("482910", true);
    expect(full.every((cell) => cell.filled && !cell.active)).toBe(true);

    const unfocused = buildPinSlotCells("4", false);
    expect(unfocused.every((cell) => !cell.active)).toBe(true);
  });

  it("defines non-empty radar tokens for Ink Grid and Kong Grid", () => {
    for (const theme of [HOME_THEMES.inkGrid, HOME_THEMES.kongGrid]) {
      expect(theme.radarRing.length).toBeGreaterThan(0);
      expect(theme.radarRingOuter.length).toBeGreaterThan(0);
      expect(theme.radarSweepA.length).toBeGreaterThan(0);
      expect(theme.radarFill.length).toBeGreaterThan(0);
    }
  });
});
