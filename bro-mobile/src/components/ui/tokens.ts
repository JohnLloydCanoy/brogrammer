import type { Insets, TextStyle, ViewStyle } from "react-native";

/**
 * Brogrammer official design system tokens.
 *
 * Two locked dark themes share one structural system (Pixel Gorilla mascot,
 * sharp 0–4dp pixel-brutalist geometry, 4/8dp spacing, 48dp Android targets,
 * and fast FlatList scrolling):
 * - **Default:** `inkGrid` (Inverted Monochrome — `sample/white/inverted/`)
 * - **Alternate:** `kongGrid` (Acid-Lime Carbon — `sample/obsidian-terminal-preview.jpg`)
 *
 * Pure TypeScript, React Native StyleSheet-ready constants. Runtime imports
 * from `react-native` are intentionally avoided so tokens remain testable
 * in Jest's `node` environment.
 *
 * Note: Legacy `bro-mobile/src/theme.ts` remains untouched until screens and
 * components are migrated in dedicated passes.
 */

export type ThemePresetId = "inkGrid" | "kongGrid";

export const DEFAULT_THEME_ID: ThemePresetId = "inkGrid";

export interface ThemeSurfaces {
  readonly canvas: string;
  readonly well: string;
  readonly card: string;
  readonly elevated: string;
  readonly highlight: string;
}

export interface ThemeScrims {
  readonly modal: string;
  readonly camera: string;
  readonly pill: string;
}

export interface ThemePalette extends ThemeSurfaces {
  readonly scrimModal: string;
  readonly scrimCamera: string;
  readonly scrimPill: string;

  readonly borderSubtle: string;
  readonly borderDefault: string;
  readonly borderStrong: string;
  readonly borderFocus: string;
  readonly borderAccent: string;

  readonly textPrimary: string;
  readonly textSecondary: string;
  readonly textMuted: string;
  readonly textDisabled: string;

  readonly accent: string;
  readonly accentPressed: string;
  readonly accentMuted: string;
  readonly accentText: string;
  readonly onAccent: string;

  readonly info: string;
  readonly infoPressed: string;
  readonly infoMuted: string;
  readonly infoText: string;
  readonly onInfo: string;

  readonly success: string;
  readonly successMuted: string;
  readonly successText: string;
  readonly onSuccess: string;

  readonly warning: string;
  readonly warningMuted: string;
  readonly warningText: string;
  readonly onWarning: string;

  readonly danger: string;
  readonly dangerPressed: string;
  readonly dangerMuted: string;
  readonly dangerBorder: string;
  readonly dangerText: string;
  readonly onDanger: string;

  readonly terminalBg: string;
  readonly codeBg: string;
  readonly inlineCodeBg: string;
  readonly diffAddBg: string;
  readonly diffAddText: string;
  readonly diffDelBg: string;
  readonly diffDelText: string;

  readonly providerShell: string;
  readonly providerAgy: string;
  readonly providerClaude: string;
  readonly providerCodex: string;

  readonly voiceListening: string;
  readonly voiceProcessing: string;
  readonly voiceSpeaking: string;
}

export interface ThemePreset {
  readonly id: ThemePresetId;
  readonly label: string;
  readonly surfaces: ThemeSurfaces;
  readonly scrims: ThemeScrims;
  readonly palette: ThemePalette;
}

const INK_GRID_SURFACES: ThemeSurfaces = {
  /** Level 0: matte carbon-black root canvas, OLED gutter. */
  canvas: "#111111",
  /** Level 1: recessed charcoal code blocks, tab strip, log wells. */
  well: "#191919",
  /** Level 2: modular neutral cards, session header, command bar, drawer body. */
  card: "#1F1F1F",
  /** Level 3: modal sheets, dialogs, ActionMenu, SuggestionTray, LiveVoiceDock. */
  elevated: "#262626",
  /** Level 4: pressed states, secondary button fills, active chips. */
  highlight: "#303030",
};

const INK_GRID_SCRIMS: ThemeScrims = {
  modal: "rgba(6, 6, 6, 0.80)",
  camera: "rgba(17, 17, 17, 0.64)",
  pill: "rgba(25, 25, 25, 0.90)",
};

