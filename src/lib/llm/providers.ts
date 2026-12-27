import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { getJson, setJson } from "../server/store";

/**
 * Talking to language models.
 *
 * - "free": the site's own Groq key (GROQ_API_KEY), shared by all visitors within a daily allowance.
 * - "groq": the visitor's own Groq key.
 * - "anthropic": the visitor's own Anthropic key (Claude).
 *
 * A visitor's key is used for that one request and then dropped: it is never stored, cached or
 * logged, and error messages are scrubbed so the key can't be echoed back.
 */

export type ProviderId = "free" | "groq" | "anthropic";
export type Provider = { id: ProviderId; key: string; model: string };

export const ANTHROPIC_MODELS = ["claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5"] as const;
export const GROQ_MODELS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"] as const;

/** How much repository text to send, in characters. Groq's free tier allows ~8k tokens a minute. */
export function contextBudget(p: Provider): number {
  return p.id === "anthropic" ? 160_000 : 14_000;
}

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
  return out.replace(/\b(sk-ant-|gsk_|sk-)[A-Za-z0-9_-]{8,}/g, "[key]");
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

async function groq<T>(p: Provider, system: string, messages: ChatMessage[], schema: z.ZodType<T>, maxTokens: number, deadline: number): Promise<T> {
  const body = (tokens: number) => JSON.stringify({
    model: p.model,
    messages: [{ role: "system", content: system }, ...messages],
    response_format: { type: "json_object" },
    reasoning_effort: "low",
    max_completion_tokens: tokens,
    temperature: 0.2, // low: explanations should be faithful, not creative
  });
  let tokens = maxTokens;
  for (let attempt = 0; attempt < 3; attempt++) {
    const left = deadline - Date.now();
    if (left < 5_000) throw tooSlow();
    let res: Response;
    try {
      res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${p.key}`, "Content-Type": "application/json" },
        body: body(tokens), cache: "no-store", signal: AbortSignal.timeout(Math.min(50_000, left)),
      });
    } catch (e) {
      if ((e as Error)?.name === "TimeoutError" && deadline - Date.now() < 5_000) throw tooSlow();
      throw new LlmError("Couldn't reach the AI provider. Please try again.", 502);
    }
    if (res.status === 429) {
      const why = await res.text().catch(() => "");
      if (/per day|\b(TPD|RPD)\b/.test(why)) {
        // the day's allowance is used up: waiting a few seconds won't help, so say when it comes back
        const when = resetIn(why);
        const err = new LlmError(p.id === "free"
          ? `The free AI has used up today's allowance${when ? `. It comes back ${when}` : ""}. You can add your own free Groq key in Settings to keep going.`
          : `Your Groq key has used up today's allowance${when ? `. It comes back ${when}` : ""}.`, 429, "quota");
        err.retryAfter = resetSeconds(why);
        throw err;
      }
      const wait = Number(res.headers.get("retry-after")) || 8;
      if (wait <= 20 && attempt < 2 && Date.now() + wait * 1000 < deadline - 10_000) { await sleep(wait * 1000 + 300); continue; }
      throw new LlmError(p.id === "free"
        ? "The free AI allowance is busy right now. Try again in a minute, or add your own free Groq key in Settings."
        : "Your Groq key is rate-limited right now. Wait a minute and try again.", 429, "busy");
    }
    if (res.status === 401 || res.status === 403) {
      throw new LlmError(p.id === "free" ? "The site's AI key isn't working. Add your own key in Settings." : "That Groq key was rejected. Check it in Settings.", 401, "auth");
    }
    const text = await res.text();
    if (!res.ok) {
      // Groq returns 400 json_validate_failed when the model's JSON was malformed: worth one retry
      if (res.status === 400 && /json_validate_failed|failed_generation/.test(text) && attempt < 1) continue;
      throw new LlmError(`The AI provider returned an error (${res.status}): ${scrub(text, p.key)}`, 502);
    }
    let content = "";
    try {
      const j = JSON.parse(text) as { choices?: { message?: { content?: string }; finish_reason?: string }[] };
      content = j.choices?.[0]?.message?.content ?? "";
      // cut off mid-answer: retrying with the same limit would just be cut off again
      if (j.choices?.[0]?.finish_reason === "length" && attempt < 1) { tokens = Math.round(tokens * 1.6); continue; }
    } catch {
      throw new LlmError("Unexpected reply from the AI provider.", 502);
    }
    const parsed = schema.safeParse(extractJson(content));
    if (parsed.success) return parsed.data;
    if (attempt < 1) continue;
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
      return await groq({ ...p, model }, system, messages, schema, maxTokens, deadline);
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
    return await (p.id === "anthropic" ? anthropic(p, system, messages, schema, maxTokens, deadline, opts.fetchImpl) : groq(p, system, messages, schema, maxTokens, deadline));
  } catch (e) {
    if (e instanceof LlmError) e.site = p.id === "free";
    throw e;
  }
}
