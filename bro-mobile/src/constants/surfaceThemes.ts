export type SurfaceThemeId = "forest" | "black" | "navy" | "charcoal" | "slate";

export interface SurfaceThemeOption {
  id: SurfaceThemeId;
  label: string;
  background: string;
}

export const DEFAULT_SURFACE_THEME: SurfaceThemeId = "forest";

export const SURFACE_THEMES: readonly SurfaceThemeOption[] = [
  { id: "forest", label: "Forest", background: "#131612" },
  { id: "black", label: "Black", background: "#000000" },
  { id: "navy", label: "Navy", background: "#0B132B" },
  { id: "charcoal", label: "Charcoal", background: "#18181B" },
  { id: "slate", label: "Slate", background: "#0F172A" },
];

const THEME_BY_ID = new Map<SurfaceThemeId, SurfaceThemeOption>(
  SURFACE_THEMES.map((option) => [option.id, option]),
);

export function normalizeSurfaceTheme(value: unknown): SurfaceThemeId {
  if (typeof value === "string" && THEME_BY_ID.has(value as SurfaceThemeId)) {
    return value as SurfaceThemeId;
  }
  return DEFAULT_SURFACE_THEME;
}

export function resolveSurfaceBg(id: SurfaceThemeId): string {
  return (THEME_BY_ID.get(id) ?? SURFACE_THEMES[0]).background;
}
