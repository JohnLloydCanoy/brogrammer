import {
  BUTTON_TOKENS,
  DEFAULT_THEME_ID,
  DESIGN_SYSTEM,
  FLATLIST_PERF,
  FONT_FAMILY,
  LAYOUT,
  PALETTE,
  RADII,
  SPACING,
  SURFACES,
  SURFACE_LEVELS,
  SURFACE_ORDER,
  SURFACE_STYLES,
  TEXT_STYLES,
  THEME_PRESETS,
  TOUCH,
  getFontFamilies,
  getMinTouchTarget,
  getThemePreset,
} from "../components/ui/tokens";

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

describe("Brogrammer design tokens (Ink Grid default + Kong Grid alternate)", () => {
  it("defaults top-level tokens to the Ink Grid inverted monochrome preset", () => {
    expect(DEFAULT_THEME_ID).toBe("inkGrid");
    expect(getThemePreset()).toBe(THEME_PRESETS.inkGrid);
    expect(getThemePreset("kongGrid")).toBe(THEME_PRESETS.kongGrid);
    expect(SURFACES).toBe(THEME_PRESETS.inkGrid.surfaces);
    expect(PALETTE).toBe(THEME_PRESETS.inkGrid.palette);
    expect(SURFACE_LEVELS.level0).toBe("#111111");
    expect(PALETTE.accent).toBe("#EFEFEF");
    expect(BUTTON_TOKENS.variants.primary.bg).toBe("#EFEFEF");
    expect(BUTTON_TOKENS.variants.primary.text).toBe("#111111");
    expect(DESIGN_SYSTEM.defaultThemeId).toBe("inkGrid");
    expect(DESIGN_SYSTEM.themePresets).toBe(THEME_PRESETS);
  });

  it.each(Object.values(THEME_PRESETS))(
    "maintains monotonic luminance and WCAG AA contrast for preset '$id'",
    (preset) => {
      const { surfaces, palette } = preset;
      const order = [
        surfaces.canvas,
        surfaces.well,
        surfaces.card,
        surfaces.elevated,
        surfaces.highlight,
      ];
      const luminances = order.map(relativeLuminance);
      for (let i = 1; i < luminances.length; i += 1) {
        expect(luminances[i]).toBeGreaterThan(luminances[i - 1]);
      }

      const baseSurfaces = order.slice(0, 4);
      const textTokens = [
        palette.textPrimary,
        palette.textSecondary,
        palette.textMuted,
        palette.accentText,
        palette.infoText,
        palette.successText,
        palette.warningText,
        palette.dangerText,
        palette.providerShell,
        palette.providerAgy,
        palette.providerClaude,
        palette.providerCodex,
      ];

      for (const fg of textTokens) {
        for (const bg of baseSurfaces) {
          expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
        }
      }

      for (const fg of [palette.textPrimary, palette.textSecondary, palette.textMuted]) {
        expect(contrastRatio(fg, surfaces.highlight)).toBeGreaterThanOrEqual(4.5);
      }

      expect(contrastRatio(palette.accent, palette.onAccent)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.accentPressed, palette.onAccent)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.danger, palette.onDanger)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.dangerPressed, palette.onDanger)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(surfaces.highlight, palette.textPrimary)).toBeGreaterThanOrEqual(4.5);

      const badgePairs: ReadonlyArray<readonly [string, string]> = [
        [palette.accentMuted, palette.accentText],
        [palette.infoMuted, palette.infoText],
        [palette.warningMuted, palette.warningText],
        [palette.dangerMuted, palette.dangerText],
        [palette.diffAddBg, palette.diffAddText],
        [palette.diffDelBg, palette.diffDelText],
      ];
      for (const [bg, fg] of badgePairs) {
        expect(contrastRatio(bg, fg)).toBeGreaterThanOrEqual(4.5);
      }

      for (const bg of baseSurfaces) {
        expect(contrastRatio(palette.borderStrong, bg)).toBeGreaterThanOrEqual(3.0);
        expect(contrastRatio(palette.borderFocus, bg)).toBeGreaterThanOrEqual(3.0);
        expect(contrastRatio(palette.borderAccent, bg)).toBeGreaterThanOrEqual(3.0);
      }
    },
  );

  it("enforces sharp pixel-brutalist radii, 4dp/8dp spacing, and >= 8dp touch gaps", () => {
    for (const [key, value] of Object.entries(SPACING)) {
      if (key === "xxs") {
        expect(value).toBe(2);
      } else {
        expect(value % 4).toBe(0);
      }
    }
    expect(SURFACE_ORDER).toHaveLength(5);
    expect(RADII.none).toBe(0);
    expect(RADII.xs).toBe(2);
    expect(RADII.sm).toBe(4);
    expect(RADII.md).toBe(6);
    expect(RADII.lg).toBe(8);
    expect(RADII.pill).toBe(999);
    expect(SURFACE_STYLES.card.borderRadius).toBe(RADII.none);
    expect(SURFACE_STYLES.composerPill.borderRadius).toBe(RADII.sm);
    expect(TOUCH.minGap).toBeGreaterThanOrEqual(8);
    expect(LAYOUT.screenPaddingX).toBe(SPACING.lg);
  });

  it("enforces 48dp Android and 44pt iOS minimum touch target invariants", () => {
    expect(TOUCH.minTargetAndroid).toBeGreaterThanOrEqual(48);
    expect(TOUCH.minTargetIos).toBeGreaterThanOrEqual(44);
    expect(getMinTouchTarget("android")).toBe(48);
    expect(getMinTouchTarget("ios")).toBe(44);
    expect(
      TOUCH.compactVisual + TOUCH.hitSlopSm.top + TOUCH.hitSlopSm.bottom,
    ).toBeGreaterThanOrEqual(48);
    expect(BUTTON_TOKENS.sizes.md.minHeight).toBeGreaterThanOrEqual(48);
    expect(BUTTON_TOKENS.sizes.sm.minHeight).toBeGreaterThanOrEqual(44);
  });

  it("uses monospace for metadata/code variants and tabular numerals for code", () => {
    for (const style of Object.values(TEXT_STYLES)) {
      expect(typeof style.fontSize).toBe("number");
      expect(typeof style.lineHeight).toBe("number");
      expect((style.lineHeight as number) >= (style.fontSize as number)).toBe(true);
    }

    expect(TEXT_STYLES.label.fontFamily).toBe(FONT_FAMILY.mono);
    expect(TEXT_STYLES.micro.fontFamily).toBe(FONT_FAMILY.mono);
    expect(TEXT_STYLES.code.fontFamily).toBe(FONT_FAMILY.mono);
    expect(TEXT_STYLES.codeSm.fontFamily).toBe(FONT_FAMILY.mono);
    expect(TEXT_STYLES.code.fontVariant).toEqual(["tabular-nums"]);
    expect(TEXT_STYLES.codeSm.fontVariant).toEqual(["tabular-nums"]);

    expect(getFontFamilies("android").mono).toBe("monospace");
    expect(getFontFamilies("ios").mono).toBe("Menlo");
  });

  it("defines positive FlatList performance defaults and aggregate DESIGN_SYSTEM export", () => {
    expect(FLATLIST_PERF.initialNumToRender).toBeGreaterThan(0);
    expect(FLATLIST_PERF.maxToRenderPerBatch).toBeGreaterThan(0);
    expect(FLATLIST_PERF.windowSize).toBeGreaterThan(0);
    expect(FLATLIST_PERF.updateCellsBatchingPeriod).toBeGreaterThan(0);
    expect(FLATLIST_PERF.scrollEventThrottle).toBe(16);
    expect(FLATLIST_PERF.removeClippedSubviews).toBe(true);

    expect(DESIGN_SYSTEM.surfaces).toBe(SURFACES);
    expect(DESIGN_SYSTEM.palette).toBe(PALETTE);
    expect(DESIGN_SYSTEM.flatListPerf).toBe(FLATLIST_PERF);
  });
});
