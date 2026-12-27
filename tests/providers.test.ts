import { describe, expect, test } from "vitest";
import { z } from "zod";
import { detectProvider, keyLooksRight } from "@/lib/keys";
import { complete } from "@/lib/llm/providers";
import { pickAnthropic, pickGemini, pickGroq, pickOpenAi } from "@/lib/llm/models";
import { providerFrom } from "@/lib/server/guard";

const K = {
  groq: "gsk_" + "a".repeat(40),
  openai: "sk-proj-" + "b".repeat(40),
  anthropic: "sk-ant-api03-" + "c".repeat(40),
  gemini: "AIza" + "d".repeat(35),
};
const req = (h: Record<string, string>) => new Request("http://x/api", { headers: h });

describe("recognising keys", () => {
  test("a pasted key names its service", () => {
    expect(detectProvider(K.groq)).toBe("groq");
    expect(detectProvider(K.openai)).toBe("openai");
    expect(detectProvider(K.anthropic)).toBe("anthropic"); // not mistaken for OpenAI's sk-
    expect(detectProvider(K.gemini)).toBe("gemini");
    expect(detectProvider("hello")).toBeNull();
  });
  test("the newer Google AI Studio key format (AQ.) is recognised and never leaks", async () => {
    const k = "AQ." + "Ab3_x-9".repeat(7) + "Q";
    expect(detectProvider(k)).toBe("gemini");
    expect(keyLooksRight("gemini", k)).toBe(true);
    const { clean } = await import("@/lib/server/errors");
    expect(clean(`Gemini said: bad key ${k}`)).not.toContain(k.slice(3, 20));
    const { redact } = await import("@/lib/llm/material");
    expect(redact(`const GEMINI = "${k}";`)).not.toContain(k.slice(3, 20));
    const { securityScan } = await import("@/lib/analyze/security");
    const found = securityScan([], { "src/ai.ts": `const key = "${k}";` }, new Set()).findings;
    expect(found.some((f) => f.title.includes("Google AI Studio key"))).toBe(true);
    expect(JSON.stringify(found)).not.toContain(k.slice(3, 20));
  });
  test("shapes", () => {
    expect(keyLooksRight("openai", K.anthropic)).toBe(false);
    expect(keyLooksRight("gemini", "has a space in it and is long enough")).toBe(false);
    for (const [p, k] of Object.entries(K)) expect(keyLooksRight(p as never, k)).toBe(true);
  });
});

describe("the server refuses a key before sending it anywhere", () => {
  test("a key under the wrong service says which one it is", () => {
    expect(() => providerFrom(req({ "x-llm-provider": "openai", "x-llm-key": K.gemini, "x-llm-model": "m" }))).toThrow(/looks like a Gemini key/);
    expect(() => providerFrom(req({ "x-llm-provider": "groq", "x-llm-key": "nope" }))).toThrow(/gsk_/);
  });
  test("OpenAI and Gemini need a model chosen from the key check, except for the check itself", () => {
    expect(() => providerFrom(req({ "x-llm-provider": "gemini", "x-llm-key": K.gemini }))).toThrow(/Check key/);
    expect(providerFrom(req({ "x-llm-provider": "gemini", "x-llm-key": K.gemini }), { requireModel: false })).toMatchObject({ id: "gemini", model: "" });
    expect(() => providerFrom(req({ "x-llm-provider": "openai", "x-llm-key": K.openai, "x-llm-model": "bad model;" }))).toThrow(/model name/);
  });
  test("Claude is limited to the models Blueprint supports", () => {
    expect(providerFrom(req({ "x-llm-provider": "anthropic", "x-llm-key": K.anthropic, "x-llm-model": "claude-2" })).model).toBe("claude-opus-5-6");
  });
});

