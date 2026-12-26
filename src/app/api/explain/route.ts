import { validName } from "@/lib/github";
import { explainSection } from "@/lib/llm/run";
import { SECTION_IDS, type SectionId } from "@/lib/llm/sections";
import { recordAi } from "@/lib/server/stats";
import { checkOrigin, clientIp, errorResponse, HttpError, limitAnalyze, providerFrom, readJson, spendAi } from "@/lib/server/guard";
import { loadRepo } from "@/lib/server/repo";
import { getSession } from "@/lib/server/session";
import { getJson, setJson } from "@/lib/server/store";

export const maxDuration = 120;

/** POST { owner, repo, section, fresh? } -> the AI explanation for one part of the breakdown. */
export async function POST(req: Request) {
  try {
    checkOrigin(req);
    const body = await readJson<{ owner?: unknown; repo?: unknown; section?: unknown; fresh?: unknown; allowPrivateAi?: unknown }>(req, 2000);
    const owner = String(body.owner ?? ""), repo = String(body.repo ?? "");
    const section = String(body.section ?? "") as SectionId;
    if (!validName(owner, repo)) throw new HttpError("Invalid repository name.", 400);
    if (!SECTION_IDS.includes(section)) throw new HttpError("Unknown section.", 400);
    const provider = providerFrom(req);
    const ip = clientIp(req);
    const { facts, files } = await loadRepo(owner, repo, { onFetch: () => limitAnalyze(ip), session: getSession(req) });
    if (facts.repo.private) {
      // Private code goes to the AI provider only when the visitor has said yes, and the answer is
      // never cached: it's returned to this visitor and forgotten.
      if (body.allowPrivateAi !== true) throw new HttpError("AI is off for this private repository until you turn it on.", 400, "consent");
      await spendAi(provider, ip);
      await recordAi("explain");
      const data = await explainSection(section, facts, files, provider);
      const by = provider.id === "anthropic" ? provider.model : `groq:${provider.model}`;
      return Response.json({ data, by, at: new Date().toISOString(), cached: false }, { headers: { "Cache-Control": "no-store" } });
    }
    const key = `ai:v1:${owner}/${repo}@${facts.repo.sha}:${section}`.toLowerCase();
    // Explanations are about public code, so one visitor's result can be reused by the next.
    // A visitor using their own key may ask for a fresh one.
    if (!(body.fresh === true && provider.id !== "free")) {
      const hit = await getJson<{ data: unknown; by: string; at: string }>(key);
      if (hit) return Response.json({ ...hit, cached: true }, { headers: { "Cache-Control": "no-store" } });
    }
    await spendAi(provider, ip);
    await recordAi("explain");
    const data = await explainSection(section, facts, files, provider);
    const entry = { data, by: provider.id === "anthropic" ? provider.model : `groq:${provider.model}`, at: new Date().toISOString() };
    await setJson(key, entry, 14 * 86400);
    return Response.json({ ...entry, cached: false }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