const INK_GRID_PALETTE: ThemePalette = {
  ...INK_GRID_SURFACES,
  scrimModal: INK_GRID_SCRIMS.modal,
  scrimCamera: INK_GRID_SCRIMS.camera,
  scrimPill: INK_GRID_SCRIMS.pill,

  // Borders — crisp architectural hairlines, never nested
  borderSubtle: "#2B2B2B",
  borderDefault: "#3D3D3D",
  borderStrong: "#7A7A7A",
  borderFocus: "#60A5FA",
  borderAccent: "#EFEFEF",

  // Text — WCAG AA (>= 4.5:1) across L0–L4
  textPrimary: "#F0F0F0",
  textSecondary: "#C7C7C7",
  textMuted: "#9E9E9E",
  textDisabled: "#666666",

  // Primary accent (Chalk White — inverted monochrome hero block)
  accent: "#EFEFEF",
  accentPressed: "#D6D6D6",
  accentMuted: "#262626",
  accentText: "#EFEFEF",
  onAccent: "#111111",

  // Info (restrained focus blue)
  info: "#60A5FA",
  infoPressed: "#3B82F6",
  infoMuted: "#17253D",
  infoText: "#93C5FD",
  onInfo: "#081426",

  // Success
  success: "#22C55E",
  successMuted: "#122B1A",
  successText: "#86EFAC",
  onSuccess: "#04150B",

  // Warning
  warning: "#F5B73B",
  warningMuted: "#33280B",
  warningText: "#FDE047",
  onWarning: "#171003",

  // Danger (#C81E1E gives 5.24:1 on #FEF2F2; #DC2626 would fail AA at 4.41:1)
  danger: "#C81E1E",
  dangerPressed: "#991B1B",
  dangerMuted: "#331414",
  dangerBorder: "#F87171",
  dangerText: "#FCA5A5",
  onDanger: "#FEF2F2",

  // Terminal / Code / Diff
  terminalBg: "#0D0D0D",
  codeBg: "#191919",
  inlineCodeBg: "#262626",
  diffAddBg: "#122B1A",
  diffAddText: "#86EFAC",
  diffDelBg: "#331414",
  diffDelText: "#FCA5A5",

  // CLI Providers
  providerShell: "#93C5FD",
  providerAgy: "#EFEFEF",
  providerClaude: "#FDE047",
  providerCodex: "#86EFAC",

  // Voice Assistant States
  voiceListening: "#EFEFEF",
  voiceProcessing: "#93C5FD",
  voiceSpeaking: "#86EFAC",
};

const KONG_GRID_SURFACES: ThemeSurfaces = {
  /** Level 0: matte carbon root screen background, Xterm canvas, OLED gutter. */
  canvas: "#0B0C0B",
  /** Level 1: recessed code blocks, terminal/log wells, diff containers. */
  well: "#131513",
  /** Level 2: modular cards, session header, tab bar, bottom command bar, drawer body. */
  card: "#1B1E1B",
  /** Level 3: modal sheets, dialogs, ActionMenu, SuggestionTray, LiveVoiceDock, selected rows. */
  elevated: "#242824",
  /** Level 4: pressed states, secondary button fills, active chip fills, keyboard keys. */
  highlight: "#2F342F",
};

const KONG_GRID_SCRIMS: ThemeScrims = {
  modal: "rgba(6, 7, 6, 0.82)",
  camera: "rgba(11, 12, 11, 0.64)",
  pill: "rgba(19, 21, 19, 0.90)",
};

