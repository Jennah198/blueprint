import { afterEach, describe, expect, test, vi } from "vitest";
import { buildEvolution, choosePoints, commitTitle, evolutionDigest, partNamer, pointFiles, type History, type HistoryCommit, type HistoryPoint } from "@/lib/analyze/evolution";
import { fetchHistory, traceArrivals } from "@/lib/history";
import type { RepoMeta } from "@/lib/github";
import type { Facts } from "@/lib/analyze";
import { verifySection } from "@/lib/llm/verify";
import { SECTIONS } from "@/lib/llm/sections";

const at = (d: number) => new Date(Date.UTC(2026, 0, 1 + d)).toISOString();
const commit = (n: number, message: string, d = n): HistoryCommit => ({ sha: `sha${n}`, message, date: at(d), n });
const point = (c: HistoryCommit, files: Record<string, string>): HistoryPoint => ({ commit: c, truncated: false, files, tree: Object.entries(files).map(([path, t]) => ({ path, blob: t || path })) });
const pkg = (...deps: string[]) => JSON.stringify({ dependencies: Object.fromEntries(deps.map((d) => [d, "1"])) });
const PRISMA = "model User {\n  id Int @id\n}\n";

const commits = [commit(0, "Initial commit"), commit(1, "Merge pull request #3 from a/b\n\nAdd login page"), commit(2, "Store users in Postgres"), commit(3, "Bump left-pad", 60), commit(4, "Move server into api", 61)];
const history: History = {
  total: 5, commits, complete: true, points: [
    point(commits[0], { "package.json": pkg("express"), "README.md": "", "server/a.js": "A", "server/b.js": "B" }),
    point(commits[2], { "package.json": pkg("express", "react", "pg"), "README.md": "", "server/a.js": "A", "server/b.js": "B", "web/x.jsx": "X", "web/y.jsx": "Y", "prisma/schema.prisma": PRISMA, "tests/a.test.js": "T" }),
    point(commits[4], { "package.json": pkg("fastify", "react", "pg"), "README.md": "", "api/a.js": "A", "api/b.js": "B", "web/x.jsx": "X", "web/y.jsx": "Y", "prisma/schema.prisma": PRISMA, "tests/a.test.js": "T" }),
  ],
};

describe("evolution", () => {
  const e = buildEvolution(history);
  test("each stage says what the code gained", () => {
    expect(e.stages.map((s) => s.title)).toEqual(["Starts with Express", "Adds React and PostgreSQL", "Adds Fastify"]);
    expect(e.stages[1]).toMatchObject({ tech: ["React", "PostgreSQL"], tables: ["User"], firsts: ["Automated tests"], commits: 2, added: 4, removed: 0 });
  });
  test("a renamed folder is moved, not new code", () => {
    expect(e.stages[2]).toMatchObject({ added: 0, removed: 0, moved: 2, techGone: ["Express"], partsGone: ["server"] });
    expect(e.stages[2].parts).toEqual([{ path: "api", files: 2, movedFrom: "server" }]);
  });
  test("pull request titles, and bumps left out", () => {
    expect(e.stages[1].notable.map((c) => c.title)).toEqual(["Add login page", "Store users in Postgres"]);
    expect(e.stages[2].notable.map((c) => c.title)).toEqual(["Move server into api"]);
    expect(commitTitle("Merge pull request #1 from x/y")).toBe("Merge pull request #1 from x/y");
  });
  test("the longest pause", () => expect(e.quiet).toEqual({ days: 58, after: at(2) }));
  test("a cut-off file list never claims something was removed", () => {
    const cut = buildEvolution({ ...history, points: history.points.map((p) => ({ ...p, truncated: true })) });
    expect(cut.stages[2]).toMatchObject({ removed: 0, techGone: [], partsGone: [] });
  });
  test("something that drops out and comes back is neither gone nor new again", () => {
    const back = buildEvolution({ ...history, points: [history.points[0], { ...history.points[1], files: {} }, history.points[0]] });
    expect(back.stages.map((s) => [s.tech, s.techGone])).toEqual([[["Express"], []], [[], []], [[], []]]);
  });
  test("a single commit is one stage", () => {
    const one = buildEvolution({ total: 1, commits: [commits[0]], complete: true, points: [history.points[0]] });
    expect(one.stages).toHaveLength(1);
  });
  test("points: the last commit always, pauses preferred, in order", () => {
    const many = [...Array(200)].map((_, n) => commit(n, "x", n < 41 ? n : n + 90));
    const p = choosePoints(many, 200).map((c) => c.n);
    expect(p).toHaveLength(8);
    expect(p.at(-1)).toBe(199);
    expect(p).toContain(40); // right before the three-month pause
    expect([...p].sort((a, b) => a - b)).toEqual(p);
    expect(choosePoints(many.slice(0, 2), 2)).toHaveLength(2);
  });
  test("a big folder is opened into its parts", () => {
    const tree = [...Array(20)].flatMap((_, i) => [`src/api/${i}.ts`, `src/ui/${i}.ts`]);
    expect(partNamer([...tree, "a/b.ts"])("src/api/1.ts")).toBe("src/api");
  });
  test("only dependency and schema files are read", () => {
    expect(pointFiles(["package.json", "src/a.ts", "docs/package.json", "prisma/schema.prisma"].map((path) => ({ path, size: 5 })))).toEqual(["package.json", "prisma/schema.prisma"]);
  });
});

