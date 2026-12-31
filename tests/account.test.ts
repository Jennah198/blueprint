import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";

beforeAll(() => {
  process.env.SESSION_SECRET = "test-secret-test-secret-test-secret-1234";
  process.env.GITHUB_APP_CLIENT_ID = "Iv23test";
  process.env.GITHUB_APP_CLIENT_SECRET = "shh";
  process.env.GITHUB_APP_SLUG = "blueprint-code-explainer";
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); });

/** Loaded as in production, where cookies are "__Host-" and browsers only accept changes marked Secure. */
async function production() {
  vi.stubEnv("NODE_ENV", "production");
  vi.resetModules();
  const s = await import("@/lib/server/session");
  const cookie = `${s.SESSION_COOKIE}=${s.seal({ uid: 7, login: "nez", token: "ghu_x", exp: Date.now() + 60_000 }, "session")}`;
  const post = (path: string, headers: Record<string, string> = { cookie }) =>
    new Request(`https://x.test/api/auth/${path}`, { method: "POST", headers: { host: "x.test", origin: "https://x.test", ...headers } });
  return { s, post };
}

/** A browser drops a change to a __Host- cookie unless it has Secure, Path=/ and no Domain. */
function removes(res: Response, name: string) {
  const c = res.headers.getSetCookie().find((x) => x.startsWith(`${name}=;`)) ?? "";
  return /;\s*Secure/i.test(c) && /;\s*Path=\/(;|$)/i.test(c) && !/Domain=/i.test(c) && /Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(c);
}

const github = (calls: string[], answer: (url: string) => Response | Promise<Response>) =>
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => { calls.push(`${init?.method ?? "GET"} ${url}`); return answer(url); }));

describe("signing out", () => {
  test("really removes the session cookie in production, and revokes the token", async () => {
    const { s, post } = await production();
    expect(s.SESSION_COOKIE).toBe("__Host-bp_session");
    const calls: string[] = [];
    github(calls, () => new Response(null, { status: 204 }));
    const { POST } = await import("@/app/api/auth/logout/route");
    const res = await POST(post("logout"));
    expect(res.status).toBe(200);
    expect(removes(res, s.SESSION_COOKIE)).toBe(true);
    expect(calls).toEqual(["DELETE https://api.github.com/applications/Iv23test/token"]);
  });

  test("works when GitHub is down and when already signed out; other sites can't do it", async () => {
    const { s, post } = await production();
    github([], () => { throw new Error("down"); });
    const { POST } = await import("@/app/api/auth/logout/route");
    expect(removes(await POST(post("logout")), s.SESSION_COOKIE)).toBe(true);
    expect((await POST(post("logout", {}))).status).toBe(200);
    expect((await POST(post("logout", { origin: "https://evil.test" }))).status).toBe(403);
  });
});

describe("deleting an account", () => {
  test("revokes the grant, forgets the person and says where the app is still installed", async () => {
    const { s, post } = await production();
    const calls: string[] = [];
    github(calls, (u) => u.includes("/user/installations")
      ? Response.json({ installations: [{ html_url: "https://github.com/settings/installations/5", account: { login: "nez" } }, { html_url: "javascript:alert(1)", account: { login: "bad" } }] })
      : new Response(null, { status: 204 }));
    const stats = await import("@/lib/server/stats");
    const store = await import("@/lib/server/store");
    await stats.recordSignIn(7);
    await stats.recordSignIn(8);
    const before = (await stats.readStats(1)).users;
    store.localSet("psnap:7:a/b", 1, 60);
    store.localSet("psnap:77:a/b", 1, 60);
    const { POST } = await import("@/app/api/auth/delete/route");
    const res = await POST(post("delete"));
    expect(await res.json()).toEqual({ revoked: true, installed: [{ account: "nez", url: "https://github.com/settings/installations/5" }] });
    expect(removes(res, s.SESSION_COOKIE)).toBe(true);
    expect(calls).toEqual(["GET https://api.github.com/user/installations?per_page=100", "DELETE https://api.github.com/applications/Iv23test/grant"]);
    expect((await stats.readStats(1)).users).toBe(before - 1);
    expect(store.localGet("psnap:7:a/b")).toBeNull();
    expect(store.localGet("psnap:77:a/b")).toBe(1);
  });

  test("doesn't claim what GitHub didn't confirm, and needs a sign-in", async () => {
    const { post } = await production();
    github([], () => new Response("{}", { status: 404 }));
    const { POST } = await import("@/app/api/auth/delete/route");
    expect(await (await POST(post("delete"))).json()).toEqual({ revoked: false, installed: null });
    expect((await POST(post("delete", {}))).status).toBe(401);
  });
});
