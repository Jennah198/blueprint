"use client";

import { Check, ExternalLink, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { checkKey, DEFAULT_SETTINGS, loadSettings, saveSettings, type ProviderChoice, type Settings } from "@/lib/client";
import { detectProvider, KEY_HINT, keyLooksRight } from "@/lib/keys";
import { signInHref, useAuth } from "./Auth";
import { btnPrimary, btnSecondary } from "./ui";

type Ctx = { settings: Settings; setSettings: (s: Settings) => void; open: () => void };
const SettingsContext = createContext<Ctx>({ settings: DEFAULT_SETTINGS, setSettings: () => {}, open: () => {} });
export const useSettings = () => useContext(SettingsContext);

type Own = Exclude<ProviderChoice, "free">;

/** Each service as people know it: who makes it, whether a key is free, and where to get one. */
const SERVICES: Record<Own, { name: string; short: string; cost: string; getKey: string; placeholder: string; note?: string }> = {
  groq: {
    name: "Groq", short: "Groq", cost: "Free key", getKey: "https://console.groq.com/keys", placeholder: "gsk_…",
    note: "Free, with daily limits. Fast open models (gpt-oss).",
  },
  gemini: {
    name: "Google Gemini", short: "Gemini", cost: "Free key", getKey: "https://aistudio.google.com/apikey", placeholder: "AIza… or AQ.…",
    note: "Free tier with generous limits. On the free tier Google may use what you send to improve its products, so don't use it for private code.",
  },
  openai: {
    name: "OpenAI (GPT)", short: "GPT", cost: "Paid", getKey: "https://platform.openai.com/api-keys", placeholder: "sk-…",
    note: "Billed to your OpenAI account. A ChatGPT Plus subscription doesn't include API use.",
  },
  anthropic: {
    name: "Anthropic (Claude)", short: "Claude", cost: "Paid", getKey: "https://console.anthropic.com/settings/keys", placeholder: "sk-ant-…",
    note: "Billed to your Anthropic account. A Claude Pro or Max subscription doesn't give you an API key.",
  },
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

type Checked = { provider: Own; key: string; models: string[] } | null;

function SettingsDialog({ initial, onClose, onSave }: { initial: Settings; onClose: () => void; onSave: (s: Settings) => void }) {
  const [s, set] = useState<Settings>(initial);
  const [status, setStatus] = useState<{ left: number; perDay: number; freeConfigured: boolean; backIn?: string } | null>(null);
  // the saved key counts as checked, with its saved model, so reopening Settings doesn't force a re-check
  const [checked, setChecked] = useState<Checked>(initial.provider !== "free" && initial.key ? { provider: initial.provider, key: initial.key, models: initial.model ? [initial.model] : [] } : null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState("");
  const [switched, setSwitched] = useState("");
  const auth = useAuth();
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/status").then((r) => r.json()).then(setStatus).catch(() => {});
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    panel.current?.querySelector<HTMLElement>("button, input")?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const own = s.provider === "free" ? null : SERVICES[s.provider];
  const key = s.key.trim();
  const shapeOk = s.provider === "free" || keyLooksRight(s.provider, key);
  const isChecked = !!checked && checked.provider === s.provider && checked.key === key;

  const choose = (provider: ProviderChoice) => { set({ ...s, provider, model: "" }); setCheckError(""); setSwitched(""); };
  const typeKey = (value: string) => {
    // pasted a key from another service? switch to it, and say so
    const found = detectProvider(value);
    if (found && found !== s.provider) {
      set({ ...s, key: value, provider: found, model: "" });
      setSwitched(`That's ${SERVICES[found].name === "Google Gemini" ? "a Gemini" : SERVICES[found].short === "GPT" ? "an OpenAI" : SERVICES[found].short === "Claude" ? "an Anthropic" : "a Groq"} key, so ${SERVICES[found].name} is selected.`);
    } else {
      set({ ...s, key: value });
    }
    setCheckError("");
  };
  const runCheck = async () => {
    if (s.provider === "free") return;
    setChecking(true);
    setCheckError("");
    try {
      const r = await checkKey(s.provider, key);
      setChecked({ provider: s.provider, key, models: r.models });
      set((cur) => ({ ...cur, model: r.models.includes(cur.model) ? cur.model : r.recommended }));
    } catch (e) {
      setChecked(null);
      setCheckError(e instanceof Error ? e.message : "The check failed.");
    } finally {
      setChecking(false);
    }
  };

  const canSave = s.provider === "free" || (shapeOk && isChecked && !!s.model);
  const freeLine = !status ? "A shared daily allowance"
    : !status.freeConfigured ? "Not available on this server"
      : status.backIn ? `Used up for today. It comes back ${status.backIn}`
        : `${status.left} of ${status.perDay} free AI requests left for you today`;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4 pt-16 sm:pt-24" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="settings-title" className="w-full max-w-lg rounded-2xl border border-line-strong bg-paper p-6 shadow-[0_24px_64px_rgb(0_0_0/0.5)]">
        <div className="flex items-center justify-between">
          <h2 id="settings-title" className="text-lg font-medium">AI settings</h2>
          <button onClick={onClose} className="rounded-md p-1.5 text-faint transition-colors hover:text-chalk" aria-label="Close settings"><X size={16} strokeWidth={1.5} aria-hidden /></button>
        </div>
        <p className="mt-2 text-sm text-muted">
          The automatic analysis (stack, routes, data model, security checks, diagrams) is always free and needs no AI.
          AI writes the explanations, answers questions and runs interview practice. Use the free allowance, or your own key from any of these services
        </p>

        <fieldset className="mt-5 space-y-2">
          <legend className="sr-only">Which AI to use</legend>
          <Choice id="free" current={s.provider} onChoose={choose} title="Free allowance" tag="Free" sub={freeLine} />
          {(Object.keys(SERVICES) as Own[]).map((id) => (
            <Choice key={id} id={id} current={s.provider} onChoose={choose} title={`My own ${SERVICES[id].name} key`} tag={SERVICES[id].cost}
              sub={SERVICES[id].note ?? ""} />
          ))}
        </fieldset>

        {s.provider === "free" && auth.configured && !auth.user && (
          <p className="mt-3 text-xs text-muted">
            Sharing Wi-Fi? Everyone on one network shares the free allowance. <a href={signInHref()} className="text-chalk underline underline-offset-4">Sign in with GitHub</a> to get your own
          </p>
        )}

        {own && (
          <div className="mt-5 space-y-3">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <label htmlFor="api-key" className="text-muted">{own.name} API key</label>
              <a href={own.getKey} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-muted underline underline-offset-4 hover:text-chalk">
                Get a key <ExternalLink size={12} strokeWidth={1.5} aria-hidden />
              </a>
            </div>
            <div className="flex gap-2">
              <input id="api-key" type="password" autoComplete="off" spellCheck={false} value={s.key} onChange={(e) => typeKey(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && shapeOk && key && void runCheck()}
                placeholder={own.placeholder}
                className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-ink px-3 font-mono text-sm outline-none focus:border-cyan/60" />
              <button onClick={runCheck} disabled={!key || !shapeOk || checking} className={btnSecondary}>
                {checking ? "Checking" : isChecked ? <><Check size={14} strokeWidth={1.5} aria-hidden /> Works</> : "Check key"}
              </button>
            </div>
            <div aria-live="polite" className="space-y-1 text-xs">
              {switched && <p className="text-muted">{switched}</p>}
              {key && !shapeOk && <p className="text-amber">That doesn&apos;t look right: {KEY_HINT[s.provider as Own]}</p>}
              {checkError && <p className="text-amber">{checkError}</p>}
              {isChecked && checked!.models.length > 1 && <p className="text-muted">The key works. It can use {checked!.models.length} models; the recommended one is chosen</p>}
              {!isChecked && shapeOk && key && !checking && !checkError && <p className="text-muted">Press Check key: it asks {own.name} whether the key works and which models it can use</p>}
            </div>
            {isChecked && checked!.models.length > 0 && (
              <label className="block text-sm">
                <span className="text-muted">Model</span>
                <select value={s.model} onChange={(e) => set({ ...s, model: e.target.value })} className="mt-1 h-10 w-full rounded-lg border border-line bg-ink px-3 font-mono text-sm">
                  {checked!.models.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </label>
            )}
            <label className="flex items-center gap-2 text-sm text-muted">
              <input type="checkbox" className="accent-cyan" checked={s.remember} onChange={(e) => set({ ...s, remember: e.target.checked })} />
              Remember on this device (otherwise forgotten when you close the tab)
            </label>
            <div className="rounded-lg border border-line bg-ink/60 p-3 text-xs leading-relaxed text-muted">
              <span className="text-chalk">Where your key goes:</span> it stays in this browser and is sent with each AI request to
              Blueprint&apos;s server, which passes it straight to {own.name} for that one request. The server never stores or logs it.
              Set a spending limit on your account, and delete the key there if you stop using Blueprint.
            </div>
          </div>
        )}

        <details className="mt-4 text-xs text-muted">
          <summary className="cursor-pointer select-none text-muted hover:text-chalk">What can&apos;t be used</summary>
          <ul className="mt-2 list-disc space-y-1 pl-4 leading-relaxed">
            <li>Chat subscriptions (ChatGPT Plus, Claude Pro or Max, Gemini Advanced). They don&apos;t come with an API key; API use is billed separately on each developer site</li>
            <li>Models on your own computer (Ollama, LM Studio). Blueprint&apos;s server can&apos;t reach your machine</li>
            <li>Other services (OpenRouter, Mistral, DeepSeek, Azure). Not supported yet, and keys are only ever sent to the four services above</li>
            <li>Very large repositories. Blueprint reads up to 120 important files, so answers about huge projects cover only part of them</li>
          </ul>
        </details>

        <div className="mt-6 flex justify-end gap-2">
          {initial.key && <button onClick={() => onSave(DEFAULT_SETTINGS)} className="mr-auto inline-flex h-10 items-center rounded-lg px-3 text-sm text-rose transition-colors hover:bg-rose/10">Forget my key</button>}
          <button onClick={onClose} className="inline-flex h-10 items-center rounded-lg px-3 text-sm text-muted transition-colors hover:text-chalk">Cancel</button>
          <button disabled={!canSave} onClick={() => onSave(s.provider === "free" ? { ...DEFAULT_SETTINGS } : { ...s, key })} className={btnPrimary}
            title={canSave ? undefined : "Check the key first"}>Save</button>
        </div>
      </div>
    </div>
  );
}

function Choice({ id, current, onChoose, title, tag, sub }: { id: ProviderChoice; current: ProviderChoice; onChoose: (p: ProviderChoice) => void; title: string; tag: string; sub: string }) {
  return (
    <label className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${current === id ? "border-cyan/60 bg-paper-2" : "border-line hover:border-line-strong"}`}>
      <input type="radio" name="provider" className="mt-1 accent-cyan" checked={current === id} onChange={() => onChoose(id)} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-medium">{title}</span>
          <span className="shrink-0 font-mono text-[11px] text-faint">{tag}</span>
        </span>
        {sub && <span className="mt-0.5 block text-xs text-muted">{sub}</span>}
      </span>
    </label>
  );
}

export function SettingsButton() {
  const { settings, open } = useSettings();
  const label = settings.provider === "free" ? "Free AI" : `Your ${SERVICES[settings.provider].short} key`;
  return (
    <button onClick={open} aria-label={`AI settings: ${label}`} className="inline-flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-md border border-line px-3 text-[13px] text-muted transition-colors duration-150 hover:border-line-strong hover:text-chalk">
      <span className={`h-1.5 w-1.5 rounded-full ${settings.provider === "free" ? "bg-mint" : "bg-cyan"}`} aria-hidden />
      <span className="sm:hidden">AI</span><span className="hidden sm:inline">{label}</span>
    </button>
  );
}