const KONG_GRID_PALETTE: ThemePalette = {
  ...KONG_GRID_SURFACES,
  scrimModal: KONG_GRID_SCRIMS.modal,
  scrimCamera: KONG_GRID_SCRIMS.camera,
  scrimPill: KONG_GRID_SCRIMS.pill,

  // Borders — sharp 1px architectural hairlines, never nested
  borderSubtle: "#262A26",
  borderDefault: "#383E38",
  borderStrong: "#747C73",
  borderFocus: "#9CF55B",
  borderAccent: "#9CF55B",

  // Text — bone-white editorial scale, WCAG AA (>= 4.5:1) across L0–L4
  textPrimary: "#F2F2EE",
  textSecondary: "#C8CCC6",
  textMuted: "#9EA49C",
  textDisabled: "#666C65",

  // Primary accent ("Kong Lime")
  accent: "#9CF55B",
  accentPressed: "#7ED93D",
  accentMuted: "#1C2E14",
  accentText: "#B0FA78",
  onAccent: "#0B1206",

  // Info ("Pixel Cyan")
  info: "#5CE1E6",
  infoPressed: "#26B8BF",
  infoMuted: "#102B2D",
  infoText: "#8CF0F4",
  onInfo: "#061517",

  // Success
  success: "#9CF55B",
  successMuted: "#1C2E14",
  successText: "#B8FA85",
  onSuccess: "#0B1206",

  // Warning
  warning: "#F5B73B",
  warningMuted: "#30240C",
  warningText: "#FDD26E",
  onWarning: "#171003",

  // Danger (#C81E1E gives 5.24:1 on #FEF2F2; #DC2626 would fail AA at 4.41:1)
  danger: "#C81E1E",
  dangerPressed: "#991B1B",
  dangerMuted: "#341315",
  dangerBorder: "#F87171",
  dangerText: "#FCA5A5",
  onDanger: "#FEF2F2",

  // Terminal / Code / Diff
  terminalBg: "#0B0C0B",
  codeBg: "#131513",
  inlineCodeBg: "#242824",
  diffAddBg: "#162A12",
  diffAddText: "#B0FA78",
  diffDelBg: "#341315",
  diffDelText: "#FCA5A5",

  // CLI Providers
  providerShell: "#8CF0F4",
  providerAgy: "#B0FA78",
  providerClaude: "#FDD26E",
  providerCodex: "#C4B5FD",

  // Voice Assistant States
  voiceListening: "#9CF55B",
  voiceProcessing: "#C4B5FD",
  voiceSpeaking: "#8CF0F4",
};

export const THEME_PRESETS: Readonly<Record<ThemePresetId, ThemePreset>> = {
  inkGrid: {
    id: "inkGrid",
    label: "Ink Grid (Default)",
    surfaces: INK_GRID_SURFACES,
    scrims: INK_GRID_SCRIMS,
    palette: INK_GRID_PALETTE,
  },
  kongGrid: {
    id: "kongGrid",
    label: "Kong Grid",
    surfaces: KONG_GRID_SURFACES,
    scrims: KONG_GRID_SCRIMS,
    palette: KONG_GRID_PALETTE,
  },
};

/** Resolve an official Brogrammer theme preset, defaulting to Ink Grid. */
export function getThemePreset(id: ThemePresetId = DEFAULT_THEME_ID): ThemePreset {
  return THEME_PRESETS[id] ?? THEME_PRESETS[DEFAULT_THEME_ID];
}

// Active default exports resolve directly to Ink Grid (inverted monochrome).
export const SURFACES = THEME_PRESETS[DEFAULT_THEME_ID].surfaces;

export const SURFACE_LEVELS = {
  level0: SURFACES.canvas,
  level1: SURFACES.well,
  level2: SURFACES.card,
  level3: SURFACES.elevated,
  level4: SURFACES.highlight,
} as const;

export const SURFACE_ORDER = [
  SURFACES.canvas,
  SURFACES.well,
  SURFACES.card,
  SURFACES.elevated,
  SURFACES.highlight,
] as const;

export const SCRIMS = THEME_PRESETS[DEFAULT_THEME_ID].scrims;

export const PALETTE = THEME_PRESETS[DEFAULT_THEME_ID].palette;

export interface FontFamilySet {
  sans: string;
  sansMedium: string;
  mono: string;
}

export const FONT_FAMILY: Readonly<FontFamilySet> = {
  sans: "sans-serif",
  sansMedium: "sans-serif-medium",
  mono: "monospace",
};

/** Return platform-appropriate system font families without blocking font loads. */
export function getFontFamilies(platformOs: string = "android"): Readonly<FontFamilySet> {
  if (platformOs === "ios") {
    return {
      sans: "System",
      sansMedium: "System",
      mono: "Menlo",
    };
  }
  return FONT_FAMILY;
}

export const FONT_SIZE = {
  micro: 11,
  caption: 12,
  codeSm: 12,
  code: 13,
  body: 14,
  heading: 16,
  title: 20,
} as const;

export const LINE_HEIGHT = {
  micro: 14,
  caption: 16,
  codeSm: 17,
  code: 19,
  body: 20,
  heading: 22,
  title: 26,
} as const;

export type TextVariant =
  | "title"
  | "heading"
  | "body"
  | "bodyStrong"
  | "label"
  | "caption"
  | "micro"
  | "code"
  | "codeSm";

