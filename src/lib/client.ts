"use client";

/** Browser-side helpers: settings storage and calling Blueprint's own API. */

export type ProviderChoice = "free" | "groq" | "gemini" | "openai" | "anthropic";
const CHOICES: ProviderChoice[] = ["free", "groq", "gemini", "openai", "anthropic"];
export type Settings = { provider: ProviderChoice; key: string; model: string; remember: boolean };

export const DEFAULT_SETTINGS: Settings = { provider: "free", key: "", model: "", remember: false };
const STORE_KEY = "blueprint:settings";

export function loadSettings(): Settings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(STORE_KEY) ?? window.sessionStorage.getItem(STORE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const s = JSON.parse(raw) as Partial<Settings>;
    const provider: ProviderChoice = CHOICES.includes(s.provider as ProviderChoice) ? (s.provider as ProviderChoice) : "free";
    return { provider, key: typeof s.key === "string" ? s.key : "", model: typeof s.model === "string" ? s.model : "", remember: !!s.remember };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/** Keys live in this tab only (sessionStorage) unless the visitor ticks "remember on this device". */
export function saveSettings(s: Settings) {
  const text = JSON.stringify(s);
  window.localStorage.removeItem(STORE_KEY);
  window.sessionStorage.removeItem(STORE_KEY);
  (s.remember ? window.localStorage : window.sessionStorage).setItem(STORE_KEY, text);
}

export class ApiError extends Error {
  constructor(message: string, public status: number, public code?: string) {
    super(message);
  }
}

export async function api<T>(path: string, body: unknown, settings?: Settings, signal?: AbortSignal): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (settings && settings.provider !== "free" && settings.key) {
    headers["x-llm-provider"] = settings.provider;
    headers["x-llm-key"] = settings.key;
    if (settings.model) headers["x-llm-model"] = settings.model;
  }
  let res: Response;
  try {
    res = await fetch(path, { method: "POST", headers, body: JSON.stringify(body), signal });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError("Couldn't reach Blueprint. Check your connection and try again.", 0);
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  if (!res.ok) throw new ApiError(data.error ?? `Request failed (${res.status}).`, res.status, data.code);
  return data as T;
}

export type Progress = { stage: "reading"; files: string[] } | { stage: "waiting" } | { stage: "writing" } | { stage: "checking" };

/**
 * Like api(), but asks for progress events while an AI answer is written (see src/lib/server/progress.ts).
 * Only progress arrives early; the answer itself arrives once it has been checked.
 */
export async function apiProgress<T>(path: string, body: unknown, settings: Settings | undefined, onProgress: (p: Progress) => void, signal?: AbortSignal): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/x-ndjson" };
  if (settings && settings.provider !== "free" && settings.key) {
    headers["x-llm-provider"] = settings.provider;
    headers["x-llm-key"] = settings.key;
    if (settings.model) headers["x-llm-model"] = settings.model;
  }
  let res: Response;
  try {
    res = await fetch(path, { method: "POST", headers, body: JSON.stringify(body), signal });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError("Couldn't reach Blueprint. Check your connection and try again.", 0);
  }
  if (!res.body || !(res.headers.get("content-type") ?? "").includes("ndjson")) {
    const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
    if (!res.ok) throw new ApiError(data.error ?? `Request failed (${res.status}).`, res.status, data.code);
    return data as T;
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    buf += dec.decode(value ?? new Uint8Array(), { stream: !done });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line) as { stage?: string; result?: T; error?: string; code?: string; status?: number };
      if (msg.error !== undefined) throw new ApiError(msg.error, msg.status ?? 500, msg.code);
      if ("result" in msg) return msg.result as T;
      if (msg.stage) onProgress(msg as Progress);
    }
    if (done) break;
  }
  throw new ApiError("The answer was cut off. Please try again.", 0);
}

/** Plain words for a progress event. */
export function progressText(p: Progress | null): string {
  if (!p) return "Starting";
  if (p.stage === "reading") return p.files.length ? `Reading ${p.files.length} file${p.files.length === 1 ? "" : "s"}` : "Reading the code";
  if (p.stage === "waiting") return "Someone else just asked for this. Waiting for their answer";
  if (p.stage === "writing") return "Writing";
  return "Checking the answer against the code";
}

/** Asks the server whether a key works and which models it can use (the key goes only to its own service). */
export async function checkKey(provider: Exclude<ProviderChoice, "free">, key: string): Promise<{ models: string[]; recommended: string }> {
  let res: Response;
  try {
    res = await fetch("/api/keycheck", { method: "POST", headers: { "x-llm-provider": provider, "x-llm-key": key.trim() } });
  } catch {
    throw new ApiError("Couldn't reach Blueprint. Check your connection and try again.", 0);
  }
  const data = (await res.json().catch(() => ({}))) as { models?: string[]; recommended?: string; error?: string; code?: string };
  if (!res.ok || !data.models) throw new ApiError(data.error ?? `Check failed (${res.status}).`, res.status, data.code);
  return { models: data.models, recommended: data.recommended ?? data.models[0] };
}

export function githubFile(owner: string, repo: string, sha: string, path: string) {
  return `https://github.com/${owner}/${repo}/blob/${sha}/${path.split("/").map(encodeURIComponent).join("/")}`;
}
