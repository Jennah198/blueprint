import { validName } from "@/lib/github";
import { explainSection, PROMPT_VERSION } from "@/lib/llm/run";
import { SECTION_IDS, type SectionId } from "@/lib/llm/sections";
import type { Checks } from "@/lib/llm/verify";
import { checkOrigin, errorResponse, HttpError, limitAnalyze, providerFrom, readJson, spendAi, visitor } from "@/lib/server/guard";
import { loadRepo } from "@/lib/server/repo";
import { getSession } from "@/lib/server/session";
import { recordAi } from "@/lib/server/stats";
import { progressResponse, wantsProgress, type OnStage } from "@/lib/server/progress";
import { claim, getJson, release, setJson } from "@/lib/server/store";

export const maxDuration = 120;

type Entry = { data: unknown; checks: Checks; by: string; at: string };
const NO_STORE = { headers: { "Cache-Control": "no-store" } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * POST { owner, repo, section, fresh?, allowPrivateAi? } -> one verified AI explanation.
 *
 * Public explanations are shared per commit, prompt version and model tier: a Claude answer is never
 * replaced by a smaller model's, and anyone can read the best one that exists. If two people ask for
 * the same uncached explanation at once, one writes it and the other waits for it, so it's paid for once.
 */
export async function POST(req: Request) {
  const at = { where: "explain" };
  if (wantsProgress(req)) {
    // cheap checks first, so a refused request gets a real status code instead of a 200 stream
    try { checkOrigin(req); } catch (e) { return errorResponse(e, at.where); }
    return progressResponse(() => at.where, (send) => explain(req, at, send));
  }
  try {
    return Response.json(await explain(req, at, () => {}), NO_STORE);
  } catch (e) {
    return errorResponse(e, at.where);
  }
}

async function explain(req: Request, at: { where: string }, send: OnStage) {
  {
    checkOrigin(req);
    const body = await readJson<{ owner?: unknown; repo?: unknown; section?: unknown; fresh?: unknown; allowPrivateAi?: unknown; cachedOnly?: unknown }>(req, 2000);
    const owner = String(body.owner ?? ""), repo = String(body.repo ?? "");
    const section = String(body.section ?? "") as SectionId;
    if (!validName(owner, repo)) throw new HttpError("Invalid repository name.", 400);
    if (!SECTION_IDS.includes(section)) throw new HttpError("Unknown section.", 400);
    at.where = `explain:${section}`;
    const provider = providerFrom(req);
    const who = visitor(req);
    const { facts, files } = await loadRepo(owner, repo, { onFetch: () => limitAnalyze(who), session: getSession(req) });
    const by = provider.id === "anthropic" ? provider.model : `groq:${provider.model}`;

    const write = async (): Promise<Entry> => {
      const refund = await spendAi(provider, who);
      try {
        const { data, checks } = await explainSection(section, facts, files, provider, send);
        await recordAi("explain");
        return { data, checks, by, at: new Date().toISOString() };
      } catch (e) {
        await refund(); // the provider failed: don't charge the visitor for it
        throw e;
      }
    };

    if (facts.repo.private) {
      // Private code goes to the AI provider only when the visitor has said yes, and the answer is
      // never cached: it's returned to this visitor and forgotten.
      if (body.allowPrivateAi !== true) throw new HttpError("AI is off for this private repository until you turn it on.", 400, "consent");
      return { ...(await write()), cached: false };
    }

    const base = `ai:${PROMPT_VERSION}:${owner}/${repo}@${facts.repo.sha}:${section}`.toLowerCase();
    const tier = provider.id === "anthropic" ? "claude" : "groq";
    const readTiers = tier === "claude" ? ["claude"] : ["claude", "groq"];
    const cached = async () => {
      for (const t of readTiers) { const hit = await getJson<Entry>(`${base}:${t}`); if (hit) return hit; }
      return null;
    };
    // Only a visitor using their own key may ask for a fresh one (the free allowance shouldn't pay twice).
    const fresh = body.fresh === true && provider.id !== "free";
    if (!fresh) { const hit = await cached(); if (hit) return { ...hit, cached: true }; }
    // Opening a page only shows an explanation someone already paid for; writing one waits for a click.
    if (body.cachedOnly === true) return { data: null, cached: false, none: true };

    const lock = `${base}:${tier}:lock`;
    if (!(await claim(lock, 100))) {
      // someone else is writing this explanation right now: wait for theirs instead of paying again
      send({ stage: "waiting" });
      for (let i = 0; i < 45; i++) {
        await sleep(2000);
        const hit = await cached();
        if (hit) return { ...hit, cached: true };
      }
      throw new HttpError("This explanation is taking a while to write. Please try again in a minute.", 503, "busy");
    }
    try {
      const entry = await write();
      await setJson(`${base}:${tier}`, entry, 14 * 86400);
      return { ...entry, cached: false };
    } finally {
      await release(lock);
    }
  }
}
