"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Check, Palette } from "lucide-react";
import { THEME_COOKIE, THEMES, type ThemeId } from "@/lib/theme";

type Ctx = { theme: ThemeId; resolved: Exclude<ThemeId, "system">; setTheme: (t: ThemeId) => void };
const ThemeContext = createContext<Ctx>({ theme: "paper", resolved: "paper", setTheme: () => {} });
export const useTheme = () => useContext(ThemeContext);

function systemTheme(): "ink" | "paper" {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches ? "ink" : "paper";
}

/** The server already rendered <html data-theme> from the cookie, so there's no flash and no inline script. */
export function ThemeProvider({ initial, children }: { initial: ThemeId; children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeId>(initial);
  const [system, setSystem] = useState<"ink" | "paper">("paper");

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystem(mq.matches ? "ink" : "paper");
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const setTheme = (t: ThemeId) => {
    setThemeState(t);
    document.documentElement.dataset.theme = t;
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${THEME_COOKIE}=${t}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", getComputedStyle(document.documentElement).getPropertyValue("--color-ink").trim());
  };

  const resolved = theme === "system" ? system : theme;
  return <ThemeContext.Provider value={{ theme, resolved, setTheme }}>{children}</ThemeContext.Provider>;
}

export { systemTheme };

export function ThemeButton() {
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="menu" aria-label="Colour theme" title="Colour theme"
        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted transition-colors duration-150 hover:bg-paper-2 hover:text-chalk">
        <Palette size={16} strokeWidth={1.5} aria-hidden />
      </button>
      {open && (
        <div role="menu" aria-label="Colour theme"
          className="absolute right-0 top-10 z-40 w-64 rounded-xl border border-line-strong bg-paper p-1.5 shadow-[0_16px_40px_rgb(0_0_0/0.35)] motion-safe:animate-[menu-in_160ms_cubic-bezier(0.22,1,0.36,1)]">
          {THEMES.map((t) => (
            <button key={t.id} role="menuitemradio" aria-checked={theme === t.id} onClick={() => { setTheme(t.id); setOpen(false); }}
              className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors duration-150 hover:bg-paper-2 ${theme === t.id ? "bg-paper-2" : ""}`}>
              <span className="relative h-6 w-6 shrink-0 overflow-hidden rounded-md border border-line-strong" aria-hidden
                style={{ background: `linear-gradient(135deg, ${t.swatch[0]} 50%, ${t.swatch[1]} 50%)` }} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-chalk">{t.label}</span>
                <span className="block text-xs text-faint">{t.note}</span>
              </span>
              {theme === t.id && <Check size={15} strokeWidth={1.5} className="text-chalk" aria-hidden />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
