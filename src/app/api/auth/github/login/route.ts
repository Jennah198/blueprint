import { NextResponse } from "next/server";
import { authConfigured, callbackUrl, cookieOptions, OAUTH_COOKIE, pkceChallenge, randomToken, safeNext, seal } from "@/lib/server/session";

/** GET /api/auth/github/login?next=/r/owner/repo → GitHub's sign-in page, protected by state + PKCE. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  if (!authConfigured()) return NextResponse.redirect(new URL("/?auth=unavailable", url));
  const state = randomToken(), verifier = randomToken(48);
  const next = safeNext(url.searchParams.get("next"));
  const gh = new URL("https://github.com/login/oauth/authorize");
  gh.searchParams.set("client_id", process.env.GITHUB_APP_CLIENT_ID!);
  gh.searchParams.set("redirect_uri", callbackUrl(req));
  gh.searchParams.set("state", state);
  gh.searchParams.set("code_challenge", pkceChallenge(verifier));
  gh.searchParams.set("code_challenge_method", "S256");
  gh.searchParams.set("allow_signup", "false");
  // GitHub would otherwise sign the same account straight back in, which makes signing out look like it did nothing
  gh.searchParams.set("prompt", "select_account");
  const res = NextResponse.redirect(gh);
  res.cookies.set(OAUTH_COOKIE, seal({ state, verifier, next, exp: Date.now() + 10 * 60_000 }, "oauth"), cookieOptions(600));
  res.headers.set("Cache-Control", "no-store");
  return res;
}