describe("picking models from what a key can use", () => {
  test("OpenAI: chat models only, newest full model recommended", () => {
    const r = pickOpenAi(["gpt-5.6-terra", "gpt-6.2-sol", "gpt-6.2-sol-mini", "gpt-realtime-2.1-mini", "gpt-image-2", "text-embedding-3-large", "gpt-6.2-sol-2026-11-01", "whisper-1"]);
    expect(r.models).toEqual(["gpt-6.2-sol", "gpt-6.2-sol-mini", "gpt-5.6-terra"]);
    expect(r.recommended).toBe("gpt-6.2-sol");
  });
  test("Gemini: the Flash alias first, no speech or image models", () => {
    const r = pickGemini(["models/gemini-3.8-flash", "models/gemini-flash-latest", "models/gemini-3.1-pro-preview", "models/gemini-3.8-flash-tts", "models/text-embedding-004", "models/imagen-4"]);
    expect(r.recommended).toBe("gemini-flash-latest");
    expect(r.models).not.toContain("gemini-3.8-flash-tts");
    expect(r.models).toContain("gemini-3.1-pro-preview");
  });
  test("Groq and Claude", () => {
    expect(pickGroq(["whisper-large-v3", "openai/gpt-oss-20b", "openai/gpt-oss-120b", "llama-guard-4"]).recommended).toBe("openai/gpt-oss-120b");
    expect(pickAnthropic(["claude-3-haiku", "claude-sonnet-5-6", "claude-opus-5-6"])).toEqual({ models: ["claude-opus-5-6", "claude-sonnet-5-6"], recommended: "claude-opus-5-6" });
  });
});

describe("each service's replies are handled", () => {
  const schema = z.object({ ok: z.boolean() });
  const ok = () => new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }] }));
  async function withFetch(handler: (url: string, body: Record<string, unknown>, headers: Record<string, string>) => Response, run: () => Promise<unknown>) {
    const real = globalThis.fetch;
    globalThis.fetch = (async (u: RequestInfo | URL, init?: RequestInit) => handler(String(u), JSON.parse(String(init?.body ?? "{}")), init?.headers as Record<string, string>)) as typeof fetch;
    try { return await run(); } finally { globalThis.fetch = real; }
  }
  test("Gemini goes to Google's fixed address, and a rejected option is dropped and retried", async () => {
    const seen: { url: string; body: Record<string, unknown> }[] = [];
    const out = await withFetch((url, body) => {
      seen.push({ url, body });
      return "reasoning_effort" in body ? new Response('{"error":{"message":"Unknown name \\"reasoning_effort\\""}}', { status: 400 }) : ok();
    }, () => complete({ id: "gemini", key: K.gemini, model: "gemini-flash-latest" }, "s", [{ role: "user", content: "q" }], schema));
    expect(out).toEqual({ ok: true });
    expect(seen.every((s) => s.url === "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions")).toBe(true);
    expect(seen).toHaveLength(2);
  });
  test("OpenAI with no credit says so plainly, and never echoes the key", async () => {
    const p = withFetch(() => new Response(JSON.stringify({ error: { code: "insufficient_quota", message: `quota for ${K.openai}` } }), { status: 429 }),
      () => complete({ id: "openai", key: K.openai, model: "gpt-6.2-sol" }, "s", [{ role: "user", content: "q" }], schema));
    await expect(p).rejects.toMatchObject({ code: "quota", message: expect.stringContaining("no credit") });
    await expect(p).rejects.not.toMatchObject({ message: expect.stringContaining(K.openai) });
  });
  test("a model the key can't use points to Check key", async () => {
    await expect(withFetch(() => new Response('{"error":{"message":"The model `gpt-9` does not exist"}}', { status: 404 }),
      () => complete({ id: "openai", key: K.openai, model: "gpt-9" }, "s", [{ role: "user", content: "q" }], schema))).rejects.toThrow(/Check key/);
  });
  test("an overloaded model is tried once more, then named, with another model suggested", async () => {
    let calls = 0;
    await expect(withFetch(() => { calls++; return new Response('{"error":{"code":503,"message":"The model is overloaded."}}', { status: 503 }); },
      () => complete({ id: "gemini", key: K.gemini, model: "gemini-flash-latest" }, "s", [{ role: "user", content: "q" }], schema)))
      .rejects.toMatchObject({ code: "busy", status: 503, message: expect.stringMatching(/overloaded with gemini-flash-latest.*another model/) });
    expect(calls).toBe(2);
    let n = 0; // a passing overload is ridden out
    await expect(withFetch(() => (++n === 1 ? new Response("{}", { status: 503 }) : ok()),
      () => complete({ id: "gemini", key: K.gemini, model: "m" }, "s", [{ role: "user", content: "q" }], schema))).resolves.toEqual({ ok: true });
  });
  test("a rejected key", async () => {
    await expect(withFetch(() => new Response("{}", { status: 401 }),
      () => complete({ id: "gemini", key: K.gemini, model: "m" }, "s", [{ role: "user", content: "q" }], schema))).rejects.toMatchObject({ code: "auth", message: expect.stringContaining("Google Gemini key was rejected") });
  });
});
