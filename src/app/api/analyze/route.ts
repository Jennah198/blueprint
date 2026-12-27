import { rememberCard } from "@/lib/server/card";
import { parseRepoInput } from "@/lib/github";
import { checkOrigin, clientIp, errorResponse, limitAnalyze, readJson, visitor } from "@/lib/server/guard";
import { recordExplored } from "@/lib/server/explore";
import { recordAnalysis } from "@/lib/server/stats";
import { loadFacts } from "@/lib/server/repo";
import { getSession } from "@/lib/server/session";

export const maxDuration = 60;

/** POST { repo: "owner/name" or a GitHub URL } -> the automatic analysis (no AI involved).
 *  Private repos work only for a signed-in visitor who can access them on GitHub. */
export async function POST(req: Request) {
  try {
    checkOrigin(req);
    const body = await readJson<{ repo?: unknown }>(req, 2000);
    const { owner, repo } = parseRepoInput(typeof body.repo === "string" ? body.repo : "");
    const ip = clientIp(req);
    const facts = await loadFacts(owner, repo, () => limitAnalyze(visitor(req)), getSession(req));
    await Promise.all([recordExplored(facts), recordAnalysis(facts.repo, ip), rememberCard(facts)]); // never records who asked
    return Response.json({ facts }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e, "analyze");
  }
}
