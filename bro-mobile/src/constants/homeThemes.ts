import type { TerminalProvider } from "../types/protocol";

export type UiThemeId = "inkGrid" | "kongGrid";

export const DEFAULT_UI_THEME: UiThemeId = "inkGrid";

export const HOME_FONTS = {
  sansRegular: "IBMPlexSans_400Regular",
  sansSemiBold: "IBMPlexSans_600SemiBold",
  sansBold: "IBMPlexSans_700Bold",
  monoMedium: "JetBrainsMono_500Medium",
  monoSemiBold: "JetBrainsMono_600SemiBold",
  monoBold: "JetBrainsMono_700Bold",
} as const;

export interface HomeThemePalette {
  id: UiThemeId;
  canvas: string;
  well: string;
  card: string;
  elevated: string;
  highlight: string;
  borderSubtle: string;
  borderDefault: string;
  borderStrong: string;
  borderAccent: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentPressed: string;
  onAccent: string;
  accentText: string;
  success: string;
  successMuted: string;
  successText: string;
  info: string;
  infoMuted: string;
  infoText: string;
  warning: string;
  warningMuted: string;
  warningText: string;
  danger: string;
  dangerPressed: string;
  dangerMuted: string;
  dangerBorder: string;
  dangerText: string;
  onDanger: string;
  gorillaFill: string;
  heroGrid: string;
  vaporColor: string;
  dockFooterBg: string;
  chatDockBg: string;
  providerAgy: string;
  providerClaude: string;
  providerCodex: string;
  providerShell: string;
  scrim: string;
  cameraScrim: string;
  cameraPill: string;
  alignedTint: string;
  warningTint: string;
  radarRing: string;
  radarRingOuter: string;
  radarSweepA: string;
  radarFill: string;
  switchThumbOn: string;
  switchThumbOff: string;
}

export const HOME_THEMES: Record<UiThemeId, HomeThemePalette> = {
  inkGrid: {
    id: "inkGrid",
    canvas: "#111111",
    well: "#191919",
    card: "#1F1F1F",
    elevated: "#262626",
    highlight: "#303030",
    borderSubtle: "#2B2B2B",
    borderDefault: "#3D3D3D",
    borderStrong: "#7A7A7A",
    borderAccent: "#EFEFEF",
    textPrimary: "#F2F2F2",
    textSecondary: "#C8C8C8",
    textMuted: "#9A9A9A",
    accent: "#EFEFEF",
    accentPressed: "#D6D6D6",
    onAccent: "#111111",
    accentText: "#EFEFEF",
    success: "#22C55E",
    successMuted: "#122B1A",
    successText: "#86EFAC",
    info: "#60A5FA",
    infoMuted: "#17253D",
    infoText: "#93C5FD",
    warning: "#F5B73B",
    warningMuted: "#33280B",
    warningText: "#FDE047",
    danger: "#C81E1E",
    dangerPressed: "#991B1B",
    dangerMuted: "#331414",
    dangerBorder: "#F87171",
    dangerText: "#FCA5A5",
    onDanger: "#FEF2F2",
    gorillaFill: "#EFEFEF",
    heroGrid: "rgba(239, 239, 239, 0.035)",
    vaporColor: "#7A7A7A",
    dockFooterBg: "rgba(17, 17, 17, 0.90)",
    chatDockBg: "rgba(17, 17, 17, 0.94)",
    providerAgy: "#818CF8",
    providerClaude: "#F5B73B",
    providerCodex: "#22C55E",
    providerShell: "#60A5FA",
    scrim: "rgba(6, 6, 6, 0.78)",
    cameraScrim: "rgba(10, 10, 10, 0.62)",
    cameraPill: "rgba(17, 17, 17, 0.84)",
    alignedTint: "rgba(34, 197, 94, 0.14)",
    warningTint: "rgba(245, 183, 59, 0.10)",
    radarRing: "rgba(239, 239, 239, 0.14)",
    radarRingOuter: "rgba(239, 239, 239, 0.08)",
    radarSweepA: "rgba(239, 239, 239, 0.22)",
    radarFill: "rgba(239, 239, 239, 0.025)",
    switchThumbOn: "#111111",
    switchThumbOff: "#F2F2F2",
  },
  kongGrid: {
    id: "kongGrid",
    canvas: "#0B0C0B",
    well: "#131513",
    card: "#1B1E1B",
    elevated: "#242824",
    highlight: "#2F342F",
    borderSubtle: "#262A26",
    borderDefault: "#383E38",
    borderStrong: "#747C73",
    borderAccent: "#9CF55B",
    textPrimary: "#F2F2EE",
    textSecondary: "#C8CCC6",
    textMuted: "#9EA49C",
    accent: "#9CF55B",
    accentPressed: "#7ED93D",
    onAccent: "#0B1206",
    accentText: "#B0FA78",
    success: "#9CF55B",
    successMuted: "#1C2E14",
    successText: "#B8FA85",
    info: "#5CE1E6",
    infoMuted: "#102B2D",
    infoText: "#8CF0F4",
    warning: "#F5B73B",
    warningMuted: "#30240C",
    warningText: "#FDD26E",
    danger: "#C81E1E",
    dangerPressed: "#991B1B",
    dangerMuted: "#341315",
    dangerBorder: "#F87171",
    dangerText: "#FCA5A5",
    onDanger: "#FEF2F2",
    gorillaFill: "#9CF55B",
    heroGrid: "rgba(156, 245, 91, 0.065)",
    vaporColor: "#747C73",
    dockFooterBg: "rgba(11, 12, 11, 0.90)",
    chatDockBg: "rgba(11, 12, 11, 0.94)",
    providerAgy: "#818CF8",
    providerClaude: "#F5B73B",
    providerCodex: "#9CF55B",
    providerShell: "#5CE1E6",
    scrim: "rgba(6, 7, 6, 0.80)",
    cameraScrim: "rgba(8, 10, 8, 0.64)",
    cameraPill: "rgba(11, 12, 11, 0.86)",
    alignedTint: "rgba(156, 245, 91, 0.13)",
    warningTint: "rgba(245, 183, 59, 0.10)",
    radarRing: "rgba(156, 245, 91, 0.19)",
    radarRingOuter: "rgba(156, 245, 91, 0.10)",
    radarSweepA: "rgba(156, 245, 91, 0.25)",
    radarFill: "rgba(156, 245, 91, 0.03)",
    switchThumbOn: "#0B1206",
    switchThumbOff: "#F2F2EE",
  },
};

export interface UiThemeOption {
  id: UiThemeId;
  label: string;
  swatch: string;
}

export const UI_THEME_OPTIONS: readonly UiThemeOption[] = [
  { id: "inkGrid", label: "Ink Grid", swatch: "#EFEFEF" },
  { id: "kongGrid", label: "Kong Grid", swatch: "#9CF55B" },
];

export function normalizeUiTheme(value: unknown): UiThemeId {
  if (value === "inkGrid" || value === "kongGrid") {
    return value;
  }
  return DEFAULT_UI_THEME;
}

export function resolveHomeTheme(id: UiThemeId): HomeThemePalette {
  return HOME_THEMES[normalizeUiTheme(id)];
}

export function resolveProviderColor(
  provider: TerminalProvider,
  palette: HomeThemePalette,
): string {
  switch (provider) {
    case "agy":
      return palette.providerAgy;
    case "claude":
      return palette.providerClaude;
    case "codex":
      return palette.providerCodex;
    case "shell":
      return palette.providerShell;
  }
}
