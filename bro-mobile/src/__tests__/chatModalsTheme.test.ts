import {
  HOME_FONTS,
  HOME_THEMES,
  resolveHomeTheme,
  type UiThemeId,
} from "../constants/homeThemes";

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const num = Number.parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function relativeLuminance(hex: string): number {
  const channels = hexToRgb(hex).map((v) => {
    const srgb = v / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("chat modals theme and WCAG contrast", () => {
  it("resolves inkGrid, kongGrid, and falls back to inkGrid for invalid input", () => {
    expect(resolveHomeTheme("inkGrid")).toBe(HOME_THEMES.inkGrid);
    expect(resolveHomeTheme("kongGrid")).toBe(HOME_THEMES.kongGrid);
    expect(resolveHomeTheme("unknown" as UiThemeId)).toBe(HOME_THEMES.inkGrid);
  });

  it.each(["inkGrid", "kongGrid"] as const)(
    "meets WCAG AA (>= 4.5:1) contrast for all chat modal surface pairs in '%s'",
    (themeId) => {
      const palette = resolveHomeTheme(themeId);
      const pairs: ReadonlyArray<readonly [string, string, string]> = [
        ["elevated / textPrimary", palette.elevated, palette.textPrimary],
        ["elevated / textSecondary", palette.elevated, palette.textSecondary],
        ["elevated / textMuted", palette.elevated, palette.textMuted],
        ["well / textPrimary", palette.well, palette.textPrimary],
        ["well / textSecondary", palette.well, palette.textSecondary],
        ["well / textMuted", palette.well, palette.textMuted],
        ["well / accentText", palette.well, palette.accentText],
        ["card / textPrimary", palette.card, palette.textPrimary],
        ["card / textSecondary", palette.card, palette.textSecondary],
        ["card / textMuted", palette.card, palette.textMuted],
        ["card / accentText", palette.card, palette.accentText],
        ["warningMuted / warningText", palette.warningMuted, palette.warningText],
        ["dangerMuted / dangerText", palette.dangerMuted, palette.dangerText],
        ["danger / onDanger", palette.danger, palette.onDanger],
        ["accent / onAccent", palette.accent, palette.onAccent],
        ["infoMuted / infoText", palette.infoMuted, palette.infoText],
        ["canvas / textSecondary", palette.canvas, palette.textSecondary],
      ];

      for (const [label, bg, fg] of pairs) {
        expect({ label, ratio: contrastRatio(bg, fg) }).toEqual({
          label,
          ratio: expect.any(Number),
        });
        expect(contrastRatio(bg, fg)).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it("defines non-empty HOME_FONTS family names", () => {
    for (const fontName of Object.values(HOME_FONTS)) {
      expect(typeof fontName).toBe("string");
      expect(fontName.trim().length).toBeGreaterThan(0);
    }
  });
});
