import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { getJson, setJson } from "../server/store";

/**
 * Talking to language models.
 *
 * - "free": the site's own Groq key (GROQ_API_KEY), shared by all visitors within a daily allowance.
 * - "groq", "gemini", "openai", "anthropic": the visitor's own key for that service.
 *
 * Groq, OpenAI and Google Gemini all speak the same "chat completions" protocol, so they share one
 * code path below (each with its own address, options and error wording); Claude goes through
 * Anthropic's SDK. Every address is fixed in this file, so a key can only ever be sent to the
 * service it belongs to.
 *
 * A visitor's key is used for that one request and then dropped: it is never stored, cached or
 * logged, and error messages are scrubbed so the key can't be echoed back.
 */

export type ProviderId = "free" | "groq" | "gemini" | "openai" | "anthropic";
export const OWN_KEY_PROVIDERS = ["groq", "gemini", "openai", "anthropic"] as const;
export type Provider = { id: ProviderId; key: string; model: string };

export const ANTHROPIC_MODELS = ["claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5"] as const;
export const GROQ_MODELS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"] as const;

/** How much repository text to send, in characters. Groq's free tier allows ~8k tokens a minute. */
export function contextBudget(p: Provider): number {
  if (p.id === "anthropic") return 160_000;
  if (p.id === "openai" || p.id === "gemini") return 60_000;
  return 14_000;
}

/** The service's name as people know it, for messages. */
export const SERVICE_NAME: Record<ProviderId, string> = { free: "the free AI", groq: "Groq", gemini: "Google Gemini", openai: "OpenAI", anthropic: "Anthropic" };

/** "Please try again in 45m20.7s" → 2721 (seconds), or 0 when the text gives no wait. */
export function resetSeconds(text: string): number {
  const m = text.match(/try again in (?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?/i);
  if (!m || !(m[1] || m[2] || m[3])) return 0;
  return Math.ceil(Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0));
}

/** "Please try again in 45m20.7s" → "in about 46 minutes". */
export function resetIn(text: string): string {
  const secs = resetSeconds(text);
  if (!secs) return "";
  const minutes = Math.ceil(secs / 60);
  if (minutes <= 1) return "in about a minute";
  if (minutes < 90) return `in about ${minutes} minutes`;
  return `in about ${Math.round(minutes / 60)} hours`;
}

export class LlmError extends Error {
  /** True when the failure happened on the site's own key (the free allowance), so it's Blueprint's problem to fix. */
  site = false;
  /** For a used-up daily allowance: seconds until the provider says it comes back. */
  retryAfter = 0;
  constructor(message: string, public status = 502, public code: "busy" | "auth" | "quota" | "bad_output" | "refused" | "upstream" = "upstream") {
    super(message);
  }
}

export type ChatMessage = { role: "user" | "assistant"; content: string };

/**
 * How long one AI answer may take, retries and fallbacks included. It stays well under the routes'
 * 300-second limit so a slow provider ends in a normal error (refund, lock released), never a cut-off.
 */
export const AI_DEADLINE_MS = 240_000;

const tooSlow = () => new LlmError("The AI took too long to answer. Please try again.", 504, "busy");

function scrub(text: string, key: string) {
  let out = String(text ?? "").slice(0, 300);
  if (key) out = out.split(key).join("[key]");
  return out.replace(/\b(sk-ant-|gsk_|sk-)[A-Za-z0-9_-]{8,}/g, "[key]").replace(/\bAIza[0-9A-Za-z_-]{20,}|\bAQ\.[A-Za-z0-9_-]{20,}/g, "[key]");
}

/** Pull the first JSON object out of a model reply (some models wrap it in prose or fences). */
export function extractJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try { return JSON.parse(t); } catch { /* fall through */ }
  const start = t.indexOf("{"), end = t.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try { return JSON.parse(t.slice(start, end + 1)); } catch { /* fall through */ }
  }
  throw new LlmError("The AI answered in a format Blueprint couldn't read. Please try again.", 502, "bad_output");
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Service = {
  url: string;
  headers: (key: string) => Record<string, string>;
  /** The request body. Options in `optional` are dropped and the request retried if the model rejects them. */
  body: (model: string, messages: unknown[], tokens: number) => Record<string, unknown>;
  optional: string[];
};

