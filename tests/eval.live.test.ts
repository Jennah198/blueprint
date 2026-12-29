/**
 * The Blueprint test set: known answers for real repositories (evals/cases.json).
 *
 *   LIVE=1 GITHUB_TOKEN=... npx vitest run tests/eval.live.test.ts            facts only (free)
 *   LIVE=1 EVAL_AI=1 GROQ_API_KEY=... GITHUB_TOKEN=... npx vitest run ...     facts + AI (spends Groq requests)
 *   EVAL_PROVIDER=gemini EVAL_KEY=... (or openai / anthropic)                  AI on another service instead
 *
 * Results are written to evals/results/ so changes can be compared over time.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "vitest";
import { testProvider } from "./test-provider";
import { buildFacts, type Facts } from "@/lib/analyze";
import { fetchSnapshot, type Snapshot } from "@/lib/github";
import { chat, explainSection } from "@/lib/llm/run";
import type { SectionId } from "@/lib/llm/sections";

type Case = { repo: string; kind: string; stack: string[]; routes: string[]; entities: string[]; ai: { mustNotSay: string[]; ask: string; askSource: string } };
const { cases } = JSON.parse(readFileSync("evals/cases.json", "utf8")) as { cases: Case[] };
const only = process.env.EVAL_REPOS?.split(",");
const AI_SECTIONS = (process.env.EVAL_SECTIONS ?? "backend,data,security,decisions").split(",") as SectionId[];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PAUSE = Number(process.env.EVAL_PAUSE_MS ?? 25_000); // the free Groq tier counts tokens per minute
/** One retry after a minute when the provider is rate-limiting. */
async function patient<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e) {
    if (!/busy|rate|429|reach/i.test(String((e as Error).message))) throw e;
    await sleep(65_000);
    return fn();
  }
}

function factChecks(c: Case, f: Facts) {
  const stack = new Set(f.stack.map((s) => s.name.toLowerCase()));
  const routes = new Set(f.routes.map((r) => `${r.method} ${r.path}`));
  const entities = new Set(f.dataModel.entities.map((e) => e.name));
  const missing = [
    ...c.stack.filter((s) => ![...stack].some((x) => x === s.toLowerCase() || x.startsWith(s.toLowerCase() + " "))).map((s) => `stack: ${s}`),
    ...c.routes.filter((r) => !routes.has(r)).map((r) => `route: ${r}`),
    ...c.entities.filter((e) => !entities.has(e)).map((e) => `entity: ${e}`),
  ];
  const extraEntities = [...entities].filter((e) => !c.entities.includes(e));
  return { total: c.stack.length + c.routes.length + c.entities.length, missing, extraEntities };
}

test("test set", async () => {
  const p = await testProvider();
  const withAi = process.env.EVAL_AI === "1" && !!p.key;
  const rows: Record<string, unknown>[] = [];
  const chosen = cases.filter((x) => !only || only.includes(x.repo));
  // the repos are fetched four at a time; everything after that is quick, or (AI) has to go one by one
  const snaps = new Map<string, Snapshot>();
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < chosen.length) {
      const { repo } = chosen[next++];
      const [o, n] = repo.split("/");
      snaps.set(repo, await fetchSnapshot(o, n));
    }
  }));
  for (const c of chosen) {
    const snap = snaps.get(c.repo)!;
    const f = buildFacts(snap);
    const facts = factChecks(c, f);
    const row: Record<string, unknown> = { repo: c.repo, sha: f.repo.sha.slice(0, 7), facts: `${facts.total - facts.missing.length}/${facts.total}`, missing: facts.missing, extraEntities: facts.extraEntities };
    if (withAi) try {
      let checked = 0, removed = 0, adjusted = 0;
      const said: string[] = [];
      const notes: string[] = [];
      for (const s of AI_SECTIONS) {
        const out = await patient(() => explainSection(s, f, snap.files, p));
        checked += out.checks.checked; removed += out.checks.removed; adjusted += out.checks.adjusted;
        notes.push(...out.checks.notes.map((x) => `${s}: ${x}`));
        // decisions name alternatives on purpose ("instead of Django"), so they aren't checked for wrong technologies
        if (s !== "decisions") said.push(JSON.stringify(out.data));
        await sleep(PAUSE);
      }
      const text = said.join(" ");
      const wrongTech = c.ai.mustNotSay.filter((w) => new RegExp(`\\b${w}\\b`).test(text));
      const answer = await patient(() => chat("ask", [{ role: "user", content: c.ai.ask }], f, snap.files, p));
      Object.assign(row, {
        claims: checked, removed, adjusted, removedPct: checked ? Math.round((100 * removed) / checked) : 0, wrongTech, notes,
        ask: { confidence: answer.confidence, citedExpected: answer.sources.includes(c.ai.askSource), readExpected: answer.read.includes(c.ai.askSource), unverifiedCode: answer.unverifiedCode },
      });
      await sleep(PAUSE);
    } catch (e) {
      // a rate limit on one repo shouldn't throw away the others' results
      Object.assign(row, { aiError: (e as Error).message });
    }
    rows.push(row);
    console.log(JSON.stringify(row));
  }
  mkdirSync("evals/results", { recursive: true });
  const summary = {
    at: new Date().toISOString(), withAi, ...(withAi ? { service: `${p.id === "free" ? "groq" : p.id}:${p.model}` } : {}), cases: rows.length,
    facts: rows.reduce((a, r) => { const [x, y] = String(r.facts).split("/").map(Number); return [a[0] + x, a[1] + y]; }, [0, 0]).join("/"),
    ...(withAi ? {
      aiRuns: rows.filter((r) => !r.aiError).length,
      claims: rows.reduce((a, r) => a + Number(r.claims ?? 0), 0), removed: rows.reduce((a, r) => a + Number(r.removed ?? 0), 0),
      wrongTechMentions: rows.reduce((a, r) => a + ((r.wrongTech as string[] | undefined)?.length ?? 0), 0),
      askFoundExpectedFile: rows.filter((r) => (r.ask as { readExpected?: boolean } | undefined)?.readExpected).length,
    } : {}),
  };
  writeFileSync(`evals/results/${withAi ? "ai" : "facts"}-latest.json`, JSON.stringify({ summary, rows }, null, 2) + "\n");
  console.log("SUMMARY " + JSON.stringify(summary));
  for (const r of rows) {
    expect(r.missing, `${r.repo} is missing known facts`).toEqual([]);
    expect(r.extraEntities, `${r.repo} has tables that aren't the app's`).toEqual([]);
  }
}, 1_800_000);
