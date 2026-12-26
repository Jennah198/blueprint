import { validName } from "@/lib/github";
import { chat, CHAT_MODES, cleanHistory, type ChatMode } from "@/lib/llm/run";
import { recordAi } from "@/lib/server/stats";
import { checkOrigin, clientIp, errorResponse, HttpError, limitAnalyze, providerFrom, readJson, spendAi } from "@/lib/server/guard";
import { loadRepo } from "@/lib/server/repo";
import { getSession } from "@/lib/server/session";

export const maxDuration = 120;

/** POST { owner, repo, mode: ask|rederive|interview, messages: [{role, content}] } -> { reply, sources (cited, checked to exist), read (files shown to the AI), confidence } */
export async function POST(req: Request) {
  try {
    checkOrigin(req);
    const body = await readJson<{ owner?: unknown; repo?: unknown; mode?: unknown; messages?: unknown; allowPrivateAi?: unknown }>(req, 60_000);
    const owner = String(body.owner ?? ""), repo = String(body.repo ?? "");
    const mode = String(body.mode ?? "ask") as ChatMode;
    if (!validName(owner, repo)) throw new HttpError("Invalid repository name.", 400);
    if (!CHAT_MODES.includes(mode)) throw new HttpError("Unknown mode.", 400);
    const history = cleanHistory(body.messages);
    if (mode === "ask" && (!history.length || history[history.length - 1].role !== "user" || !history[history.length - 1].content.trim())) {
      throw new HttpError("Ask a question first.", 400);
    }
    const provider = providerFrom(req);
    const ip = clientIp(req);
    const { facts, files } = await loadRepo(owner, repo, { onFetch: () => limitAnalyze(ip), session: getSession(req) });
    if (facts.repo.private && body.allowPrivateAi !== true) throw new HttpError("AI is off for this private repository until you turn it on.", 400, "consent");
    const refund = await spendAi(provider, ip);
    try {
      const out = await chat(mode, history, facts, files, provider);
      await recordAi("chat");
      return Response.json(out, { headers: { "Cache-Control": "no-store" } });
    } catch (e) {
      await refund(); // the provider failed: don't charge the visitor for it
      throw e;
    }
  } catch (e) {
    return errorResponse(e, "chat");
  }
}