const SERVICES: Record<"groq" | "openai" | "gemini", Service> = {
  groq: {
    url: "https://api.groq.com/openai/v1/chat/completions",
    headers: (key) => ({ Authorization: `Bearer ${key}` }),
    body: (model, messages, tokens) => ({
      model, messages, response_format: { type: "json_object" }, reasoning_effort: "low", max_completion_tokens: tokens,
      temperature: 0.2, // low: explanations should be faithful, not creative
    }),
    optional: ["reasoning_effort", "temperature"],
  },
  openai: {
    url: "https://api.openai.com/v1/chat/completions",
    headers: (key) => ({ Authorization: `Bearer ${key}` }),
    // Reasoning models spend part of the budget thinking, and they don't accept a temperature.
    body: (model, messages, tokens) => ({ model, messages, response_format: { type: "json_object" }, reasoning_effort: "low", max_completion_tokens: Math.max(tokens * 4, 8000) }),
    optional: ["reasoning_effort", "response_format"],
  },
  gemini: {
    url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    headers: (key) => ({ Authorization: `Bearer ${key}` }),
    body: (model, messages, tokens) => ({ model, messages, response_format: { type: "json_object" }, reasoning_effort: "low", max_tokens: Math.max(tokens * 4, 8000) }),
    optional: ["reasoning_effort", "response_format"],
  },
};

/** Which optional setting a "bad request" reply complains about, if any. */
function rejectedOption(text: string, optional: string[]): string | null {
  return optional.find((o) => text.includes(o) || (o === "reasoning_effort" && /reasoning|thinking/i.test(text)) || (o === "temperature" && /temperature/i.test(text))) ?? null;
}

