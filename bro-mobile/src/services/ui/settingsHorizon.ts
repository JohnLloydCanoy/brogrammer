import type { PixelRect } from "./homeHeroLoop";

export const SETTINGS_HORIZON_CELL = 6;
export const SETTINGS_HORIZON_ROWS = 2;
export const SETTINGS_HORIZON_HEIGHT = SETTINGS_HORIZON_CELL * SETTINGS_HORIZON_ROWS;

const HORIZON_PERIOD = 58;
const HORIZON_PATTERN: readonly PixelRect[] = [
  { x: 2, y: 1, width: 5, height: 1 },
  { x: 4, y: 0, width: 2, height: 1 },
  { x: 12, y: 1, width: 7, height: 1 },
  { x: 15, y: 0, width: 3, height: 1 },
  { x: 24, y: 1, width: 8, height: 1 },
  { x: 27, y: 0, width: 2, height: 1 },
  { x: 37, y: 1, width: 6, height: 1 },
  { x: 39, y: 0, width: 2, height: 1 },
  { x: 48, y: 1, width: 8, height: 1 },
  { x: 51, y: 0, width: 3, height: 1 },
];

export interface SettingsHorizonGeometry {
  cols: number;
  accentRects: readonly PixelRect[];
}

export function buildSettingsHorizonRects(widthPx: number): SettingsHorizonGeometry {
  const safeWidth = Number.isFinite(widthPx) && widthPx > 0 ? widthPx : 348;
  const cols = Math.max(1, Math.ceil(safeWidth / SETTINGS_HORIZON_CELL));
  const accentRects: PixelRect[] = [];

  for (let offset = 0; offset < cols; offset += HORIZON_PERIOD) {
    for (const rect of HORIZON_PATTERN) {
      const x = offset + rect.x;
      if (x >= cols) {
        continue;
      }
      const width = Math.min(rect.width, cols - x);
      accentRects.push({ x, y: rect.y, width, height: rect.height });
    }
  }

  return { cols, accentRects };
}
