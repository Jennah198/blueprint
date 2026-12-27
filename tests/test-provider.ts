import { listModels } from "@/lib/llm/models";
import type { Provider, ProviderId } from "@/lib/llm/providers";

/**
 * The AI service for live test runs. Defaults to Groq with GROQ_API_KEY. Set EVAL_PROVIDER to gemini, openai,
 * anthropic or groq and EVAL_KEY to that service's key to test on a different service, so test runs don't
 * use up the live site's free Groq allowance (Groq counts limits per account, not per key). EVAL_MODEL is
 * optional: without it, the model the site would recommend for that key is used.
 */
export async function testProvider(): Promise<Provider> {
  const id = (process.env.EVAL_PROVIDER ?? "free") as ProviderId;
  if (id === "free") return { id, key: process.env.GROQ_API_KEY ?? "", model: "openai/gpt-oss-120b" };
  const key = process.env.EVAL_KEY ?? "";
  if (!key) return { id, key, model: "" };
  const model = process.env.EVAL_MODEL ?? (await listModels({ id, key, model: "" })).recommended;
  return { id, key, model };
}
