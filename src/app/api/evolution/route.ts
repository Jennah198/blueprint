import { parseRepoInput } from "@/lib/github";
import { checkOrigin, errorResponse, limitAnalyze, readJson, visitor } from "@/lib/server/guard";
import { loadEvolution } from "@/lib/server/history";
import { refuseIfOptedOut } from "@/lib/server/optout";
import { getSession } from "@/lib/server/session";

export const maxDuration = 120;

/** POST { repo: "owner/name" } -> how the project was built up, stage by stage (no AI involved). */
export async function POST(req: Request) {
  try {
    checkOrigin(req);
    const body = await readJson<{ repo?: unknown }>(req, 2000);
    const { owner, repo } = parseRepoInput(typeof body.repo === "string" ? body.repo : "");
    refuseIfOptedOut(owner, repo);
    const who = visitor(req);
    const evolution = await loadEvolution(owner, repo, () => limitAnalyze(who), getSession(req));
    return Response.json({ evolution }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e, "evolution");
  }
}