/** Editorial sans headings/body paired with uppercase monospace metadata and code. */
export const TEXT_STYLES: Readonly<Record<TextVariant, TextStyle>> = {
  title: {
    fontFamily: FONT_FAMILY.sans,
    fontSize: FONT_SIZE.title,
    lineHeight: LINE_HEIGHT.title,
    fontWeight: "700",
    letterSpacing: -0.2,
    color: PALETTE.textPrimary,
  },
  heading: {
    fontFamily: FONT_FAMILY.sansMedium,
    fontSize: FONT_SIZE.heading,
    lineHeight: LINE_HEIGHT.heading,
    fontWeight: "600",
    letterSpacing: -0.1,
    color: PALETTE.textPrimary,
  },
  body: {
    fontFamily: FONT_FAMILY.sans,
    fontSize: FONT_SIZE.body,
    lineHeight: LINE_HEIGHT.body,
    fontWeight: "400",
    letterSpacing: 0,
    color: PALETTE.textSecondary,
  },
  bodyStrong: {
    fontFamily: FONT_FAMILY.sansMedium,
    fontSize: FONT_SIZE.body,
    lineHeight: LINE_HEIGHT.body,
    fontWeight: "600",
    letterSpacing: 0,
    color: PALETTE.textPrimary,
  },
  label: {
    fontFamily: FONT_FAMILY.mono,
    fontSize: FONT_SIZE.caption,
    lineHeight: LINE_HEIGHT.caption,
    fontWeight: "600",
    letterSpacing: 0.6,
    color: PALETTE.textMuted,
  },
  caption: {
    fontFamily: FONT_FAMILY.sans,
    fontSize: FONT_SIZE.caption,
    lineHeight: LINE_HEIGHT.caption,
    fontWeight: "400",
    letterSpacing: 0.1,
    color: PALETTE.textMuted,
  },
  micro: {
    fontFamily: FONT_FAMILY.mono,
    fontSize: FONT_SIZE.micro,
    lineHeight: LINE_HEIGHT.micro,
    fontWeight: "600",
    letterSpacing: 0.6,
    color: PALETTE.textMuted,
  },
  code: {
    fontFamily: FONT_FAMILY.mono,
    fontSize: FONT_SIZE.code,
    lineHeight: LINE_HEIGHT.code,
    fontWeight: "400",
    fontVariant: ["tabular-nums"],
    color: PALETTE.textPrimary,
  },
  codeSm: {
    fontFamily: FONT_FAMILY.mono,
    fontSize: FONT_SIZE.codeSm,
    lineHeight: LINE_HEIGHT.codeSm,
    fontWeight: "400",
    fontVariant: ["tabular-nums"],
    color: PALETTE.textSecondary,
  },
};

/** Strict 4dp base / 8dp rhythm tuned for Density 8/10 modular developer UI. */
export const SPACING = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

/** Sharp pixel-brutalist radii; `pill` is reserved for status dots and pulse indicators. */
export const RADII = {
  none: 0,
  xs: 2,
  sm: 4,
  md: 6,
  lg: 8,
  pill: 999,
} as const;

export const TOUCH = {
  minTargetAndroid: 48,
  minTargetIos: 44,
  compactVisual: 36,
  minGap: 8,
  pressedOpacity: 0.78,
  disabledOpacity: 0.42,
  hitSlopSm: { top: 6, bottom: 6, left: 6, right: 6 } satisfies Insets,
  hitSlopMd: { top: 10, bottom: 10, left: 10, right: 10 } satisfies Insets,
  hitSlopLg: { top: 12, bottom: 12, left: 12, right: 12 } satisfies Insets,
} as const;

/** Return minimum native touch target size in dp/pt for the given platform OS. */
export function getMinTouchTarget(platformOs: string = "android"): number {
  return platformOs === "ios" ? TOUCH.minTargetIos : TOUCH.minTargetAndroid;
}

export const LAYOUT = {
  screenPaddingX: 16,
  headerHeight: 52,
  tabBarHeight: 48,
  composerMinHeight: 52,
  bottomThumbZoneMaxHeight: 168,
  sheetMaxHeightRatio: 0.85,
  drawerWidthRatio: 0.82,
  drawerMaxWidth: 320,
  maxReadableWidth: 640,
} as const;

export const ICON_SIZES = {
  xs: 14,
  sm: 18,
  md: 20,
  lg: 24,
  xl: 32,
} as const;

export const MOTION = {
  pressMs: 100,
  fastMs: 150,
  normalMs: 220,
  exitMs: 160,
} as const;

