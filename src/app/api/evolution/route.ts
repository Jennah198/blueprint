import type { Evolution } from "@/lib/analyze/evolution";
import { parseRepoInput } from "@/lib/github";
import { checkOrigin, errorResponse, limitAnalyze, readJson, visitor } from "@/lib/server/guard";
import { loadEvolution } from "@/lib/server/history";
import { refuseIfOptedOut } from "@/lib/server/optout";
import { progressResponse, wantsProgress } from "@/lib/server/progress";
import { getSession } from "@/lib/server/session";

export const maxDuration = 120;

/**
 * POST { repo: "owner/name" } -> how the project was built up, stage by stage (no AI involved).
 * Asked for as ndjson, it sends {"stage":"draft","evolution":...} as soon as the stages are known, then the
 * full {"result":...} once the commits behind them are found.
 */
export async function POST(req: Request) {
  try {
    checkOrigin(req);
    const body = await readJson<{ repo?: unknown }>(req, 2000);
    const { owner, repo } = parseRepoInput(typeof body.repo === "string" ? body.repo : "");
    refuseIfOptedOut(owner, repo);
    const who = visitor(req);
    const load = (onDraft?: (e: Evolution) => void) => loadEvolution(owner, repo, () => limitAnalyze(who), getSession(req), onDraft);
    if (wantsProgress(req)) return progressResponse(() => "evolution", async (send) => ({ evolution: await load((e) => send({ stage: "draft", evolution: e })) }));
    const evolution = await load();
    return Response.json({ evolution }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e, "evolution");
  }
}
