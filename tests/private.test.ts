import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { createHash } from "node:crypto";

beforeAll(() => {
  process.env.SESSION_SECRET = "test-secret-test-secret-test-secret-1234";
  process.env.GITHUB_APP_CLIENT_ID = "Iv23test";
  process.env.GITHUB_APP_CLIENT_SECRET = "shh";
  process.env.GITHUB_APP_SLUG = "blueprint-code-explainer";
  delete process.env.GITHUB_TOKEN;
});
afterEach(() => vi.unstubAllGlobals());

const session = async () => import("@/lib/server/session");

describe("session cookies", () => {
  test("seal/unseal round-trips and hides the token", async () => {
    const { seal, unseal } = await session();
    const sealed = seal({ uid: 1, login: "a", token: "ghu_SECRETTOKEN", exp: Date.now() + 1000 }, "session");
    expect(sealed).not.toContain("ghu_");
    expect(Buffer.from(sealed, "base64url").toString()).not.toContain("SECRETTOKEN");
    expect(unseal<{ login: string }>(sealed, "session")?.login).toBe("a");
  });
  test("any tampering, a different purpose or a different secret is rejected", async () => {
    const { seal, unseal } = await session();
    const sealed = seal({ uid: 1 }, "session");
    const raw = Buffer.from(sealed, "base64url");
    raw[raw.length - 1] ^= 1;
    expect(unseal(raw.toString("base64url"), "session")).toBeNull();
    expect(unseal(sealed, "oauth")).toBeNull();
    expect(unseal("garbage", "session")).toBeNull();
    expect(unseal(undefined, "session")).toBeNull();
    const old = process.env.SESSION_SECRET;
    process.env.SESSION_SECRET = "another-secret-another-secret-another-12";
    expect(unseal(sealed, "session")).toBeNull();
    process.env.SESSION_SECRET = old;
  });
  test("getSession reads the cookie and ignores expired sessions", async () => {
    const { seal, getSession, SESSION_COOKIE } = await session();
    const req = (v: string) => new Request("https://x.test/", { headers: { cookie: `other=1; ${SESSION_COOKIE}=${v}` } });
    expect(getSession(req(seal({ uid: 7, login: "nez", token: "t", exp: Date.now() + 60_000 }, "session")))?.uid).toBe(7);
    expect(getSession(req(seal({ uid: 7, login: "nez", token: "t", exp: Date.now() - 1 }, "session")))).toBeNull();
    expect(getSession(req(seal({ uid: 7, login: "nez", token: "t", exp: Date.now() + 60_000 }, "oauth")))).toBeNull();
  });
  test("redirects only go to paths on this site", async () => {
    const { safeNext } = await session();
    expect(safeNext("/r/a/b#data")).toBe("/r/a/b#data");
    for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "javascript:alert(1)", "", null, "/x\n", "/" + "a".repeat(400)]) expect(safeNext(bad)).toBe("/");
  });
  test("the app slug can be given as a name or as the full public link", async () => {
    const { installUrl } = await session();
    for (const v of ["blueprint-code-explainer", "https://github.com/apps/blueprint-code-explainer", " https://github.com/apps/blueprint-code-explainer/ "]) {
      process.env.GITHUB_APP_SLUG = v;
      expect(installUrl()).toBe("https://github.com/apps/blueprint-code-explainer/installations/new");
    }
    process.env.GITHUB_APP_SLUG = "../../evil?x=";
    expect(installUrl()).toBe("https://github.com/apps//installations/new");
    process.env.GITHUB_APP_SLUG = "blueprint-code-explainer";
  });
  test("PKCE challenge is the S256 hash of the verifier", async () => {
    const { pkceChallenge } = await session();
    expect(pkceChallenge("abc")).toBe(createHash("sha256").update("abc").digest("base64url"));
  });
});

/** A fake GitHub: one private repo that only the token "ghu_member" can see. */
function fakeGitHub(calls: string[]) {
  return vi.fn(async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    calls.push(u);
    const auth = new Headers(init?.headers).get("authorization");
    const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json" } });
    if (!u.startsWith("https://api.github.com/repos/acme/secret")) return json({}, 404);
    if (auth !== "Bearer ghu_member") return json({ message: "Not Found" }, 404);
    const rest = u.slice("https://api.github.com/repos/acme/secret".length);
    if (rest === "") return json({ private: true, full_name: "acme/secret", name: "secret", owner: { login: "acme" }, description: null, homepage: null, stargazers_count: 0, forks_count: 0, license: null, default_branch: "main", size: 1, pushed_at: null, html_url: "https://github.com/acme/secret" });
    if (rest.startsWith("/branches/")) return json({ commit: { sha: "abc123" } });
    if (rest === "/languages") return json({ TypeScript: 100 });
    if (rest.startsWith("/git/trees/")) return json({ truncated: false, tree: [{ path: "package.json", type: "blob", size: 40 }, { path: "src/server.ts", type: "blob", size: 30 }] });
    if (rest.startsWith("/commits")) return json([]);
    if (rest.startsWith("/contents/package.json")) return new Response('{"dependencies":{"express":"4"}}');
    if (rest.startsWith("/contents/src/server.ts")) return new Response("app.get('/health', h)");
    return json({}, 404);
  });
}

describe("private repositories", () => {
  test("without a sign-in they are not found; with one they load and never reach the shared cache", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", fakeGitHub(calls));
    const { loadRepo, loadFacts } = await import("@/lib/server/repo");
    const { getJson } = await import("@/lib/server/store");
    await expect(loadFacts("acme", "secret", async () => {})).rejects.toMatchObject({ status: 404 });

    const s = { uid: 42, login: "member", token: "ghu_member", exp: Date.now() + 60_000 };
    const out = await loadRepo("acme", "secret", { session: s });
    expect(out.facts.repo.private).toBe(true);
    expect(out.facts.stack.map((x) => x.name)).toContain("Express");
    expect(out.facts.routes.map((r) => r.path)).toContain("/health");
    expect(calls.some((c) => c.startsWith("https://raw.githubusercontent.com"))).toBe(false); // files came through the API with the token
    expect(await getJson("latest:f5:acme/secret")).toBeNull();

    // someone else, signed in but without access, is refused even right after the owner's visit
    const stranger = { uid: 99, login: "stranger", token: "ghu_stranger", exp: Date.now() + 60_000 };
    await expect(loadRepo("acme", "secret", { session: stranger })).rejects.toMatchObject({ status: 404, code: "no_access" });
    // and an anonymous visitor still can't get it from any cache
    await expect(loadFacts("acme", "secret", async () => {})).rejects.toMatchObject({ status: 404 });
  });
});
