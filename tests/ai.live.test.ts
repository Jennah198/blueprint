import { test } from "vitest";
import { testProvider } from "./test-provider";
import { fetchSnapshot } from "@/lib/github";
import { buildFacts } from "@/lib/analyze";
import { buildEvolution } from "@/lib/analyze/evolution";
import { fetchHistory } from "@/lib/history";
import { explainSection, chat } from "@/lib/llm/run";
import type { SectionId } from "@/lib/llm/sections";

const repo = process.env.REPO ?? "Jennah198/capstone-backend";
const sections = (process.env.SECTIONS ?? "overview").split(",") as SectionId[];
test(`AI on ${repo}`, async () => {
  const [o, n] = repo.split("/");
  const s = await fetchSnapshot(o, n);
  const f = buildFacts(s);
  const p = await testProvider();
  for (const sec of sections) {
    const t = Date.now();
    const out = await explainSection(sec, f, s.files, p, undefined, sec === "evolution" ? buildEvolution(await fetchHistory(s.meta)) : undefined);
    console.log(`\n##### ${sec} (${Date.now() - t} ms)\n` + JSON.stringify(out, null, 1).slice(0, 3500));
  }
  if (process.env.ASK) {
    const a = await chat("ask", [{ role: "user", content: process.env.ASK }], f, s.files, p);
    console.log("\n##### ask\n" + JSON.stringify(a, null, 1).slice(0, 2500));
  }
});
