import "server-only";
import type { NextResponse } from "next/server";
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Sign-in with the Blueprint GitHub App.
 *
 * There is no database: the session lives in a cookie, encrypted and authenticated with AES-256-GCM
 * under a key derived from SESSION_SECRET. The browser can't read it (HttpOnly) or change it (any
 * edit breaks the authentication tag). Inside is the visitor's GitHub user token, which GitHub limits
 * to repositories the visitor can access AND where the owner installed the app. Blueprint uses only
 * that token for private repos, so it can never see more than the signed-in person is allowed to.
 */

export type Session = { uid: number; login: string; token: string; exp: number };

const prod = process.env.NODE_ENV === "production";
export const SESSION_COOKIE = prod ? "__Host-bp_session" : "bp_session";
export const OAUTH_COOKIE = prod ? "__Host-bp_oauth" : "bp_oauth";
export const NEXT_COOKIE = prod ? "__Host-bp_next" : "bp_next";

export function authConfigured(): boolean {
  return Boolean(process.env.GITHUB_APP_CLIENT_ID && process.env.GITHUB_APP_CLIENT_SECRET && appSlug()
    && (process.env.SESSION_SECRET?.length ?? 0) >= 32);
}

function key(purpose: string): Buffer {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET is missing or too short");
  return Buffer.from(hkdfSync("sha256", secret, "blueprint", `blueprint-${purpose}-v1`, 32));
}

/** Encrypts a value for a cookie. `purpose` keeps session and sign-in cookies from being swapped. */
export function seal(value: unknown, purpose: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(purpose), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

export function unseal<T>(sealed: string | undefined, purpose: string): T | null {
  if (!sealed || sealed.length > 4000) return null;
  try {
    const raw = Buffer.from(sealed, "base64url");
    if (raw.length < 29) return null;
    const decipher = createDecipheriv("aes-256-gcm", key(purpose), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8")) as T;
  } catch {
    return null; // tampered, truncated, or sealed with another secret
  }
}

export function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}

export function getSession(req: Request): Session | null {
  if (!authConfigured()) return null;
  const s = unseal<Session>(readCookie(req, SESSION_COOKIE), "session");
  if (!s || typeof s.token !== "string" || typeof s.login !== "string" || !(s.exp > Date.now())) return null;
  return s;
}

/** The same check for server components, which get cookies instead of a Request. */
export function sessionFromCookie(value: string | undefined): Session | null {
  if (!authConfigured()) return null;
  const s = unseal<Session>(value, "session");
  if (!s || typeof s.token !== "string" || typeof s.login !== "string" || !(s.exp > Date.now())) return null;
  return s;
}

export const cookieOptions = (maxAgeSeconds: number) => ({
  httpOnly: true, secure: prod, sameSite: "lax" as const, path: "/", maxAge: maxAgeSeconds,
});

/**
 * Removes one of our cookies. Browsers ignore any change to a "__Host-" cookie that isn't marked Secure,
 * deleting it included, so Next's cookies.delete(name) would leave the visitor signed in.
 */
export function dropCookie(res: NextResponse, name: string) {
  res.cookies.set(name, "", cookieOptions(0));
}

/** Basic auth for GitHub's endpoints that manage the app's own tokens. */
function manageToken(what: "token" | "grant", token: string): Promise<Response> {
  const id = process.env.GITHUB_APP_CLIENT_ID!;
  return fetch(`https://api.github.com/applications/${encodeURIComponent(id)}/${what}`, {
    method: "DELETE",
    headers: {
      Authorization: `Basic ${Buffer.from(`${id}:${process.env.GITHUB_APP_CLIENT_SECRET}`).toString("base64")}`,
      Accept: "application/vnd.github+json", "Content-Type": "application/json", "User-Agent": "blueprint-repo-explainer",
    },
    body: JSON.stringify({ access_token: token }), cache: "no-store", signal: AbortSignal.timeout(8000),
  });
}

/** Ends this one sign-in at GitHub. Signing out here still works if GitHub is unreachable. */
export async function revokeToken(token: string): Promise<void> {
  await manageToken("token", token).catch(() => {});
}

/** Takes Blueprint off the visitor's list of authorized apps, ending its sign-ins on every device. True only when GitHub confirms. */
export async function revokeGrant(token: string): Promise<boolean> {
  return manageToken("grant", token).then((r) => r.status === 204).catch(() => false);
}

export type Installation = { account: string; url: string };

/** Where the app is installed, among the accounts this visitor can reach. Null when GitHub didn't say. */
export async function installations(token: string): Promise<Installation[] | null> {
  try {
    const res = await fetch("https://api.github.com/user/installations?per_page=100", {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "blueprint-repo-explainer" },
      cache: "no-store", signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { installations?: { html_url?: string; account?: { login?: string } | null }[] };
    return (body.installations ?? []).flatMap((i) => i.html_url?.startsWith("https://github.com/") ? [{ account: i.account?.login ?? "your account", url: i.html_url }] : []);
  } catch {
    return null;
  }
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** PKCE: the code can only be exchanged by whoever holds the verifier we kept in the sealed cookie. */
export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Only allow redirects back to a path on this site (never "//evil.com" or "https://…"). */
export function safeNext(next: string | null | undefined): string {
  if (!next || next.length > 300 || !/^\/(?![/\\])[\w\-./#?=&%~]*$/.test(next)) return "/";
  return next;
}

/** The callback address GitHub sends people back to. Must match one registered on the app. */
export function callbackUrl(req: Request): string {
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "localhost:3000";
  const proto = req.headers.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}/api/auth/github/callback`;
}

/** The app's short name. Accepts either "my-app" or the full "https://github.com/apps/my-app" link. */
export function appSlug(): string {
  const raw = (process.env.GITHUB_APP_SLUG ?? "").trim().replace(/\/+$/, "");
  const slug = raw.split("/").pop() ?? "";
  return /^[a-z0-9][a-z0-9-]{0,99}$/i.test(slug) ? slug : "";
}

export function installUrl(): string {
  return `https://github.com/apps/${appSlug()}/installations/new`;
}
