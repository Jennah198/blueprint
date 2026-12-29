import { afterEach, describe, expect, test, vi } from "vitest";
import { buildFacts, projectStack } from "@/lib/analyze";
import { parseManifest, type Manifest } from "@/lib/analyze/manifests";
import { findRoutes } from "@/lib/analyze/routes";
import { extractDataModel } from "@/lib/analyze/schema";
import { securityScan } from "@/lib/analyze/security";
import { chooseFiles, parseRepoInput, readFiles, type Snapshot } from "@/lib/github";

// Wrong facts a first-time visitor would have seen, found on Dec 29 by running repos outside the eval set.

const snap = (files: Record<string, string>, languages: Record<string, number>): Snapshot => ({
  meta: { owner: "o", name: "r", fullName: "o/r", description: null, homepage: null, stars: 0, forks: 0, license: null, topics: [], defaultBranch: "main", sha: "abc", sizeKB: 1, pushedAt: null, url: "https://github.com/o/r", private: false },
  languages, tree: Object.keys(files).map((path) => ({ path, size: files[path].length })), truncated: false, files, commits: [],
});
const pkg = (deps: string[], devDeps: string[] = []) => JSON.stringify({ dependencies: Object.fromEntries(deps.map((d) => [d, "1"])), devDependencies: Object.fromEntries(devDeps.map((d) => [d, "1"])) });
const labels = (files: Record<string, string>, languages: Record<string, number>) => buildFacts(snap(files, languages)).architecture.nodes.map((n) => n.label);
const names = (files: Record<string, string>) => {
  const ms = Object.entries(files).map(([p, t]) => parseManifest(p, t)).filter((m): m is Manifest => !!m);
  return projectStack(ms, Object.keys(files), files).stack.map((s) => s.name);
};

describe("the project's own stack", () => {
  test("an example app doesn't make the project a Next.js app (excalidraw)", () => {
    const f = { "app/package.json": pkg(["react"]), "examples/with-nextjs/package.json": pkg(["next", "react"]) };
    expect(names(f)).toEqual(["React"]);
    expect(labels(f, { TypeScript: 1 })).toContain("Web app (React)");
  });
  test("a CSS library with a React demo in its docs is stylesheets (bulma)", () => {
    expect(labels({ "package.json": pkg([]), "docs/_react/x/package.json": pkg(["react"]) }, { CSS: 9, SCSS: 1 })).toEqual(["User", "Stylesheets (CSS)"]);
  });
  test("a repo of examples is still about its examples", () => {
    expect(names({ "examples/a/package.json": pkg(["hono"]) })).toEqual(["Hono"]);
  });
  test("testing tools in an e2e folder still count", () => {
    expect(names({ "package.json": pkg(["vue"]), "e2e/package.json": pkg(["express"], ["@playwright/test"]) })).toEqual(["Vue", "Cypress / Playwright Test"]);
  });
  test("the framework most packages use is the main one (flutter/samples)", () => {
    const pub = "dependencies:\n  flutter:\n    sdk: flutter\n";
    expect(labels({ "a/pubspec.yaml": pub, "b/pubspec.yaml": pub, "web/ng/package.json": pkg(["@angular/core"]) }, { Dart: 1 })).toContain("App (Flutter)");
  });
  test("Python with no requirements file is read from its imports (nanoGPT)", () => {
    expect(names({ "train.py": "import os\nimport torch\nfrom torch.nn import functional as F\n" })).toContain("PyTorch");
  });
  test("an unknown Go framework still shows a server", () => {
    expect(labels({ "go.mod": "module x\n", "main.go": 'package main\nfunc main() { r.Get("/users", list) }\n' }, { Go: 1 })).toContain("API server (Go)");
  });
  test("Django listed under dependency-groups, with a separate help site (zulip)", () => {
    const f = { "pyproject.toml": '[project]\nname = "z"\n[dependency-groups]\nprod = ["django[argon2]==5.2.*"]\ndev = ["pytest", { include-group = "prod" }]\n', "help/package.json": pkg(["astro", "@astrojs/starlight"]) };
    expect(names(f)).toEqual(["Django", "pytest"]);
  });
  test("a repo with no code says so", () => expect(labels({ README: "hi" }, {})).toEqual(["User", "Files (no code found)"]));
});

