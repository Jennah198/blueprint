"use client";

import { X } from "lucide-react";
import { btnPrimary } from "./ui";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type ProviderChoice, type Settings } from "@/lib/client";

type Ctx = { settings: Settings; setSettings: (s: Settings) => void; open: () => void };
const SettingsContext = createContext<Ctx>({ settings: DEFAULT_SETTINGS, setSettings: () => {}, open: () => {} });
export const useSettings = () => useContext(SettingsContext);

const MODELS: Record<Exclude<ProviderChoice, "free">, { id: string; label: string }[]> = {
  groq: [
    { id: "openai/gpt-oss-120b", label: "gpt-oss-120b (best)" },
    { id: "openai/gpt-oss-20b", label: "gpt-oss-20b (faster)" },
  ],
  anthropic: [
    { id: "claude-opus-5-6", label: "Claude Opus 5.6 (most thorough)" },
    { id: "claude-sonnet-5-6", label: "Claude Sonnet 5.6 (balanced)" },
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 (cheapest)" },
  ],
};

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setState] = useState<Settings>(DEFAULT_SETTINGS);
  const [isOpen, setOpen] = useState(false);
  // Read saved settings after mount (the server never sees them).
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setState(loadSettings()), []);
  const setSettings = useCallback((s: Settings) => { setState(s); saveSettings(s); }, []);
  const value = useMemo(() => ({ settings, setSettings, open: () => setOpen(true) }), [settings, setSettings]);
  return (
    <SettingsContext.Provider value={value}>
      {children}
      {isOpen && <SettingsDialog initial={settings} onClose={() => setOpen(false)} onSave={(s) => { setSettings(s); setOpen(false); }} />}
    </SettingsContext.Provider>
  );
}

function SettingsDialog({ initial, onClose, onSave }: { initial: Settings; onClose: () => void; onSave: (s: Settings) => void }) {
  const [s, set] = useState<Settings>(initial);
  const [status, setStatus] = useState<{ left: number; perDay: number; freeConfigured: boolean; backIn?: string } | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/status").then((r) => r.json()).then(setStatus).catch(() => {});
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    panel.current?.querySelector<HTMLElement>("button, input")?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const choose = (provider: ProviderChoice) => set({ ...s, provider, model: provider === "free" ? "" : MODELS[provider][0].id });
  const keyOk = s.provider === "free" || (s.provider === "groq" ? /^gsk_\w{20,}$/.test(s.key.trim()) : /^sk-ant-[\w-]{20,}$/.test(s.key.trim()));

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4 pt-24" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="settings-title" className="w-full max-w-lg rounded-2xl border border-line-strong bg-paper p-6 shadow-[0_24px_64px_rgb(0_0_0/0.5)]">
        <div className="flex items-center justify-between">
          <h2 id="settings-title" className="text-lg font-medium">AI settings</h2>
          <button onClick={onClose} className="rounded-md p-1.5 text-faint transition-colors hover:text-chalk" aria-label="Close settings"><X size={16} strokeWidth={1.5} aria-hidden /></button>
        </div>
        <p className="mt-2 text-sm text-muted">
          The automatic analysis (stack, routes, data model, security checks, diagrams) is always free and needs no AI.
          AI writes the explanations, answers questions and runs interview practice.
        </p>

        <fieldset className="mt-5 space-y-2">
          <legend className="sr-only">AI provider</legend>
          {([
            ["free", "Free allowance", status ? (!status.freeConfigured ? "Not available on this server" : status.backIn ? `Used up for today. It comes back ${status.backIn}` : `${status.left} of ${status.perDay} free AI requests left today`) : "Shared daily allowance"],
            ["groq", "My own Groq key", "Free to create at console.groq.com — higher personal limits"],
            ["anthropic", "My own Anthropic key", "Claude: most thorough answers, billed to your Anthropic account"],
          ] as const).map(([id, title, sub]) => (
            <label key={id} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${s.provider === id ? "border-cyan/60 bg-paper-2" : "border-line hover:border-line-strong"}`}>
              <input type="radio" name="provider" className="mt-1 accent-cyan" checked={s.provider === id} onChange={() => choose(id)} />
              <span><span className="block text-sm font-medium">{title}</span><span className="block text-xs text-muted">{sub}</span></span>
            </label>
          ))}
        </fieldset>

        {s.provider !== "free" && (
          <div className="mt-4 space-y-3">
            <label className="block text-sm">
              <span className="text-muted">API key</span>
              <input type="password" autoComplete="off" spellCheck={false} value={s.key} onChange={(e) => set({ ...s, key: e.target.value })}
                placeholder={s.provider === "groq" ? "gsk_…" : "sk-ant-…"}
                className="mt-1 w-full h-10 rounded-lg border border-line bg-ink px-3 font-mono text-sm outline-none focus:border-cyan/60" />
            </label>
            {s.key && !keyOk && <p className="text-xs text-amber">That doesn&apos;t look like a {s.provider === "groq" ? "Groq key (gsk_…)" : "Anthropic key (sk-ant-…)"}.</p>}
            <label className="block text-sm">
              <span className="text-muted">Model</span>
              <select value={s.model} onChange={(e) => set({ ...s, model: e.target.value })} className="mt-1 h-10 w-full rounded-lg border border-line bg-ink px-3 text-sm">
                {MODELS[s.provider].map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm text-muted">
              <input type="checkbox" className="accent-cyan" checked={s.remember} onChange={(e) => set({ ...s, remember: e.target.checked })} />
              Remember on this device (otherwise forgotten when you close the tab)
            </label>
            <div className="rounded-lg border border-line bg-ink/60 p-3 text-xs leading-relaxed text-muted">
              <span className="text-chalk">Where your key goes:</span> it stays in this browser and is sent with each AI request to
              Blueprint&apos;s server, which passes it straight to {s.provider === "groq" ? "Groq" : "Anthropic"} for that one request.
              The server never stores or logs it. Use a key with a spending limit, and delete it from the provider if you stop using Blueprint.
            </div>
          </div>
        )}

        <div className="mt-6 flex justify-end gap-2">
          {initial.key && <button onClick={() => onSave(DEFAULT_SETTINGS)} className="mr-auto inline-flex h-10 items-center rounded-lg px-3 text-sm text-rose transition-colors hover:bg-rose/10">Forget my key</button>}
          <button onClick={onClose} className="inline-flex h-10 items-center rounded-lg px-3 text-sm text-muted transition-colors hover:text-chalk">Cancel</button>
          <button disabled={!keyOk || (s.provider !== "free" && !s.key)} onClick={() => onSave({ ...s, key: s.key.trim() })}
            className={btnPrimary}>Save</button>
        </div>
      </div>
    </div>
  );
}

export function SettingsButton() {
  const { settings, open } = useSettings();
  const label = settings.provider === "free" ? "Free AI" : settings.provider === "groq" ? "Your Groq key" : "Your Claude key";
  return (
    <button onClick={open} className="inline-flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-md border border-line px-3 text-[13px] text-muted transition-colors duration-150 hover:border-line-strong hover:text-chalk">
      <span className={`h-1.5 w-1.5 rounded-full ${settings.provider === "free" ? "bg-mint" : "bg-cyan"}`} aria-hidden />
      {label}
    </button>
  );
}