async function compat<T>(p: Provider, system: string, messages: ChatMessage[], schema: z.ZodType<T>, maxTokens: number, deadline: number): Promise<T> {
  const svc = SERVICES[p.id === "free" ? "groq" : (p.id as "groq" | "openai" | "gemini")];
  const name = SERVICE_NAME[p.id === "free" ? "groq" : p.id];
  const free = p.id === "free";
  const dropped = new Set<string>();
  const body = (tokens: number) => {
    const b = svc.body(p.model, [{ role: "system", content: system }, ...messages], tokens);
    for (const o of dropped) delete b[o];
    return JSON.stringify(b);
  };
  let tokens = maxTokens;
  for (let attempt = 0; attempt < 4; attempt++) {
    const left = deadline - Date.now();
    if (left < 5_000) throw tooSlow();
    let res: Response;
    try {
      res = await fetch(svc.url, {
        method: "POST",
        headers: { ...svc.headers(p.key), "Content-Type": "application/json" },
        body: body(tokens), cache: "no-store", signal: AbortSignal.timeout(Math.min(free ? 50_000 : 120_000, left)),
      });
    } catch (e) {
      if ((e as Error)?.name === "TimeoutError") {
        if (free) throw tooSlow();
        throw new LlmError(`${name} took too long to answer with ${p.model}. Try again, or choose a faster model in Settings.`, 504, "busy");
      }
      throw new LlmError(`Couldn't reach ${free ? "the AI provider" : name}. Please try again.`, 502);
    }
    if (res.status === 429 || res.status === 402) {
      const why = await res.text().catch(() => "");
      if (res.status === 402 || /insufficient_quota|billing|credit|exceeded your current quota/i.test(why)) {
        throw new LlmError(`Your ${name} account has no credit left for the API. Add billing on ${name}'s site, or use another key.`, 402, "quota");
      }
      if (/per day|per_day|PerDay|\b(TPD|RPD)\b/i.test(why)) {
        // the day's allowance is used up: waiting a few seconds won't help, so say when it comes back
        const when = resetIn(why);
        const err = new LlmError(free
          ? `The free AI has used up today's allowance${when ? `. It comes back ${when}` : ""}. You can add your own key in Settings to keep going.`
          : `Your ${name} key has used up today's allowance${when ? `. It comes back ${when}` : ""}.`, 429, "quota");
        err.retryAfter = resetSeconds(why);
        throw err;
      }
      const wait = Number(res.headers.get("retry-after")) || 8;
      if (wait <= 20 && attempt < 2 && Date.now() + wait * 1000 < deadline - 10_000) { await sleep(wait * 1000 + 300); continue; }
      throw new LlmError(free
        ? "The free AI allowance is busy right now. Try again in a minute, or add your own key in Settings."
        : `Your ${name} key is rate-limited right now. Wait a minute and try again.`, 429, "busy");
    }
    if (res.status === 401 || res.status === 403) {
      throw new LlmError(free ? "The site's AI key isn't working. Add your own key in Settings." : `That ${name} key was rejected. Check it in Settings.`, 401, "auth");
    }
    // overloaded (503) or a passing server error: worth one more try; then say which model was busy,
    // since another model of the same service usually runs on different servers
    if (res.status === 503 || res.status === 500 || res.status === 529) {
      await res.text().catch(() => "");
      if (attempt < 1 && Date.now() + 3_000 < deadline - 10_000) { await sleep(2_500); continue; }
      throw new LlmError(free
        ? "The free AI is overloaded right now. Try again in a few minutes, or add your own key in Settings."
        : `${name} is overloaded with ${p.model} right now. Try again in a few minutes, or choose another model in Settings.`, 503, "busy");
    }
    const text = await res.text();
    if (!res.ok) {
      if (res.status === 400) {
        // a model that doesn't take one of the optional settings: drop it and ask again
        const opt = rejectedOption(text, svc.optional.filter((o) => !dropped.has(o)));
        if (opt) { dropped.add(opt); continue; }
        // Groq returns 400 json_validate_failed when the model's JSON was malformed: worth one retry
        if (/json_validate_failed|failed_generation/.test(text) && attempt < 1) continue;
      }
      if (res.status === 404 || /model[^.]{0,40}(not found|does not exist|not supported)/i.test(text)) {
        throw new LlmError(`${name} doesn't offer the model "${p.model}" to this key. Open Settings and press Check key to see which ones it can use.`, 400);
      }
      throw new LlmError(`${free ? "The AI provider" : name} returned an error (${res.status}): ${scrub(text, p.key)}`, 502);
    }
    let content = "";
    try {
      const j = JSON.parse(text) as { choices?: { message?: { content?: string | null }; finish_reason?: string }[] };
      content = j.choices?.[0]?.message?.content ?? "";
      // cut off mid-answer: retrying with the same limit would just be cut off again
      if (j.choices?.[0]?.finish_reason === "length" && attempt < 2) { tokens = Math.round(tokens * 1.6); continue; }
    } catch {
      throw new LlmError(`Unexpected reply from ${free ? "the AI provider" : name}.`, 502);
    }
    const parsed = schema.safeParse(extractJson(content));
    if (parsed.success) return parsed.data;
    if (attempt < 2) continue;
    throw new LlmError("The AI answered in a format Blueprint couldn't read. Please try again.", 502, "bad_output");
  }
  throw new LlmError("The AI provider is busy. Please try again.", 429, "busy");
}

async function anthropic<T>(p: Provider, system: string, messages: ChatMessage[], schema: z.ZodType<T>, maxTokens: number, deadline: number, fetchImpl?: typeof fetch): Promise<T> {
  // baseURL is pinned so an environment variable on the server can never send visitors' keys elsewhere.
  // One retry at most, each attempt limited to half the time left, so both fit before the deadline.
  const left = deadline - Date.now();
  if (left < 10_000) throw tooSlow();
  const client = new Anthropic({ apiKey: p.key, baseURL: "https://api.anthropic.com", maxRetries: 1, timeout: Math.floor(left / 2), ...(fetchImpl ? { fetch: fetchImpl } : {}) });
  const run = (structured: boolean) => client.beta.messages.stream({
    model: p.model,
    max_tokens: Math.max(maxTokens * 4, 16_000),
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: structured ? { effort: "medium", format: betaZodOutputFormat(schema) } : { effort: "medium" },
    system,
    messages,
  }).finalMessage();
  try {
    let msg;
    try {
      msg = await run(true);
    } catch (e) {
      // If the API can't take this schema as a structured-output format, the prompt already describes
      // the JSON shape: ask again without the format and validate the reply ourselves.
      if (e instanceof Anthropic.BadRequestError && /schema|output_config|format/i.test(e.message)) msg = await run(false);
      else throw e;
    }
    if (msg.stop_reason === "refusal") throw new LlmError("Claude declined to answer this request.", 422, "refused");
    if (msg.stop_reason !== "end_turn") throw new LlmError(`Claude stopped early (${msg.stop_reason}). Please try again.`, 502, "bad_output");
    const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    const parsed = schema.safeParse(extractJson(text));
    if (!parsed.success) throw new LlmError("Claude's answer didn't match the expected format. Please try again.", 502, "bad_output");
    return parsed.data;
  } catch (e) {
    if (e instanceof LlmError) throw e;
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
      throw new LlmError("That Anthropic key was rejected. Check it in Settings.", 401, "auth");
    }
    if (e instanceof Anthropic.RateLimitError) throw new LlmError("Your Anthropic key is rate-limited. Wait a moment and try again.", 429, "busy");
    if (e instanceof Anthropic.BadRequestError) {
      const m = scrub(e.message, p.key);
      if (/credit balance/i.test(m)) throw new LlmError("Your Anthropic account has no credits left.", 402, "quota");
      throw new LlmError(`Anthropic rejected the request: ${m}`, 400);
    }
    if (e instanceof Anthropic.APIConnectionTimeoutError) throw tooSlow();
    if (e instanceof Anthropic.APIError) throw new LlmError(`Anthropic returned an error (${e.status ?? "?"}).`, 502);
    throw new LlmError("Couldn't reach Anthropic. Please try again.", 502);
  }
}

