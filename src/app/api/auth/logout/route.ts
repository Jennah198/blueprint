import { NextResponse } from "next/server";
import { checkOrigin, errorResponse } from "@/lib/server/guard";
import { getSession, SESSION_COOKIE } from "@/lib/server/session";

/** POST /api/auth/logout → revokes the GitHub token (not just forgets it) and clears the cookie. */
export async function POST(req: Request) {
  try {
    checkOrigin(req);
    const s = getSession(req);
    if (s) {
      const basic = Buffer.from(`${process.env.GITHUB_APP_CLIENT_ID}:${process.env.GITHUB_APP_CLIENT_SECRET}`).toString("base64");
      await fetch(`https://api.github.com/applications/${encodeURIComponent(process.env.GITHUB_APP_CLIENT_ID!)}/token`, {
        method: "DELETE",
        headers: { Authorization: `Basic ${basic}`, Accept: "application/vnd.github+json", "Content-Type": "application/json", "User-Agent": "blueprint-repo-explainer" },
        body: JSON.stringify({ access_token: s.token }), signal: AbortSignal.timeout(10000),
      }).catch(() => {}); // signing out locally still works if GitHub is unreachable
    }
    const res = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
    res.cookies.delete(SESSION_COOKIE);
    return res;
  } catch (e) {
    return errorResponse(e, "logout");
  }
}
