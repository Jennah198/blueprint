import { validName } from "@/lib/github";
import { chat, CHAT_MODES, cleanHistory, type ChatMode } from "@/lib/llm/run";
import { recordAi } from "@/lib/server/stats";
import { checkOrigin, errorResponse, HttpError, limitAnalyze, providerFrom, readJson, spendAi, visitor } from "@/lib/server/guard";
import { loadRepo } from "@/lib/server/repo";
import { refuseIfOptedOut } from "@/lib/server/optout";
import { progressResponse, wantsProgress, type OnStage } from "@/lib/server/progress";
import { getSession } from "@/lib/server/session";

export const maxDuration = 300; // AI calls give up before this (AI_DEADLINE_MS), so refunds still run

/** POST { owner, repo, mode: ask|rederive|interview, messages: [{role, content}] } -> { reply, sources (cited, checked to exist), read (files shown to the AI), confidence } */
export async function POST(req: Request) {
  if (wantsProgress(req)) {
    // cheap checks first, so a refused request gets a real status code instead of a 200 stream
    try { checkOrigin(req); } catch (e) { return errorResponse(e, "chat"); }
    return progressResponse(() => "chat", (send) => answer(req, send));
  }
  try {
    return Response.json(await answer(req, () => {}), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e, "chat");
  }
}

async function answer(req: Request, send: OnStage) {
  checkOrigin(req);
  const body = await readJson<{ owner?: unknown; repo?: unknown; mode?: unknown; messages?: unknown; allowPrivateAi?: unknown }>(req, 60_000);
  const owner = String(body.owner ?? ""), repo = String(body.repo ?? "");
  const mode = String(body.mode ?? "ask") as ChatMode;
  if (!validName(owner, repo)) throw new HttpError("Invalid repository name.", 400);
  refuseIfOptedOut(owner, repo);
  if (!CHAT_MODES.includes(mode)) throw new HttpError("Unknown mode.", 400);
  const history = cleanHistory(body.messages);
  if (mode === "ask" && (!history.length || history[history.length - 1].role !== "user" || !history[history.length - 1].content.trim())) {
    throw new HttpError("Ask a question first.", 400);
  }
  const provider = providerFrom(req);
  const who = visitor(req);
  const { facts, files } = await loadRepo(owner, repo, { onFetch: () => limitAnalyze(who), session: getSession(req) });
  if (facts.repo.private && body.allowPrivateAi !== true) throw new HttpError("AI is off for this private repository until you turn it on.", 400, "consent");
  const refund = await spendAi(provider, who);
  try {
    const out = await chat(mode, history, facts, files, provider, send);
    await recordAi("chat");
    return out;
  } catch (e) {
    await refund(); // the provider failed: don't charge the visitor for it
    throw e;
  }
}
