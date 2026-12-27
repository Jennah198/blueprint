import { describe, expect, test } from "vitest";
import { resetIn } from "@/lib/llm/providers";
import { worthLogging } from "@/lib/server/errors";

describe("provider limits are explained honestly", () => {
  test("the wait Groq gives becomes plain words", () => {
    expect(resetIn("Please try again in 45m20.736s. Need more tokens?")).toBe("in about 46 minutes");
    expect(resetIn("try again in 2h3m1s")).toBe("in about 2 hours");
    expect(resetIn("try again in 12.5s")).toBe("in about a minute");
    expect(resetIn("no hint here")).toBe("");
  });
  test("a used-up day is logged only when it's the site's key", () => {
    expect(worthLogging(429, "quota")).toBe(false); // a visitor used their own allowance
    expect(worthLogging(429, "quota", true)).toBe(true); // Groq's daily limit on the site's key
  });
});

describe("the free allowance moves to the next model", async () => {
  const { complete, freeModelsLeft, freeModels } = await import("@/lib/llm/providers");
  const { z } = await import("zod");
  test("a model that used up its day is skipped, and remembered", async () => {
    const real = globalThis.fetch;
    const asked: string[] = [];
    globalThis.fetch = (async (_u: RequestInfo | URL, init?: RequestInit) => {
      const model = JSON.parse(String(init?.body)).model as string;
      asked.push(model);
      if (model === freeModels()[0]) return new Response(JSON.stringify({ error: { message: "Rate limit reached on tokens per day (TPD): Limit 200000. Please try again in 10m0s." } }), { status: 429 });
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }] }), { status: 200 });
    }) as typeof fetch;
    try {
      const out = await complete({ id: "free", key: "gsk_test", model: freeModels()[0] }, "s", [{ role: "user", content: "q" }], z.object({ ok: z.boolean() }));
      expect(out).toEqual({ ok: true });
      expect(asked).toEqual(freeModels());
      expect(await freeModelsLeft()).toEqual(freeModels().slice(1));
      asked.length = 0;
      await complete({ id: "free", key: "gsk_test", model: freeModels()[0] }, "s", [{ role: "user", content: "q" }], z.object({ ok: z.boolean() }));
      expect(asked).toEqual(freeModels().slice(1)); // the used-up model isn't asked again
    } finally { globalThis.fetch = real; }
  });
});

describe("a slow provider ends in a normal error before the time limit", async () => {
  const { complete } = await import("@/lib/llm/providers");
  const { z } = await import("zod");
  test("past the deadline, no request is even sent", async () => {
    const real = globalThis.fetch;
    let sent = 0;
    globalThis.fetch = (async () => { sent++; return new Response("{}"); }) as typeof fetch;
    try {
      await expect(complete({ id: "groq", key: "gsk_" + "x".repeat(30), model: "openai/gpt-oss-120b" }, "s", [{ role: "user", content: "q" }], z.object({}), { deadline: Date.now() + 1000 }))
        .rejects.toMatchObject({ code: "busy", status: 504 });
      expect(sent).toBe(0);
    } finally { globalThis.fetch = real; }
  });
});

describe("alerts", () => {
  test("off without both settings; on, one message an hour per kind, with the cleaned text only", async () => {
    const { alert } = await import("@/lib/server/errors");
    const sent: { url: string; body: string }[] = [];
    const fake = (async (url: string, init: RequestInit) => { sent.push({ url, body: String(init.body) }); return new Response("{}"); }) as unknown as typeof fetch;
    const entry = { at: "", where: "explain", status: 502, code: "upstream", message: "Groq said no" };
    expect(await alert(entry, fake)).toBe(false);
    process.env.ALERT_TELEGRAM_BOT_TOKEN = "123456:test-token";
    process.env.ALERT_TELEGRAM_CHAT_ID = "42";
    try {
      expect(await alert({ ...entry, where: "alert-test" }, fake)).toBe(true);
      expect(await alert({ ...entry, where: "alert-test" }, fake)).toBe(false); // same kind, same hour
      expect(sent).toHaveLength(1);
      expect(sent[0].url).toBe("https://api.telegram.org/bot123456:test-token/sendMessage");
      expect(JSON.parse(sent[0].body)).toMatchObject({ chat_id: "42" });
      expect(JSON.parse(sent[0].body).text).toContain("Groq said no");
    } finally {
      delete process.env.ALERT_TELEGRAM_BOT_TOKEN;
      delete process.env.ALERT_TELEGRAM_CHAT_ID;
    }
  });
});
