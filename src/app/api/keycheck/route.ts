import { listModels } from "@/lib/llm/models";
import { checkOrigin, clientIp, errorResponse, HttpError, providerFrom } from "@/lib/server/guard";
import { incr } from "@/lib/server/store";

/**
 * POST (key in the same headers as AI requests) -> whether the key works and which models it can use.
 * The key is passed to its own service once and then dropped. Checks are capped per network, so this
 * can't be used to test long lists of stolen keys.
 */
export async function POST(req: Request) {
  try {
    checkOrigin(req);
    const n = await incr(`rl:keycheck:${clientIp(req)}:${new Date().toISOString().slice(0, 13)}`, 3600);
    if (n > 30) throw new HttpError("Too many key checks this hour. Please wait a bit.", 429);
    const p = providerFrom(req, { requireModel: false });
    if (p.id === "free") throw new HttpError("The free allowance needs no key.", 400);
    const list = await listModels(p);
    return Response.json(list, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e, "keycheck");
  }
}
