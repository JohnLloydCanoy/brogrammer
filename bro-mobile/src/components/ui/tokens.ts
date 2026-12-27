import type { Insets, TextStyle, ViewStyle } from "react-native";

/**
 * Brogrammer "Obsidian Terminal" design system tokens.
 *
 * Pure TypeScript, React Native StyleSheet-ready constants. Runtime imports
 * from `react-native` are intentionally avoided so tokens remain testable
 * in Jest's `node` environment.
 *
 * Note: Legacy `bro-mobile/src/theme.ts` remains untouched until screens and
 * components are migrated in dedicated passes.
 */

export const SURFACES = {
  /** Level 0: root screen background, Xterm canvas, OLED gutter. */
  canvas: "#070A0F",
  /** Level 1: recessed panels, code blocks, input wells, log containers. */
  well: "#0F141D",
  /** Level 2: standard cards, session header, tab bar, bottom composer pill, drawer body. */
  card: "#161D29",
  /** Level 3: modal sheets, dialogs, ActionMenu, SuggestionTray, LiveVoiceDock, selected rows. */
  elevated: "#1E2736",
  /** Level 4: pressed states, secondary button fills, active chip fills, keyboard accessory keys. */
  highlight: "#273246",
} as const;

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

export const SCRIMS = {
  modal: "rgba(4, 6, 10, 0.78)",
  camera: "rgba(7, 10, 15, 0.62)",
  pill: "rgba(15, 20, 29, 0.88)",
} as const;

export const PALETTE = {
  ...SURFACES,
  scrimModal: SCRIMS.modal,
  scrimCamera: SCRIMS.camera,
  scrimPill: SCRIMS.pill,

  // Borders — crisp hairlines, never nested
  borderSubtle: "#243044",
  borderDefault: "#334155",
  borderStrong: "#64748B",
  borderFocus: "#34D399",

  // Text — WCAG AA (>= 4.5:1) across surfaces level0–level4
  textPrimary: "#F1F5F9",
  textSecondary: "#CBD5E1",
  textMuted: "#94A3B8",
  textDisabled: "#64748B",

  // Primary accent ("Run Emerald")
  accent: "#22C55E",
  accentPressed: "#16A34A",
  accentMuted: "#123524",
  accentText: "#4ADE80",
  onAccent: "#04150B",

  // Info ("Signal Cyan")
  info: "#38BDF8",
  infoPressed: "#0284C7",
  infoMuted: "#0C2A3E",
  infoText: "#7DD3FC",
  onInfo: "#04131D",

  // Success
  success: "#22C55E",
  successMuted: "#0E2F1E",
  successText: "#86EFAC",
  onSuccess: "#04150B",

  // Warning
  warning: "#F59E0B",
  warningMuted: "#332208",
  warningText: "#FCD34D",
  onWarning: "#1A1002",

  // Danger (#C81E1E gives 5.24:1 on #FEF2F2; #DC2626 would fail AA at 4.41:1)
  danger: "#C81E1E",
  dangerPressed: "#991B1B",
  dangerMuted: "#351218",
  dangerBorder: "#F87171",
  dangerText: "#FCA5A5",
  onDanger: "#FEF2F2",

  // Terminal / Code / Diff
  terminalBg: "#070A0F",
  codeBg: "#0F141D",
  inlineCodeBg: "#1E2736",
  diffAddBg: "#0E2F1E",
  diffAddText: "#86EFAC",
  diffDelBg: "#351218",
  diffDelText: "#FCA5A5",

  // CLI Providers
  providerShell: "#7DD3FC",
  providerAgy: "#A5B4FC",
  providerClaude: "#FBBF24",
  providerCodex: "#34D399",

  // Voice Assistant States
  voiceListening: "#22C55E",
  voiceProcessing: "#A5B4FC",
  voiceSpeaking: "#7DD3FC",
} as const;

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
    fontFamily: FONT_FAMILY.sansMedium,
    fontSize: FONT_SIZE.caption,
    lineHeight: LINE_HEIGHT.caption,
    fontWeight: "600",
    letterSpacing: 0.4,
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
    fontFamily: FONT_FAMILY.sansMedium,
    fontSize: FONT_SIZE.micro,
    lineHeight: LINE_HEIGHT.micro,
    fontWeight: "600",
    letterSpacing: 0.5,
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

/** Strict 4dp base / 8dp rhythm tuned for Density 8/10 developer UI. */
export const SPACING = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const RADII = {
  none: 0,
  xs: 6,
  sm: 8,
  md: 12,
  lg: 16,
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

/** Zero-blur, zero-shadow tonal surface presets for StyleSheet composition. */
export const SURFACE_STYLES: Readonly<Record<SurfaceStyleKey, ViewStyle>> = {
  canvas: {
    backgroundColor: SURFACES.canvas,
  },
  well: {
    backgroundColor: SURFACES.well,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: PALETTE.borderSubtle,
  },
  card: {
    backgroundColor: SURFACES.card,
    borderRadius: RADII.md,
  },
  elevated: {
    backgroundColor: SURFACES.elevated,
    borderRadius: RADII.md,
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
    borderTopWidth: 1,
    borderColor: PALETTE.borderDefault,
  },
  composerPill: {
    backgroundColor: SURFACES.card,
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: PALETTE.borderDefault,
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
