import type { HomeThemePalette } from "../../constants/homeThemes";

export interface QuotaTone {
  barColor: string;
  textColor: string;
}

export function clampQuotaPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function resolveQuotaTone(
  percent: number,
  palette: HomeThemePalette,
): QuotaTone {
  if (percent < 10) {
    return {
      barColor: palette.dangerBorder,
      textColor: palette.dangerText,
    };
  }
  if (percent < 25) {
    return {
      barColor: palette.warning,
      textColor: palette.warningText,
    };
  }
  return {
    barColor: palette.success,
    textColor: palette.successText,
  };
}
