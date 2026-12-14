export const COLORS = {
  bg: "#0B132B",
  surface: "#1C2541",
  surfaceAlt: "#3A506B",
  accent: "#5BC0BE",
  textPrimary: "#F8FAFC",
  textSecondary: "#CBD5E1",
  textMuted: "#94A3B8",
  textOnAccent: "#0B132B",
  backdrop: "rgba(0, 0, 0, 0.78)",
  danger: "#B91C1C",
  dangerSoft: "#FCA5A5",
  warning: "#D97706",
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
