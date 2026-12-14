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
  info: "#38BDF8",
  infoStrong: "#0284C7",
  infoDark: "#1D4ED8",
  infoBg: "#082F49",
  infoBorder: "#1E3A8A",
  infoSoft: "#7DD3FC",
  infoText: "#93C5FD",
  indigo: "#6366F1",
  purple: "#A78BFA",
  purpleBg: "#2E1065",
  success: "#34D399",
  successStrong: "#10B981",
  successSolid: "#059669",
  successAlt: "#16A34A",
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

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";
export type ButtonSize = "sm" | "md";

export interface ButtonVariantStyle {
  bg: string;
  border: string;
  text: string;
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

/** Return background, border, and label color tokens for a Button variant. */
export function getButtonVariantStyle(variant: ButtonVariant): ButtonVariantStyle {
  return BUTTON_VARIANT_STYLES[variant];
}
