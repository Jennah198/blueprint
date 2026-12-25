import { test } from "vitest";
import { fetchSnapshot } from "@/lib/github";
import { buildFacts } from "@/lib/analyze";
import { explainSection, chat } from "@/lib/llm/run";
import type { SectionId } from "@/lib/llm/sections";

const repo = process.env.REPO ?? "Jennah198/capstone-backend";
const sections = (process.env.SECTIONS ?? "overview").split(",") as SectionId[];
test(`AI on ${repo}`, async () => {
  const [o, n] = repo.split("/");
  const s = await fetchSnapshot(o, n);
  const f = buildFacts(s);
  const p = { id: "free" as const, key: process.env.GROQ_API_KEY!, model: "openai/gpt-oss-120b" };
  for (const sec of sections) {
    const t = Date.now();
    const out = await explainSection(sec, f, s.files, p);
    console.log(`\n##### ${sec} (${Date.now() - t} ms)\n` + JSON.stringify(out, null, 1).slice(0, 3500));
  }
  if (process.env.ASK) {
    const a = await chat("ask", [{ role: "user", content: process.env.ASK }], f, s.files, p);
    console.log("\n##### ask\n" + JSON.stringify(a, null, 1).slice(0, 2500));
  }
});