export const FLATLIST_PERF = {
  initialNumToRender: 12,
  maxToRenderPerBatch: 8,
  windowSize: 7,
  updateCellsBatchingPeriod: 32,
  scrollEventThrottle: 16,
  removeClippedSubviews: true,
} as const;

export type SurfaceStyleKey =
  | "canvas"
  | "well"
  | "card"
  | "elevated"
  | "highlight"
  | "bottomSheet"
  | "composerPill";

/** Zero-blur, zero-shadow modular pixel-brutalist surface presets. */
export const SURFACE_STYLES: Readonly<Record<SurfaceStyleKey, ViewStyle>> = {
  canvas: {
    backgroundColor: SURFACES.canvas,
  },
  well: {
    backgroundColor: SURFACES.well,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: PALETTE.borderDefault,
  },
  card: {
    backgroundColor: SURFACES.card,
    borderRadius: RADII.none,
    borderWidth: 1,
    borderColor: PALETTE.borderSubtle,
  },
  elevated: {
    backgroundColor: SURFACES.elevated,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: PALETTE.borderDefault,
  },
  highlight: {
    backgroundColor: SURFACES.highlight,
    borderRadius: RADII.sm,
  },
  bottomSheet: {
    backgroundColor: SURFACES.elevated,
    borderTopLeftRadius: RADII.lg,
    borderTopRightRadius: RADII.lg,
    borderTopWidth: 2,
    borderColor: PALETTE.borderAccent,
  },
  composerPill: {
    backgroundColor: SURFACES.card,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: PALETTE.borderAccent,
    minHeight: LAYOUT.composerMinHeight,
  },
};

export type TokenButtonVariant = "primary" | "secondary" | "danger" | "ghost";
export type TokenButtonSize = "sm" | "md";

export interface TokenButtonVariantStyle {
  bg: string;
  pressedBg: string;
  border: string;
  text: string;
}

export interface TokenButtonSizeStyle {
  minHeight: number;
  paddingVertical: number;
  paddingHorizontal: number;
  fontSize: number;
  borderRadius: number;
}

export const BUTTON_TOKENS: {
  readonly variants: Readonly<Record<TokenButtonVariant, TokenButtonVariantStyle>>;
  readonly sizes: Readonly<Record<TokenButtonSize, TokenButtonSizeStyle>>;
} = {
  variants: {
    primary: {
      bg: PALETTE.accent,
      pressedBg: PALETTE.accentPressed,
      border: PALETTE.accent,
      text: PALETTE.onAccent,
    },
    secondary: {
      bg: SURFACES.highlight,
      pressedBg: SURFACES.elevated,
      border: PALETTE.borderDefault,
      text: PALETTE.textPrimary,
    },
    danger: {
      bg: PALETTE.danger,
      pressedBg: PALETTE.dangerPressed,
      border: PALETTE.danger,
      text: PALETTE.onDanger,
    },
    ghost: {
      bg: "transparent",
      pressedBg: SURFACES.highlight,
      border: "transparent",
      text: PALETTE.accentText,
    },
  },
  sizes: {
    sm: {
      minHeight: TOUCH.minTargetIos,
      paddingVertical: SPACING.sm,
      paddingHorizontal: SPACING.md,
      fontSize: FONT_SIZE.code,
      borderRadius: RADII.sm,
    },
    md: {
      minHeight: TOUCH.minTargetAndroid,
      paddingVertical: SPACING.md,
      paddingHorizontal: SPACING.lg,
      fontSize: FONT_SIZE.body,
      borderRadius: RADII.sm,
    },
  },
};

export const DESIGN_SYSTEM = {
  defaultThemeId: DEFAULT_THEME_ID,
  themePresets: THEME_PRESETS,
  surfaces: SURFACES,
  surfaceLevels: SURFACE_LEVELS,
  surfaceOrder: SURFACE_ORDER,
  scrims: SCRIMS,
  palette: PALETTE,
  fontFamily: FONT_FAMILY,
  fontSize: FONT_SIZE,
  lineHeight: LINE_HEIGHT,
  textStyles: TEXT_STYLES,
  spacing: SPACING,
  radii: RADII,
  touch: TOUCH,
  layout: LAYOUT,
  iconSizes: ICON_SIZES,
  motion: MOTION,
  flatListPerf: FLATLIST_PERF,
  surfaceStyles: SURFACE_STYLES,
  buttons: BUTTON_TOKENS,
} as const;
