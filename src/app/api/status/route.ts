import { freeBackIn, freeModelsLeft } from "@/lib/llm/providers";
import { clientIp, freeRoom } from "@/lib/server/guard";

/** GET -> how much of today's free AI allowance is left for this visitor (for the settings panel). */
export async function GET(req: Request) {
  const [room, models] = await Promise.all([freeRoom(clientIp(req)), freeModelsLeft()]);
  const out = models.length === 0; // the provider itself has run out for today, whatever our counters say
  return Response.json({
    freeConfigured: Boolean(process.env.GROQ_API_KEY),
    left: out ? 0 : Math.max(0, Math.min(room.minePerDay - room.mine, room.sitePerDay - room.site)),
    perDay: room.minePerDay,
    backIn: out ? await freeBackIn() : "",
  }, { headers: { "Cache-Control": "no-store" } });
}