// ---- the free allowance: several models, so one running out isn't the end of the day ---------------

/**
 * Groq counts its free limits per model, so when the main model is busy this minute or has used up its
 * day, the free allowance moves on to the next one. A model that has used up its day is remembered
 * (until Groq says it comes back), so later visitors don't wait on a request that is sure to fail.
 */
const spentKey = (model: string) => `ai:spent:${model}`;

export async function freeModelsLeft(models: readonly string[] = freeModels()): Promise<string[]> {
  const spent = await Promise.all(models.map((m) => getJson<number>(spentKey(m)).catch(() => null)));
  return models.filter((_, i) => !spent[i]);
}

export function freeModels(preferred = process.env.GROQ_MODEL || GROQ_MODELS[0]): string[] {
  return [preferred, ...GROQ_MODELS.filter((m) => m !== preferred)];
}

/** When the free allowance comes back, for the message shown once every free model has used up its day. */
export async function freeBackIn(): Promise<string> {
  const until = (await Promise.all(freeModels().map((m) => getJson<number>(spentKey(m)).catch(() => null)))).filter((v): v is number => !!v);
  if (!until.length) return "";
  return resetIn(`try again in ${Math.max(1, Math.round((Math.min(...until) - Date.now()) / 1000))}s`);
}

async function freeComplete<T>(p: Provider, system: string, messages: ChatMessage[], schema: z.ZodType<T>, maxTokens: number, deadline: number): Promise<T> {
  const models = await freeModelsLeft(freeModels(p.model));
  if (!models.length) {
    const when = await freeBackIn();
    throw new LlmError(`The free AI has used up today's allowance${when ? `. It comes back ${when}` : ""}. You can add your own key in Settings to keep going.`, 429, "quota");
  }
  let last: unknown;
  for (const model of models) {
    try {
      return await compat({ ...p, model }, system, messages, schema, maxTokens, deadline);
    } catch (e) {
      last = e;
      if (!(e instanceof LlmError) || (e.code !== "quota" && e.code !== "busy")) throw e;
      if (e.code === "quota") {
        const secs = e.retryAfter || 3600;
        await setJson(spentKey(model), Date.now() + secs * 1000, secs).catch(() => {});
      }
    }
  }
  throw last;
}

export async function complete<T>(p: Provider, system: string, messages: ChatMessage[], schema: z.ZodType<T>, opts: { maxTokens?: number; fetchImpl?: typeof fetch; deadline?: number } = {}): Promise<T> {
  const maxTokens = opts.maxTokens ?? 3000;
  const deadline = opts.deadline ?? Date.now() + AI_DEADLINE_MS;
  try {
    if (p.id === "free") return await freeComplete(p, system, messages, schema, maxTokens, deadline);
    return await (p.id === "anthropic" ? anthropic(p, system, messages, schema, maxTokens, deadline, opts.fetchImpl) : compat(p, system, messages, schema, maxTokens, deadline));
  } catch (e) {
    if (e instanceof LlmError) e.site = p.id === "free";
    throw e;
  }
}
