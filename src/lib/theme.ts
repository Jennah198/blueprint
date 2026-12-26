export const THEMES = [
  { id: "ink", label: "Ink", note: "Dark", swatch: ["#0b0d14", "#62b6ff"] },
  { id: "paper", label: "Paper", note: "Light", swatch: ["#f5f6f8", "#1c64b0"] },
  { id: "cyanotype", label: "Cyanotype", note: "Classic blueprint", swatch: ["#0e2d55", "#ffffff"] },
  { id: "system", label: "System", note: "Ink or Paper, like your device", swatch: ["#0b0d14", "#f5f6f8"] },
] as const;
export type ThemeId = (typeof THEMES)[number]["id"];
export const THEME_COOKIE = "bp_theme";
export const DEFAULT_THEME: ThemeId = "ink";

export function validTheme(v: string | undefined | null): ThemeId {
  return THEMES.some((t) => t.id === v) ? (v as ThemeId) : DEFAULT_THEME;
}

/** Browser chrome colour (address bar on phones) per theme. */
export const THEME_COLOR: Record<Exclude<ThemeId, "system">, string> = { ink: "#0b0d14", paper: "#f5f6f8", cyanotype: "#0e2d55" };
