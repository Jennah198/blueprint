export const THEMES = [
  { id: "paper", label: "Drafting", note: "Warm paper, the default", swatch: ["#f3efe6", "#c2410c"] },
  { id: "ink", label: "Night shift", note: "Dark", swatch: ["#141311", "#f08a4b"] },
  { id: "cyanotype", label: "Cyanotype", note: "Classic blueprint", swatch: ["#0e2d55", "#ffffff"] },
  { id: "system", label: "System", note: "Drafting or Night shift, like your device", swatch: ["#f3efe6", "#141311"] },
] as const;
export type ThemeId = (typeof THEMES)[number]["id"];
export const THEME_COOKIE = "bp_theme";
export const DEFAULT_THEME: ThemeId = "paper";

export function validTheme(v: string | undefined | null): ThemeId {
  return THEMES.some((t) => t.id === v) ? (v as ThemeId) : DEFAULT_THEME;
}

/** Browser chrome colour (address bar on phones) per theme. */
export const THEME_COLOR: Record<Exclude<ThemeId, "system">, string> = { ink: "#141311", paper: "#f3efe6", cyanotype: "#0e2d55" };
