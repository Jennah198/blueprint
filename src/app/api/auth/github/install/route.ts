import { NextResponse } from "next/server";
import { authConfigured, cookieOptions, installUrl, NEXT_COOKIE, safeNext, seal } from "@/lib/server/session";

/** GET /api/auth/github/install?next=… → GitHub's page where owners choose which repos Blueprint may read. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  if (!authConfigured()) return NextResponse.redirect(new URL("/?auth=unavailable", url));
  const res = NextResponse.redirect(installUrl());
  // remember where to come back to; GitHub returns to our callback after the owner installs
  res.cookies.set(NEXT_COOKIE, seal({ next: safeNext(url.searchParams.get("next")), exp: Date.now() + 30 * 60_000 }, "next"), cookieOptions(1800));
  res.headers.set("Cache-Control", "no-store");
  return res;
}
