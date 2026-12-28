import { HOME_THEMES } from "../constants/homeThemes";
import { clampQuotaPercent, resolveQuotaTone } from "../services/ui/quotaTone";

describe("quotaTone helpers", () => {
  it("clamps and rounds quota percentages into [0, 100]", () => {
    expect(clampQuotaPercent(-5)).toBe(0);
    expect(clampQuotaPercent(0)).toBe(0);
    expect(clampQuotaPercent(24.6)).toBe(25);
    expect(clampQuotaPercent(72.4)).toBe(72);
    expect(clampQuotaPercent(105)).toBe(100);
  });

  it.each([HOME_THEMES.inkGrid, HOME_THEMES.kongGrid])(
    "resolves semantic threshold colors for theme '$id'",
    (palette) => {
      expect(resolveQuotaTone(0, palette)).toEqual({
        barColor: palette.dangerBorder,
        textColor: palette.dangerText,
      });
      expect(resolveQuotaTone(9, palette)).toEqual({
        barColor: palette.dangerBorder,
        textColor: palette.dangerText,
      });
      expect(resolveQuotaTone(10, palette)).toEqual({
        barColor: palette.warning,
        textColor: palette.warningText,
      });
      expect(resolveQuotaTone(24, palette)).toEqual({
        barColor: palette.warning,
        textColor: palette.warningText,
      });
      expect(resolveQuotaTone(25, palette)).toEqual({
        barColor: palette.success,
        textColor: palette.successText,
      });
      expect(resolveQuotaTone(100, palette)).toEqual({
        barColor: palette.success,
        textColor: palette.successText,
      });
    },
  );
});
