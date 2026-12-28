import { HOME_THEMES } from "../constants/homeThemes";
import {
  buildSettingsHorizonRects,
  SETTINGS_HORIZON_CELL,
  SETTINGS_HORIZON_HEIGHT,
  SETTINGS_HORIZON_ROWS,
} from "../services/ui/settingsHorizon";

describe("settingsHorizon geometry", () => {
  it("keeps horizon dimensions locked to true 6x6 squares across 2 rows", () => {
    expect(SETTINGS_HORIZON_CELL).toBe(6);
    expect(SETTINGS_HORIZON_ROWS).toBe(2);
    expect(SETTINGS_HORIZON_HEIGHT).toBe(12);
  });

  it.each([348, 360, 412, 12, 0, Number.NaN])(
    "produces bounded positive integer rects for width=%s",
    (widthPx) => {
      const { cols, accentRects } = buildSettingsHorizonRects(widthPx);
      expect(cols).toBeGreaterThanOrEqual(1);
      if (cols > 2) {
        expect(accentRects.length).toBeGreaterThan(0);
      } else {
        expect(accentRects.length).toBe(0);
      }

      for (const rect of accentRects) {
        expect(Number.isInteger(rect.x)).toBe(true);
        expect(Number.isInteger(rect.y)).toBe(true);
        expect(Number.isInteger(rect.width)).toBe(true);
        expect(Number.isInteger(rect.height)).toBe(true);
        expect(rect.x).toBeGreaterThanOrEqual(0);
        expect(rect.y).toBeGreaterThanOrEqual(0);
        expect(rect.width).toBeGreaterThan(0);
        expect(rect.height).toBeGreaterThan(0);
        expect(rect.x + rect.width).toBeLessThanOrEqual(cols);
        expect(rect.y + rect.height).toBeLessThanOrEqual(SETTINGS_HORIZON_ROWS);
      }
    },
  );
});

describe("HOME_THEMES Settings palette contract", () => {
  const requiredKeys = [
    "info",
    "infoMuted",
    "infoText",
    "warning",
    "warningMuted",
    "warningText",
    "danger",
    "dangerPressed",
    "onDanger",
    "dockFooterBg",
    "switchThumbOn",
    "switchThumbOff",
  ] as const;

  it.each(["inkGrid", "kongGrid"] as const)(
    "defines all required Settings tokens on %s",
    (themeId) => {
      const palette = HOME_THEMES[themeId];
      for (const key of requiredKeys) {
        expect(typeof palette[key]).toBe("string");
        expect(palette[key].length).toBeGreaterThan(0);
      }
    },
  );
});