describe("what brought it, what lasted, what it looked like", () => {
  test("a traced commit moves a late sighting to the stage it really came in", () => {
    const e = buildEvolution({ ...history, arrivals: [{ kind: "tech", name: "PostgreSQL", sha: "sha0", date: at(0), message: "Initial commit" }, { kind: "tech", name: "React", sha: "sha1", date: at(1), message: commits[1].message }] });
    expect(e.stages[0].tech).toEqual(["Express", "PostgreSQL"]);
    expect(e.stages[1].arrivals).toEqual([{ sha: "sha1", date: at(1), title: "Add login page", tech: ["React"], tables: [] }]);
    expect(evolutionDigest(e)).toContain('Brought in by "Add login page": React');
  });
  test("files are followed through a move to today", () => {
    const e = buildEvolution(history);
    expect(e.stages.map((s) => [s.alive, s.added])).toEqual([[4, 4], [4, 4], [0, 0]]);
  });
  test("the system diagram gains and changes pieces", () => {
    const [a, b, c] = buildEvolution(history).stages.map((s) => s.system);
    expect(a.fresh).toEqual([]);
    expect(b.fresh).toEqual(["client", "db-postgres"]);
    expect(c).toMatchObject({ fresh: [], changed: ["server"], gone: [] });
  });
});

describe("tracing a technology to its commit", () => {
  afterEach(() => vi.unstubAllGlobals());
  const meta = { owner: "o", name: "r", sha: "v5" } as RepoMeta;
  const points = [point({ ...commit(5, "x"), sha: "v5" }, { "app/package.json": pkg("react", "stripe") })];
  /** v1 creates package.json with react; v3 moves it to app/; v4 adds stripe. */
  const serve = (broken = "") => vi.stubGlobal("fetch", async (u: string) => {
    const url = new URL(u), c = (sha: string) => ({ sha, commit: { message: `m ${sha}`, author: { date: at(1) } } });
    if (url.hostname === "raw.githubusercontent.com") {
      const sha = url.pathname.split("/")[3];
      if (sha === broken) return new Response("", { status: 404 });
      return new Response(sha >= "v4" ? pkg("react", "stripe") : pkg("react"));
    }
    if (url.pathname.endsWith("/commits/v3")) return Response.json({ parents: [{ sha: "v2" }], files: [{ filename: "app/package.json", previous_filename: "package.json" }] });
    if (url.pathname.endsWith("/commits/v1")) return Response.json({ parents: [], files: [{ filename: "package.json" }] });
    return Response.json(url.searchParams.get("path") === "package.json" ? ["v2", "v1"].map(c) : ["v5", "v4", "v3"].map(c));
  });
  test("finds the commit, and follows a moved file back", async () => {
    serve();
    const found = await traceArrivals(meta, points);
    expect(Object.fromEntries(found.map((x) => [x.name, x.sha]))).toEqual({ Stripe: "v4", React: "v1" });
  });
  test("finds the right version wherever it is in a long list", async () => {
    for (const added of [1, 2, 37, 63, 98]) {
      vi.stubGlobal("fetch", async (u: string) => {
        const url = new URL(u);
        if (url.hostname === "raw.githubusercontent.com") return new Response(Number(url.pathname.split("/")[3].slice(1)) >= added ? pkg("stripe") : pkg("react"));
        return Response.json([...Array(100)].map((_, k) => ({ sha: `c${99 - k}`, commit: { message: "m", author: { date: at(1) } } })));
      });
      const found = await traceArrivals(meta, [point({ ...commit(99, "x"), sha: "c99" }, { "package.json": pkg("stripe") })]);
      expect(found.filter((x) => x.name === "Stripe").map((x) => x.sha)).toEqual([`c${added}`]);
    }
  });
  test("says nothing when a version can't be read", async () => {
    serve("v3");
    expect(await traceArrivals(meta, points)).toEqual([]);
  });
});

