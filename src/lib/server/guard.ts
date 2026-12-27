import "server-only";
import { ANTHROPIC_MODELS, GROQ_MODELS, OWN_KEY_PROVIDERS, SERVICE_NAME, type Provider } from "../llm/providers";
import { detectProvider, KEY_HINT, keyLooksRight, MODEL_SHAPE, type KeyProvider } from "../keys";
import { after } from "next/server";
import { recordError, worthLogging } from "./errors";
import { createHash } from "node:crypto";
import { getSession } from "./session";
import { decr, incr, peek } from "./store";

/**
 * Request checks shared by the API routes:
 *  - same-origin only (stops other websites from spending this site's free AI allowance from their visitors' browsers)
 *  - body size cap and JSON parsing
 *  - per-visitor and site-wide limits
 *  - choosing the AI provider from the visitor's settings
 */

export class HttpError extends Error {
  constructor(message: string, public status: number, public code?: string) {
    super(message);
  }
}

export function clientIp(req: Request): string {
  // Vercel and most proxies put the real client first in x-forwarded-for and overwrite what the client sent.
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return (fwd || req.headers.get("x-real-ip") || "local").slice(0, 64);
}

/**
 * Who a limit applies to. A signed-in visitor is counted by their GitHub account, so classmates on one
 * campus Wi-Fi (one shared IP address) each get their own allowance. Everyone else is counted by IP.
 */
export type Visitor = { id: string; signedIn: boolean };

export function visitor(req: Request): Visitor {
  const s = getSession(req);
  return s ? { id: `u:${s.uid}`, signedIn: true } : { id: `ip:${clientIp(req)}`, signedIn: false };
}

/** Visitors' own keys are limited per key (hashed, never stored), not per network. */
const keyId = (key: string) => createHash("sha256").update(key).digest("base64url").slice(0, 16);

export function checkOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite && !["same-origin", "none"].includes(fetchSite)) throw new HttpError("Cross-site requests are not allowed.", 403);
  if (origin) {
    let ok = false;
    try { ok = new URL(origin).host === host; } catch { ok = false; }
    if (!ok) throw new HttpError("Cross-site requests are not allowed.", 403);
  }
}

export async function readJson<T>(req: Request, maxBytes = 48_000): Promise<T> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > maxBytes) throw new HttpError("Request too large.", 413);
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError("Request too large.", 413);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HttpError("Invalid JSON.", 400);
  }
}

const day = () => new Date().toISOString().slice(0, 10);
const hour = () => new Date().toISOString().slice(0, 13);

export const LIMITS = {
  analyzePerHour: Number(process.env.ANALYZE_PER_HOUR ?? 30),
  freeAiPerDay: Number(process.env.FREE_AI_PER_VISITOR_PER_DAY ?? 8),
  freeAiSiteWide: Number(process.env.FREE_AI_SITE_PER_DAY ?? 40),
  ownKeyPerHour: Number(process.env.OWN_KEY_PER_HOUR ?? 120),
};

const SHARED_NOTE = " Everyone on the same Wi-Fi shares this limit; sign in with GitHub to get your own.";

export async function limitAnalyze(who: Visitor) {
  const n = await incr(`rl:an:${who.id}:${hour()}`, 3600);
  if (n > LIMITS.analyzePerHour) {
    throw new HttpError(`You've analysed a lot of new repositories this hour. Please wait a bit.${who.signedIn ? "" : SHARED_NOTE}`, 429);
  }
}

/** Checks (without spending) whether the free allowance has room. */
export async function freeRoom(who: Visitor) {
  const [mine, site] = await Promise.all([peek(`q:${who.id}:${day()}`), peek(`q:site:${day()}`)]);
  return { mine, site, minePerDay: LIMITS.freeAiPerDay, sitePerDay: LIMITS.freeAiSiteWide };
}

/**
 * Spends one AI request from the visitor's allowance and returns a refund for when the AI call fails,
 * so an error at the provider doesn't cost the visitor part of their day.
 * Counting first and checking after (instead of check-then-count) means two requests arriving
 * together can't both slip past the limit.
 */