describe("Elixir", () => {
  const mix = `defmodule X.MixProject do\n  def project, do: [app: :shop, version: "1.0"]\n  defp deps do\n    [\n      {:phoenix, "~> 1.7"},\n      {:postgrex, ">= 0.0.0"},\n      {:ecto_sql, "~> 3.10"},\n      # {:oban, "~> 2"},\n      {:credo, "~> 1.7", only: [:dev, :test], runtime: false}\n    ]\n  end\nend\n`;
  test("mix.exs, and a dev-only Express isn't the server (plausible)", () => {
    expect(parseManifest("mix.exs", mix)).toMatchObject({ name: "shop", deps: ["phoenix", "postgrex", "ecto-sql"], devDeps: ["credo"] });
    expect(labels({ "mix.exs": mix, "tracker/package.json": pkg([], ["express"]) }, { Elixir: 1 })).toEqual(["User", "API server (Phoenix)", "PostgreSQL"]);
  });
  test("Phoenix routes with scopes, resources and live pages", () => {
    const router = `defmodule ShopWeb.Router do
  use ShopWeb, :router
  pipeline :api do
    plug :accepts, ["json"]
  end
  scope "/api", ShopWeb do
    pipe_through :api
    scope "/v1" do
      get "/users", UserController, :index
      post("/login", AuthController, :create)
    end
    resources "/posts", PostController, only: [:index, :show] do
      resources "/comments", CommentController, only: [:create]
    end
  end
  scope "/", ShopWeb do
    live "/cart", CartLive
  end
end
`;
    expect(findRoutes(["lib/shop_web/router.ex"], { "lib/shop_web/router.ex": router }).map((r) => `${r.method} ${r.path}`))
      .toEqual(["GET /api/v1/users", "POST /api/v1/login", "GET /api/posts", "GET /api/posts/:id", "POST /api/posts/:post_id/comments", "PAGE /cart"]);
  });
  test("Ecto schemas", () => {
    const m = extractDataModel({ "lib/shop/user.ex": 'defmodule Shop.User do\n  use Ecto.Schema\n  schema "users" do\n    field :email, :string\n    field :password, :string, virtual: true\n    belongs_to :team, Shop.Team\n    timestamps()\n  end\nend\n' });
    expect(m.entities[0]).toMatchObject({ name: "User", table: "users" });
    expect(m.entities[0].fields.map((f) => f.name)).toEqual(["id", "email", "team_id"]);
    expect(m.relations[0]).toMatchObject({ from: "User", to: "Team", cardinality: "many-to-one" });
  });
});

describe("schemas", () => {
  test("ClickHouse tables keep every column", () => {
    const m = extractDataModel({ "db/structure.sql": "CREATE TABLE a.visits\n(\n `site_id` UInt64,\n `d` Date,\n `n` Decimal(10, 2),\n `c` LowCardinality(FixedString(2))\n)\nENGINE = MergeTree\nORDER BY (site_id, d)\nSETTINGS x = 1;\nCREATE TABLE b (id int primary key, note text default 'a, (b');" });
    expect(m.entities.map((e) => [e.name, e.fields.map((f) => f.name)])).toEqual([["visits", ["site_id", "d", "n", "c"]], ["b", ["id", "note"]]]);
    expect(m.entities[0].fields[3].type).toBe("lowcardinality(fixedstring(2))");
  });
  test("Django models on the project's own base classes, with fields over several lines (saleor)", () => {
    const m = extractDataModel({ "shop/models.py": 'from django.db import models\n\nclass Base(models.Model):\n    x = models.TextField()\n\n    class Meta:\n        abstract = True\n\nclass Product(SeoModel, ModelWithMetadata):\n    name = models.CharField(max_length=250)\n    owner = models.ForeignKey(\n        settings.AUTH_USER_MODEL,\n        null=True,\n        on_delete=models.CASCADE,\n    )\n' });
    expect(m.entities.map((e) => e.name)).toEqual(["Product"]);
    expect(m.entities[0].fields).toContainEqual({ name: "owner", type: "ForeignKey", fk: "User", nullable: true });
  });
  test("every models.py is read before old migrations", () => {
    const tree = [...Array(200)].map((_, i) => ({ path: `shop/core/migrations/${String(i).padStart(4, "0")}_x.py`, size: 100 }));
    const apps = [...Array(30)].map((_, i) => ({ path: `shop/app${i}/models.py`, size: 100 }));
    expect(chooseFiles([...tree, ...apps]).filter((p) => p.endsWith("models.py"))).toHaveLength(30);
  });
});

