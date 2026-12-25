import { clientIp, freeRoom } from "@/lib/server/guard";

/** GET -> how much of today's free AI allowance is left for this visitor (for the settings panel). */
export async function GET(req: Request) {
  const room = await freeRoom(clientIp(req));
  return Response.json({
    freeConfigured: Boolean(process.env.GROQ_API_KEY),
    left: Math.max(0, Math.min(room.minePerDay - room.mine, room.sitePerDay - room.site)),
    perDay: room.minePerDay,
  }, { headers: { "Cache-Control": "no-store" } });
}
