import { NextResponse } from "next/server";
import {
  authConfigured, callbackUrl, cookieOptions, dropCookie, NEXT_COOKIE, OAUTH_COOKIE, readCookie, safeNext, sameSecret, seal,
  SESSION_COOKIE, unseal, type Session,
} from "@/lib/server/session";
import { recordSignIn } from "@/lib/server/stats";

type Pending = { state: string; verifier: string; next: string; exp: number };

/**
 * GitHub sends people here after they sign in (or after an owner installs the app).
 * A session is created only when the `state` matches the sealed cookie we set when sign-in started,
 * so nobody can trick a visitor into being signed in to someone else's account (login CSRF).
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  if (!authConfigured()) return NextResponse.redirect(new URL("/?auth=unavailable", url));
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const pending = unseal<Pending>(readCookie(req, OAUTH_COOKIE), "oauth");

  const valid = code && state && pending && pending.exp > Date.now() && sameSecret(state, pending.state);
  if (!valid) {
    // Coming back from installing the app (or a stale link): start a proper sign-in instead of trusting this code.
    const saved = unseal<{ next: string; exp: number }>(readCookie(req, NEXT_COOKIE), "next");
    const next = saved && saved.exp > Date.now() ? saved.next : "/";
    if (url.searchParams.get("error")) return clear(NextResponse.redirect(new URL(`${safeNext(next)}`, url)));
    const res = NextResponse.redirect(new URL(`/api/auth/github/login?next=${encodeURIComponent(safeNext(next))}`, url));
    dropCookie(res, NEXT_COOKIE);
    return res;
  }

  try {
    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: process.env.GITHUB_APP_CLIENT_ID, client_secret: process.env.GITHUB_APP_CLIENT_SECRET,
        code, redirect_uri: callbackUrl(req), code_verifier: pending.verifier,
      }),
      cache: "no-store", signal: AbortSignal.timeout(15000),
    });
    const tok = (await tokenRes.json()) as { access_token?: string; expires_in?: number; error?: string };
    if (!tok.access_token) throw new Error(`token exchange failed: ${tok.error ?? tokenRes.status}`);
    const userRes = await fetch("https://api.github.com/user", {
      headers: { Authorization: `Bearer ${tok.access_token}`, Accept: "application/vnd.github+json", "User-Agent": "blueprint-repo-explainer" },
      cache: "no-store", signal: AbortSignal.timeout(15000),
    });
    if (!userRes.ok) throw new Error(`user lookup failed: ${userRes.status}`);
    const user = (await userRes.json()) as { id: number; login: string };
    await recordSignIn(user.id); // counted by a keyed hash of the ID, nothing readable
    const lifetime = Math.min(tok.expires_in ?? 8 * 3600, 8 * 3600);
    const session: Session = { uid: user.id, login: user.login, token: tok.access_token, exp: Date.now() + lifetime * 1000 };
    const res = clear(NextResponse.redirect(new URL(safeNext(pending.next), url)));
    res.cookies.set(SESSION_COOKIE, seal(session, "session"), cookieOptions(lifetime));
    return res;
  } catch (e) {
    console.error("sign-in failed:", e instanceof Error ? e.message : "unknown"); // never log codes or tokens
    return clear(NextResponse.redirect(new URL("/?auth=failed", url)));
  }
}

function clear(res: NextResponse) {
  dropCookie(res, OAUTH_COOKIE);
  dropCookie(res, NEXT_COOKIE);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