test("variants kept in pages/_app/ are not pages (create-t3-app)", () => {
  expect(findRoutes(["pages/_app/base.tsx"], { "pages/_app/base.tsx": "export default App", "package.json": '{"dependencies":{"next":"1"}}' })).toEqual([]);
});

test("routes shown in docstrings aren't the app's (flask)", () => {
  const py = 'def f():\n    """Like this::\n\n        @app.get("/uploads")\n        def x(): ...\n    """\n\n@app.get("/real")\ndef real(): ...\n';
  expect(findRoutes(["a.py"], { "a.py": py }).map((r) => r.path)).toEqual(["/real"]);
});

test("the classes beside a DbContext are read before other Entities folders (jellyfin)", () => {
  const other = [...Array(200)].map((_, i) => ({ path: `Api${i % 9}/Entities/E${i}.cs`, size: 100 }));
  const mine = [...Array(20)].map((_, i) => ({ path: `src/Data/Impl/Entities/T${i}.cs`, size: 100 }));
  expect(chooseFiles([...other, ...mine, { path: "src/Data/Impl/AppDbContext.cs", size: 100 }]).filter((p) => p.startsWith("src/"))).toHaveLength(21);
});

describe("security", () => {
  const url = (s: string) => securityScan([".gitignore"], { "docker-compose.yml": s, ".gitignore": ".env" }, new Set()).findings.filter((f) => /database URL/.test(f.title));
  test("a password filled in from a variable isn't a leak (cal.com)", () => expect(url("- U=postgresql://${PGUSER}:${PGPASS}@${HOST}/${DB}")).toEqual([]));
  test("but a real one after it still is", () => expect(url("- U=postgresql://${A}:${B}@${H}/x\n- V=postgres://app:Xk29fjQp1@prod.abc.rds.amazonaws.com/app")).toMatchObject([{ severity: "high", line: 2 }]));
  test("development .env files are medium, others stay high", () => {
    const sev = (p: string) => securityScan([p], { [p]: "SECRET_KEY=Xk29fjQp1aa81" }, new Set()).findings.find((f) => f.file === p)!.severity;
    expect([sev(".env"), sev(".env.production"), sev("config/.env.dev"), sev(".env.e2e_test")]).toEqual(["high", "high", "medium", "medium"]);
  });
});

test.each(["git@github.com:honojs/hono.git", "git clone https://github.com/honojs/hono.git", "ssh://git@github.com/honojs/hono.git", "gh repo clone honojs/hono"])(
  "accepts what GitHub's Code button copies: %s", (s) => expect(parseRepoInput(s)).toEqual({ owner: "honojs", repo: "hono" }));

describe("downloads that fail", () => {
  afterEach(() => vi.unstubAllGlobals());
  const meta = snap({}, {}).meta;
  const paths = [...Array(40)].map((_, i) => `f${i}.ts`);
  test("a file that fails once is tried again", async () => {
    const seen = new Set<string>();
    vi.stubGlobal("fetch", async (u: string) => { if (!seen.has(u)) { seen.add(u); throw new Error("reset"); } return new Response("ok"); });
    expect(Object.keys(await readFiles(meta, paths))).toHaveLength(40);
  });
  test("an error instead of a report on half the files", async () => {
    vi.stubGlobal("fetch", async (u: string) => (/[02468]\.ts$/.test(u) ? new Response("no", { status: 503 }) : new Response("ok")));
    await expect(readFiles(meta, paths)).rejects.toThrow(/try again/);
  });
  test("one unreadable file doesn't fail the analysis", async () => {
    vi.stubGlobal("fetch", async (u: string) => (u.endsWith("/f3.ts") ? new Response("no", { status: 500 }) : new Response("ok")));
    expect(Object.keys(await readFiles(meta, paths))).toHaveLength(39);
  });
});
