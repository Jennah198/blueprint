import { NextResponse } from "next/server";
import { checkOrigin, errorResponse, HttpError } from "@/lib/server/guard";
import { dropCookie, getSession, installations, revokeGrant, SESSION_COOKIE } from "@/lib/server/session";
import { forgetUser } from "@/lib/server/stats";
import { localDrop } from "@/lib/server/store";

/**
 * POST /api/auth/delete → removes everything Blueprint holds about the signed-in person: the entry that
 * counts them, any private repo still in memory, their sign-ins on every device and this cookie.
 *
 * Uninstalling the app from their repositories is the one step only they can do (it's their GitHub setting,
 * and Blueprint doesn't use the app key that could), so the reply says where. `revoked` is false when GitHub
 * didn't confirm, and the page then shows how to do that by hand too.
 */
export async function POST(req: Request) {
  try {
    checkOrigin(req);
    const s = getSession(req);
    if (!s) throw new HttpError("You're not signed in any more. Sign in again to delete your account.", 401, "expired");
    const installed = await installations(s.token); // asked first: the token stops working below
    const [revoked] = await Promise.all([revokeGrant(s.token), forgetUser(s.uid)]);
    localDrop(`psnap:${s.uid}:`);
    const res = NextResponse.json({ revoked, installed }, { headers: { "Cache-Control": "no-store" } });
    dropCookie(res, SESSION_COOKIE);
    return res;
  } catch (e) {
    return errorResponse(e, "delete-account");
  }
}
