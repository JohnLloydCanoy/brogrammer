import type { DiscoveryBeacon } from "../../types/protocol";

export const RADAR_PIN_ANCHORS: ReadonlyArray<{ xPct: number; yPct: number }> = [
  { xPct: 73, yPct: 17 },
  { xPct: 17, yPct: 54 },
  { xPct: 68, yPct: 83 },
  { xPct: 24, yPct: 20 },
  { xPct: 82, yPct: 50 },
  { xPct: 28, yPct: 84 },
];

export interface RadarPinPosition {
  key: string;
  beacon: DiscoveryBeacon;
  left: number;
  top: number;
}

export interface PinSlotCell {
  index: number;
  digit: string;
  filled: boolean;
  active: boolean;
}

export function getBeaconKey(
  beacon: Pick<DiscoveryBeacon, "project_id" | "session_boot_id">,
): string {
  return `${beacon.project_id}:${beacon.session_boot_id}`;
}

export function computeRadarPinPositions(
  beacons: readonly DiscoveryBeacon[],
  radarSize: number,
): RadarPinPosition[] {
  return beacons.map((beacon, index) => {
    let left: number;
    let top: number;
    if (index < RADAR_PIN_ANCHORS.length) {
      const anchor = RADAR_PIN_ANCHORS[index];
      left = Math.round((anchor.xPct / 100) * radarSize);
      top = Math.round((anchor.yPct / 100) * radarSize);
    } else {
      const angleRad = (((index - RADAR_PIN_ANCHORS.length) * 60 + 15) * Math.PI) / 180;
      const radius = 0.38 * radarSize;
      left = Math.round(radarSize / 2 + radius * Math.cos(angleRad));
      top = Math.round(radarSize / 2 + radius * Math.sin(angleRad));
    }
    return {
      key: getBeaconKey(beacon),
      beacon,
      left,
      top,
    };
  });
}

export function sanitizePinInput(value: string): string {
  return value.replace(/[^0-9]/g, "").slice(0, 6);
}

export function buildPinSlotCells(pin: string, focused: boolean): PinSlotCell[] {
  const cells: PinSlotCell[] = [];
  for (let i = 0; i < 6; i += 1) {
    const digit = pin[i] ?? "";
    cells.push({
      index: i,
      digit,
      filled: digit.length > 0,
      active: focused && i === pin.length && pin.length < 6,
    });
  }
  return cells;
}