export async function spendAi(p: Provider, who: Visitor): Promise<() => Promise<void>> {
  if (p.id !== "free") {
    const k = `rl:own:${keyId(p.key)}:${hour()}`;
    const n = await incr(k, 3600);
    if (n > LIMITS.ownKeyPerHour) { await decr(k); throw new HttpError("Too many requests this hour. Please slow down.", 429); }
    return () => decr(k);
  }
  const mineKey = `q:${who.id}:${day()}`, siteKey = `q:site:${day()}`;
  const [mine, site] = await Promise.all([incr(mineKey, 90_000), incr(siteKey, 90_000)]);
  const refund = async () => { await Promise.all([decr(mineKey), decr(siteKey)]); };
  if (site > LIMITS.freeAiSiteWide) {
    await refund();
    throw new HttpError("Today's free AI allowance for the whole site is used up. Add your own key in Settings (a Groq key is free) or come back tomorrow.", 429, "quota");
  }
  if (mine > LIMITS.freeAiPerDay) {
    await refund();
    throw new HttpError(`You've used today's ${LIMITS.freeAiPerDay} free AI explanations. Add your own key in Settings (Groq and Gemini keys are free) to keep going.${who.signedIn ? "" : SHARED_NOTE}`, 429, "quota");
  }
  return refund;
}

export function providerFrom(req: Request, opts: { requireModel?: boolean } = {}): Provider {
  const id = req.headers.get("x-llm-provider") ?? "free";
  const key = (req.headers.get("x-llm-key") ?? "").trim();
  const model = (req.headers.get("x-llm-model") ?? "").trim();
  if ((OWN_KEY_PROVIDERS as readonly string[]).includes(id)) {
    const pid = id as KeyProvider;
    if (!keyLooksRight(pid, key)) {
      const other = detectProvider(key);
      throw new HttpError(other && other !== pid
        ? `That looks like ${other === "gemini" ? "a Gemini" : other === "openai" ? "an OpenAI" : other === "anthropic" ? "an Anthropic" : "a Groq"} key. Choose that service in Settings.`
        : `That doesn't look like ${pid === "openai" || pid === "anthropic" ? "an" : "a"} ${SERVICE_NAME[pid]} key (${KEY_HINT[pid]}).`, 400, "auth");
    }
    if (model && !MODEL_SHAPE.test(model)) throw new HttpError("That model name isn't valid.", 400);
    if (pid === "anthropic") return { id: pid, key, model: (ANTHROPIC_MODELS as readonly string[]).includes(model) ? model : ANTHROPIC_MODELS[0] };
    if (pid === "groq") return { id: pid, key, model: model || GROQ_MODELS[0] };
    // OpenAI and Gemini rename their models often, so the settings panel asks the service for the list
    if (!model && opts.requireModel !== false) throw new HttpError(`Choose a ${SERVICE_NAME[pid]} model in Settings (press Check key to see the ones your key can use).`, 400, "auth");
    return { id: pid, key, model };
  }
  const siteKey = process.env.GROQ_API_KEY;
  if (!siteKey) throw new HttpError("This site has no free AI key configured. Add your own key in Settings.", 503, "quota");
  return { id: "free", key: siteKey, model: process.env.GROQ_MODEL || GROQ_MODELS[0] };
}

/** The visitor-facing error for any failure, logging Blueprint's own failures privately. `where` names the route, e.g. "explain:backend". */
export function errorPayload(e: unknown, where = "api"): { status: number; error: string; code?: string } {
  const status = e instanceof HttpError ? e.status : (e as { status?: number })?.status ?? 500;
  const code = (e as { code?: string })?.code;
  const known = e instanceof HttpError || (e instanceof Error && "status" in e);
  const error = known ? (e as Error).message : "Something went wrong on our side. Please try again.";
  if (!known) console.error("unexpected error:", e instanceof Error ? e.message : e);
  if (worthLogging(known ? status : 500, code, (e as { site?: boolean })?.site === true)) {
    // the real message for unexpected errors (cleaned), the visitor-facing one otherwise
    const entry = { where, status: known ? status : 500, code, message: known ? error : String(e instanceof Error ? e.message : e) };
    try { after(() => recordError(entry)); } catch { void recordError(entry); } // outside a request (tests): just record
  }
  return { status: status >= 400 && status < 600 ? status : 500, error, code };
}

export function errorResponse(e: unknown, where = "api"): Response {
  const { status, error, code } = errorPayload(e, where);
  return Response.json({ error, code }, { status, headers: { "Cache-Control": "no-store" } });
}
