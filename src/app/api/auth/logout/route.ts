import { NextResponse } from "next/server";
import { checkOrigin, errorResponse } from "@/lib/server/guard";
import { dropCookie, getSession, revokeToken, SESSION_COOKIE } from "@/lib/server/session";
import { localDrop } from "@/lib/server/store";

/** POST /api/auth/logout → revokes the GitHub token (not just forgets it) and clears the cookie. */
export async function POST(req: Request) {
  try {
    checkOrigin(req);
    const s = getSession(req);
    if (s) {
      localDrop(`psnap:${s.uid}:`);
      await revokeToken(s.token);
    }
    const res = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
    dropCookie(res, SESSION_COOKIE);
    return res;
  } catch (e) {
    return errorResponse(e, "logout");
  }
}
