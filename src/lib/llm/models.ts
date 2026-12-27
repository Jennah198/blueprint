import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { ANTHROPIC_MODELS, GROQ_MODELS, LlmError, SERVICE_NAME, type Provider } from "./providers";

/**
 * "Check key": asks the service which models this key can use, so visitors never have to type a model
 * name and Blueprint never offers one that has been retired. Only fixed addresses are called.
 */
export type ModelList = { models: string[]; recommended: string };

/** Speech, image, embedding, realtime and other models that can't write a JSON explanation. */
const NOT_CHAT = /(audio|realtime|transcri|tts|speech|whisper|image|dall-e|vision-preview|embed|moderation|search|computer|codex|instruct|davinci|babbage|guard|playai|orpheus|robotics|live|native|aqa|learnlm|veo|imagen|lyria|compound)/i;
const DATED = /-\d{4}-\d{2}-\d{2}$|-\d{8}$/; // dated snapshots duplicate their undated name

/** Newest first: compares the version numbers inside a model name ("gpt-6.2-sol" > "gpt-5.6-terra"). */
function version(id: string): number {
  const m = id.match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : 0;
}

export function pickOpenAi(ids: string[]): ModelList {
  const models = ids.filter((id) => /^(gpt-|o\d)/.test(id) && !NOT_CHAT.test(id) && !DATED.test(id))
    .sort((a, b) => version(b) - version(a) || a.length - b.length || a.localeCompare(b));
  // the newest full model; "mini"/"nano" are cheaper but miss more
  const recommended = models.find((id) => id.startsWith("gpt-") && !/mini|nano|chat|pro/.test(id)) ?? models[0] ?? "";
  return { models, recommended };
}

export function pickGemini(ids: string[]): ModelList {
  const models = ids.map((id) => id.replace(/^models\//, "")).filter((id) => /^gemini-/.test(id) && !NOT_CHAT.test(id) && !/-exp|-\d{3}$/.test(id))
    .sort((a, b) => Number(/latest/.test(b)) - Number(/latest/.test(a)) || version(b) - version(a) || a.localeCompare(b));
  // Flash: good answers, and the free tier allows far more of it than of Pro
  const recommended = models.find((id) => id === "gemini-flash-latest") ?? models.find((id) => /flash/.test(id) && !/lite/.test(id)) ?? models[0] ?? "";
  return { models, recommended };
}

export function pickGroq(ids: string[]): ModelList {
  const models = ids.filter((id) => !NOT_CHAT.test(id)).sort((a, b) => Number(GROQ_MODELS.includes(b as never)) - Number(GROQ_MODELS.includes(a as never)) || a.localeCompare(b));
  return { models, recommended: models.find((id) => id === GROQ_MODELS[0]) ?? models[0] ?? "" };
}

/** Claude: only the models Blueprint is built and tested for (older ones lack features it uses). */
export function pickAnthropic(ids: string[]): ModelList {
  const models = ANTHROPIC_MODELS.filter((m) => ids.includes(m));
  return { models: [...models], recommended: models[0] ?? "" };
}

async function getJson(url: string, headers: Record<string, string>, name: string): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new LlmError(`Couldn't reach ${name}. Please try again.`, 502);
  }
  if (res.status === 400 || res.status === 401 || res.status === 403) throw new LlmError(`${name} rejected this key. Check that you copied all of it.`, 401, "auth");
  if (res.status === 429) throw new LlmError(`${name} is rate-limiting this key right now. Wait a minute and check again.`, 429, "busy");
  if (!res.ok) throw new LlmError(`${name} answered ${res.status}. Please try again later.`, 502);
  return res.json();
}

export async function listModels(p: Provider): Promise<ModelList> {
  const name = SERVICE_NAME[p.id];
  let list: ModelList;
  if (p.id === "groq") {
    const j = (await getJson("https://api.groq.com/openai/v1/models", { Authorization: `Bearer ${p.key}` }, name)) as { data?: { id: string }[] };
    list = pickGroq((j.data ?? []).map((m) => m.id));
  } else if (p.id === "openai") {
    const j = (await getJson("https://api.openai.com/v1/models", { Authorization: `Bearer ${p.key}` }, name)) as { data?: { id: string }[] };
    list = pickOpenAi((j.data ?? []).map((m) => m.id));
  } else if (p.id === "gemini") {
    const j = (await getJson("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { "x-goog-api-key": p.key }, name)) as
      { models?: { name: string; supportedGenerationMethods?: string[] }[] };
    list = pickGemini((j.models ?? []).filter((m) => m.supportedGenerationMethods?.includes("generateContent")).map((m) => m.name));
  } else if (p.id === "anthropic") {
    const client = new Anthropic({ apiKey: p.key, baseURL: "https://api.anthropic.com", maxRetries: 1, timeout: 15_000 });
    try {
      const ids: string[] = [];
      for await (const m of client.models.list({ limit: 100 })) ids.push(m.id);
      list = pickAnthropic(ids);
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new LlmError("Anthropic rejected this key. Check that you copied all of it.", 401, "auth");
      if (e instanceof Anthropic.RateLimitError) throw new LlmError("Anthropic is rate-limiting this key right now. Wait a minute and check again.", 429, "busy");
      throw new LlmError("Couldn't reach Anthropic. Please try again.", 502);
    }
  } else {
    throw new LlmError("The free allowance needs no key.", 400);
  }
  if (!list.models.length) throw new LlmError(`This ${name} key works, but it can't use any model Blueprint can work with.`, 400);
  return list;
}
