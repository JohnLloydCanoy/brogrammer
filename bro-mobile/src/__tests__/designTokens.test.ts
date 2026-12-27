import {
  BUTTON_TOKENS,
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
  TOUCH,
  getFontFamilies,
  getMinTouchTarget,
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

describe("Kong Grid design tokens", () => {
  it("defines monotonically increasing luminance across carbon surface levels 0..4", () => {
    const luminances = SURFACE_ORDER.map(relativeLuminance);
    for (let i = 1; i < luminances.length; i += 1) {
      expect(luminances[i]).toBeGreaterThan(luminances[i - 1]);
    }
    expect(SURFACE_LEVELS.level0).toBe(SURFACES.canvas);
    expect(SURFACE_LEVELS.level4).toBe(SURFACES.highlight);
  });

  it("maintains WCAG AA (>= 4.5:1) contrast for all readable text tokens on surfaces 0..3", () => {
    const baseSurfaces = SURFACE_ORDER.slice(0, 4);
    const textTokens = [
      PALETTE.textPrimary,
      PALETTE.textSecondary,
      PALETTE.textMuted,
      PALETTE.accentText,
      PALETTE.infoText,
      PALETTE.successText,
      PALETTE.warningText,
      PALETTE.dangerText,
      PALETTE.providerShell,
      PALETTE.providerAgy,
      PALETTE.providerClaude,
      PALETTE.providerCodex,
    ];

    for (const fg of textTokens) {
      for (const bg of baseSurfaces) {
        expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
      }
    }

    for (const fg of [PALETTE.textPrimary, PALETTE.textSecondary, PALETTE.textMuted]) {
      expect(contrastRatio(fg, SURFACES.highlight)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("maintains WCAG AA (>= 4.5:1) contrast on filled buttons and muted semantic badges", () => {
    const filledVariants = ["primary", "secondary", "danger"] as const;
    for (const variant of filledVariants) {
      const style = BUTTON_TOKENS.variants[variant];
      expect(contrastRatio(style.bg, style.text)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(style.pressedBg, style.text)).toBeGreaterThanOrEqual(4.5);
    }

    const badgePairs: ReadonlyArray<readonly [string, string]> = [
      [PALETTE.accentMuted, PALETTE.accentText],
      [PALETTE.infoMuted, PALETTE.infoText],
      [PALETTE.warningMuted, PALETTE.warningText],
      [PALETTE.dangerMuted, PALETTE.dangerText],
      [PALETTE.diffAddBg, PALETTE.diffAddText],
      [PALETTE.diffDelBg, PALETTE.diffDelText],
    ];
    for (const [bg, fg] of badgePairs) {
      expect(contrastRatio(bg, fg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("maintains non-text UI contrast (>= 3.0:1) for strong and focus borders on surfaces 0..3", () => {
    const baseSurfaces = SURFACE_ORDER.slice(0, 4);
    for (const bg of baseSurfaces) {
      expect(contrastRatio(PALETTE.borderStrong, bg)).toBeGreaterThanOrEqual(3.0);
      expect(contrastRatio(PALETTE.borderFocus, bg)).toBeGreaterThanOrEqual(3.0);
    }
  });

  it("enforces sharp pixel-brutalist radii, 4dp/8dp spacing, and >= 8dp touch gaps", () => {
    for (const [key, value] of Object.entries(SPACING)) {
      if (key === "xxs") {
        expect(value).toBe(2);
      } else {
        expect(value % 4).toBe(0);
      }
    }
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