describe("the AI's story", () => {
  const e = buildEvolution(history);
  const facts = { repo: { fullName: "o/r", description: null, topics: [] }, totals: { files: 0, readFiles: 0 }, env: [], compose: [], commits: [], languages: [], tree: [], stack: [], routes: [], manifests: [], dataModel: { entities: [] }, security: { findings: [] } } as unknown as Facts;
  test("the digest holds the facts and messages", () => {
    const d = evolutionDigest(e);
    expect(d).toMatch(/STAGE 2 \(2026-01-02 to 2026-01-03, 2 commits/);
    expect(d).toContain("- Store users in Postgres");
  });
  test("made-up stages go, made-up quotes are dropped, real ones get their commit", () => {
    const raw = SECTIONS.evolution.parse({ phases: [
      { stage: "2", title: "b", evidence: "store users in postgres" }, { stage: 1, title: "a", evidence: "Rewrote everything in Rust" }, { stage: 9, title: "z", evidence: "" }, { stage: 2, title: "again", evidence: "" },
    ] });
    const { data, checks } = verifySection("evolution", raw, facts, {}, e);
    expect(data.phases.map((p) => [p.stage, p.evidence, p.sha])).toEqual([[1, "", ""], [2, "Store users in Postgres", "sha2"]]);
    expect(checks).toMatchObject({ checked: 4, removed: 2, adjusted: 1 });
  });
});

describe("reading a long history", () => {
  afterEach(() => vi.unstubAllGlobals());
  test("samples pages, always with the first commit, and numbers them right", async () => {
    const asked: number[] = [];
    vi.stubGlobal("fetch", async (u: string) => {
      const url = new URL(u);
      if (url.pathname.includes("/git/trees/")) return Response.json({ tree: [{ path: "a.txt", type: "blob", size: 1, sha: "b" }], truncated: false });
      const n = Number(url.searchParams.get("page") ?? 1); asked.push(n);
      const len = n === 50 ? 7 : 100;
      return Response.json([...Array(len)].map((_, k) => ({ sha: `p${n}-${k}`, commit: { message: "m", author: { date: at(5000 - n * 100 - k) } } })), { headers: { link: '<https://api.github.com/x?per_page=100&page=2>; rel="next", <https://api.github.com/x?per_page=100&page=50>; rel="last"' } });
    });
    const early: History[] = [];
    const h = await fetchHistory({ owner: "o", name: "r", sha: "x" } as RepoMeta, undefined, (d) => early.push(d));
    expect(early.map((d) => [d.points.length, d.arrivals])).toEqual([[8, undefined]]); // stages first, commits after
    expect(h).toMatchObject({ total: 4907, complete: false });
    expect(h.commits[0]).toMatchObject({ sha: "p50-6", n: 0 });
    expect(h.commits.at(-1)).toMatchObject({ sha: "p1-0", n: 4906 });
    expect(asked.length).toBeLessThanOrEqual(12);
    expect(h.points).toHaveLength(8);
  });
});
