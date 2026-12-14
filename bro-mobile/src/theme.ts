import type { TextStyle, ViewStyle } from "react-native";

export const COLORS = {
  bg: "#0B132B",
  bgDeep: "#0B0F17",
  bgCode: "#060911",
  surface: "#1C2541",
  surfaceAlt: "#3A506B",
  surfaceDark: "#0F172A",
  surfaceCard: "#111827",
  surfaceElevated: "#1E293B",
  border: "#334155",
  borderSubtle: "#1E293B",
  borderMuted: "#475569",
  accent: "#5BC0BE",
  textPrimary: "#F8FAFC",
  textBright: "#F1F5F9",
  textSecondary: "#CBD5E1",
  textBody: "#E2E8F0",
  textMuted: "#94A3B8",
  textSubtle: "#64748B",
  textOnAccent: "#0B132B",
  backdrop: "rgba(0, 0, 0, 0.78)",
  overlayCamera: "rgba(11, 19, 43, 0.58)",
  overlayPill: "rgba(11, 19, 43, 0.85)",
  overlayCard: "rgba(11, 15, 23, 0.78)",
  overlayBorder: "rgba(148, 163, 184, 0.35)",
  overlaySuccessBorder: "rgba(34, 197, 94, 0.65)",
  qrIdleBorder: "rgba(248, 250, 252, 0.78)",
  qrAligned: "#22C55E",
  qrAlignedTint: "rgba(34, 197, 94, 0.12)",
  info: "#38BDF8",
  infoStrong: "#0284C7",
  infoDark: "#1D4ED8",
  infoBg: "#082F49",
  infoBorder: "#1E3A8A",
  infoBorderAlt: "#0369A1",
  infoSoft: "#7DD3FC",
  infoText: "#93C5FD",
  indigo: "#6366F1",
  purple: "#A78BFA",
  purpleBright: "#C084FC",
  purpleBg: "#2E1065",
  success: "#34D399",
  successStrong: "#10B981",
  successSolid: "#059669",
  successAlt: "#16A34A",
  successBorder: "#047857",
  successBg: "#064E3B",
  successBgDeep: "#022C22",
  successBgDark: "#052E16",
  successText: "#86EFAC",
  successSoft: "#A7F3D0",
  danger: "#B91C1C",
  dangerStrong: "#991B1B",
  dangerBright: "#F43F5E",
  dangerBg: "#3F1D2B",
  dangerBgDeep: "#450A0A",
  dangerBorder: "#F43F5E",
  dangerLight: "#FB7185",
  dangerSoft: "#FCA5A5",
  dangerText: "#FDA4AF",
  dangerTint: "#FECACA",
  dangerWhite: "#FEF2F2",
  warning: "#D97706",
  warningStrong: "#B45309",
  warningBright: "#FBBF24",
  warningBg: "#451A03",
  warningBgAlt: "#422006",
  warningSoft: "#FDE68A",
} as const;

export const RADII = {
  sm: 8,
  md: 12,
  lg: 16,
  pill: 999,
} as const;

export const SPACING = {
  xs: 6,
  sm: 10,
  md: 14,
  lg: 18,
} as const;

export const TYPOGRAPHY = {
  sizeXs: 11,
  sizeSm: 12,
  sizeMd: 14,
  sizeLg: 16,
  sizeXl: 18,
  sizeTitle: 22,
  mono: "monospace",
} as const;

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";
export type ButtonSize = "sm" | "md";

export interface ButtonVariantStyle {
  bg: string;
  border: string;
  text: string;
}

export interface ButtonSizeStyle {
  paddingVertical: number;
  paddingHorizontal: number;
  fontSize: number;
}

export const BUTTON_VARIANT_STYLES: Record<ButtonVariant, ButtonVariantStyle> = {
  primary: {
    bg: COLORS.accent,
    border: COLORS.accent,
    text: COLORS.textOnAccent,
  },
  secondary: {
    bg: COLORS.surfaceAlt,
    border: COLORS.surfaceAlt,
    text: COLORS.textPrimary,
  },
  danger: {
    bg: COLORS.danger,
    border: COLORS.danger,
    text: COLORS.textPrimary,
  },
  ghost: {
    bg: "transparent",
    border: "transparent",
    text: COLORS.accent,
  },
};

export const BUTTON_SIZE_STYLES: Record<ButtonSize, ButtonSizeStyle> = {
  sm: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    fontSize: 13,
  },
  md: {
    paddingVertical: 11,
    paddingHorizontal: 14,
    fontSize: 14,
  },
};

/** Return background, border, and label color tokens for a Button variant. */
export function getButtonVariantStyle(variant: ButtonVariant): ButtonVariantStyle {
  return BUTTON_VARIANT_STYLES[variant];
}

export const COMMON_UI: {
  screen: ViewStyle;
  centeredScreen: ViewStyle;
  card: ViewStyle;
  cardSelected: ViewStyle;
  cardDark: ViewStyle;
  actionRow: ViewStyle;
  input: TextStyle;
  errorBanner: ViewStyle;
  errorText: TextStyle;
  countPill: ViewStyle;
  countPillText: TextStyle;
  viewCapsule: ViewStyle;
  capsuleSegment: TextStyle;
  capsuleSegmentActive: TextStyle;
  sectionTitle: TextStyle;
  fieldLabel: TextStyle;
  helperText: TextStyle;
  emptyText: TextStyle;
} = {
  screen: {
    flex: 1,
    backgroundColor: COLORS.bgDeep,
  },
  centeredScreen: {
    flex: 1,
    backgroundColor: COLORS.bgDeep,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    gap: 10,
  },
  card: {
    backgroundColor: COLORS.bg,
    borderColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: 12,
    gap: 8,
  },
  cardSelected: {
    borderColor: COLORS.accent,
  },
  cardDark: {
    backgroundColor: COLORS.surfaceDark,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.sm,
    padding: 10,
    gap: 8,
  },
  actionRow: {
    flexDirection: "row",
    gap: 10,
  },
  input: {
    backgroundColor: COLORS.bg,
    borderColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderRadius: RADII.sm,
    color: COLORS.textPrimary,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: TYPOGRAPHY.sizeMd,
  },
  errorBanner: {
    backgroundColor: COLORS.dangerBg,
    borderColor: COLORS.dangerBorder,
    borderWidth: 1,
    borderRadius: RADII.sm,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  errorText: {
    color: COLORS.dangerSoft,
    fontSize: TYPOGRAPHY.sizeSm,
  },
  countPill: {
    backgroundColor: COLORS.bg,
    borderColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderRadius: RADII.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  countPillText: {
    color: COLORS.accent,
    fontSize: TYPOGRAPHY.sizeXs,
    fontWeight: "700",
  },
  viewCapsule: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.bg,
    borderColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderRadius: RADII.pill,
    padding: 2,
  },
  capsuleSegment: {
    color: COLORS.textMuted,
    fontSize: TYPOGRAPHY.sizeXs,
    fontWeight: "600",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADII.pill,
  },
  capsuleSegmentActive: {
    backgroundColor: COLORS.accent,
    color: COLORS.textOnAccent,
  },
  sectionTitle: {
    color: COLORS.textMuted,
    fontSize: TYPOGRAPHY.sizeSm,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  fieldLabel: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: "600",
  },
  helperText: {
    color: COLORS.textMuted,
    fontSize: TYPOGRAPHY.sizeXs,
  },
  emptyText: {
    color: COLORS.textMuted,
    fontSize: 13,
    textAlign: "center",
    paddingVertical: 20,
  },
};
