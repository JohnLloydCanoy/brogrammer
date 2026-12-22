import {
  BUTTON_SIZE_STYLES,
  COLORS,
  COMMON_UI,
  TYPOGRAPHY,
  getButtonVariantStyle,
  type ButtonSize,
  type ButtonVariant,
} from "../theme";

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

describe("theme", () => {
  it("exports the exact official Brogrammer brand palette hexes", () => {
    expect(COLORS.bg).toBe("#0A0C09");
    expect(COLORS.surface).toBe("#1B1F1A");
    expect(COLORS.surfaceAlt).toBe("#3A506B");
    expect(COLORS.accent).toBe("#8CB31D");
    expect(COLORS.textOnAccent).toBe("#0B132B");
  });

  it("maps all ButtonVariant values to valid style tokens", () => {
    const variants: ButtonVariant[] = ["primary", "secondary", "danger", "ghost"];
    for (const variant of variants) {
      const style = getButtonVariantStyle(variant);
      expect(style.bg).toEqual(expect.any(String));
      expect(style.border).toEqual(expect.any(String));
      expect(style.text).toEqual(expect.any(String));
    }

    expect(getButtonVariantStyle("primary")).toEqual({
      bg: "#8CB31D",
      border: "#8CB31D",
      text: "#0B132B",
    });
    expect(getButtonVariantStyle("ghost")).toEqual({
      bg: "transparent",
      border: "transparent",
      text: "#8CB31D",
    });
  });

  it("maintains WCAG AA (>= 4.5:1) contrast on all filled button variants", () => {
    const filled: ButtonVariant[] = ["primary", "secondary", "danger"];
    for (const variant of filled) {
      const style = getButtonVariantStyle(variant);
      expect(contrastRatio(style.bg, style.text)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("exports non-empty color strings for every semantic token", () => {
    for (const [key, value] of Object.entries(COLORS)) {
      expect(typeof value).toBe("string");
      expect(value.trim().length).toBeGreaterThan(0);
      expect(key.length).toBeGreaterThan(0);
    }
  });

  it("defines button sizes, typography tokens, and shared COMMON_UI styles", () => {
    const sizes: ButtonSize[] = ["sm", "md"];
    for (const size of sizes) {
      expect(BUTTON_SIZE_STYLES[size].paddingVertical).toBeGreaterThan(0);
      expect(BUTTON_SIZE_STYLES[size].paddingHorizontal).toBeGreaterThan(0);
      expect(BUTTON_SIZE_STYLES[size].fontSize).toBeGreaterThan(0);
    }
    expect(TYPOGRAPHY.mono).toBe("monospace");
    expect(COMMON_UI.screen.backgroundColor).toBe(COLORS.bgDeep);
    expect(COMMON_UI.errorBanner.backgroundColor).toBe(COLORS.dangerBg);
    expect(COMMON_UI.countPillText.color).toBe(COLORS.accent);
  });
});
