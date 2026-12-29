import { describe, expect, test } from "vitest";
import { z } from "zod";
import { parseRepoInput, chooseFiles, fileScore } from "@/lib/github";
import { findRoutes } from "@/lib/analyze/routes";
import { extractDataModel } from "@/lib/analyze/schema";
import { findEnvVars, isSecretName, securityScan } from "@/lib/analyze/security";
import { parseManifest } from "@/lib/analyze/manifests";
import { clean, erDiagram, flowchart, sequence } from "@/lib/diagrams";
import { keepRealFiles, cleanHistory } from "@/lib/llm/run";
import { complete, extractJson } from "@/lib/llm/providers";
import { retrieve, buildSectionContext } from "@/lib/llm/context";
import { checkOrigin, providerFrom } from "@/lib/server/guard";
import { SECTIONS } from "@/lib/llm/sections";

describe("parseRepoInput", () => {
  test.each([
    ["https://github.com/vercel/next.js", "vercel", "next.js"],
    ["github.com/Jennah198/gasha-app/tree/main/src", "Jennah198", "gasha-app"],
    ["owner/repo.git", "owner", "repo"],
    ["  https://www.github.com/a-b/c_d?tab=readme  ", "a-b", "c_d"],
  ])("%s", (input, owner, repo) => expect(parseRepoInput(input)).toEqual({ owner, repo }));

  test.each(["https://evil.com/a/b", "http://169.254.169.254/latest", "git@gitlab.com:a/b.git", "git@github.com.evil.com:a/b.git", "a", "../../etc/passwd", "-bad/repo", "a/..", "file:///etc/passwd"])(
    "rejects %s", (input) => expect(() => parseRepoInput(input)).toThrow());
});

describe("file choice", () => {
  test("reads manifests and README before tests and images", () => {
    expect(fileScore("README.md")).toBeGreaterThan(fileScore("src/utils/helpers.ts"));
    expect(fileScore("package.json")).toBeGreaterThan(fileScore("tests/app.test.ts"));
    const picked = chooseFiles([
      { path: "README.md", size: 100 }, { path: "logo.png", size: 100 }, { path: "node_modules/x/index.js", size: 10 },
      { path: "package-lock.json", size: 1000 }, { path: "src/app.ts", size: 200 }, { path: "big.json", size: 500_000 },
    ]);
    expect(picked).toEqual(["README.md", "src/app.ts"]);
  });
});

describe("routes", () => {
  test("Next.js app and pages routers, Express, FastAPI, Django", () => {
    const tree = ["src/app/page.tsx", "src/app/(marketing)/about/page.tsx", "src/app/api/users/[id]/route.ts", "pages/blog/[slug].tsx", "pages/api/hello.ts", "pages/_app.tsx", "pages/index.tsx"];
    const files: Record<string, string> = {
      "src/app/api/users/[id]/route.ts": "export async function GET() {}\nexport const DELETE = async () => {}",
      "pages/blog/[slug].tsx": "export default function Post() {}",
      "pages/api/hello.ts": "export default function handler(req, res) {}",
      "pages/_app.tsx": "export default function App() {}",
      "pages/index.tsx": "export default function Home() {}",
      "server/routes.js": "router.post('/login', auth)\napp.get(`/health`, h)",
      "api/main.py": '@app.get("/items/{id}")\ndef x(): ...\n@router.route("/a", methods=["POST"])\ndef y(): ...',
      "shop/urls.py": 'urlpatterns = [path("orders/<int:pk>/", views.detail), path("api/", include("api.urls"))]',
    };
    const r = findRoutes([...tree, ...Object.keys(files)], files).map((x) => `${x.method} ${x.path}`);
    expect(r).toEqual(expect.arrayContaining([
      "PAGE /", "PAGE /about", "GET /api/users/:id", "DELETE /api/users/:id", "PAGE /blog/:slug", "ANY /api/hello", "PAGE /",
      "POST /login", "GET /health", "GET /items/{id}", "POST /a", "ANY /orders/<int:pk>/", "INCLUDE /api/",
    ]));
    expect(r.some((x) => x.includes("_app"))).toBe(false);
  });
});

describe("data model", () => {
  test("Prisma", () => {
    const m = extractDataModel({ "prisma/schema.prisma": `model User {\n  id Int @id @default(autoincrement())\n  email String @unique\n  posts Post[]\n}\n\nmodel Post {\n  id Int @id\n  author User @relation(fields: [authorId], references: [id])\n  authorId Int\n  title String?\n}\n` });
    expect(m.entities.map((e) => e.name)).toEqual(["User", "Post"]);
    expect(m.entities[1].fields.find((f) => f.name === "authorId")?.fk).toBe("User");
    expect(m.relations).toEqual(expect.arrayContaining([expect.objectContaining({ from: "Post", to: "User", cardinality: "many-to-one" })]));
  });
  test("SQL", () => {
    const m = extractDataModel({ "db/schema.sql": "CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT NOT NULL UNIQUE);\nCREATE TABLE IF NOT EXISTS orders (\n id INT,\n user_id INT REFERENCES users(id),\n total NUMERIC(10,2),\n PRIMARY KEY (id)\n);" });
    expect(m.entities.map((e) => e.name)).toEqual(["users", "orders"]);
    const orders = m.entities[1];
    expect(orders.fields.find((f) => f.name === "id")?.pk).toBe(true);
    expect(orders.fields.find((f) => f.name === "user_id")?.fk).toBe("users");
    expect(orders.fields.find((f) => f.name === "total")?.type).toBe("numeric(10,2)");
  });
  test("Django", () => {
    const m = extractDataModel({ "shop/models.py": "from django.db import models\n\nclass Customer(models.Model):\n    name = models.CharField(max_length=80)\n\nclass Order(models.Model):\n    customer = models.ForeignKey(Customer, on_delete=models.CASCADE)\n    tags = models.ManyToManyField('Tag')\n" });
    expect(m.entities.map((e) => e.name)).toEqual(["Customer", "Order"]);
    expect(m.relations.map((r) => `${r.from}-${r.to}-${r.cardinality}`)).toEqual(["Order-Customer-many-to-one", "Order-Tag-many-to-many"]);
  });
  test("SQLAlchemy", () => {
    const m = extractDataModel({ "app/models.py": "class User(Base):\n    __tablename__ = 'users'\n    id = Column(Integer, primary_key=True)\n    team_id = Column(Integer, ForeignKey('teams.id'))\n" });
    expect(m.entities[0].fields.map((f) => f.name)).toEqual(["id", "team_id"]);
    expect(m.relations[0]).toMatchObject({ from: "User", to: "teams" });
  });
  test("SQLModel: inherited fields, bare annotations, multi-line Field(), table-name foreign keys", () => {
    const m = extractDataModel({ "backend/app/models.py": `from sqlmodel import Field, Relationship, SQLModel

class UserBase(SQLModel):
    email: EmailStr = Field(unique=True, index=True, max_length=255)
    is_active: bool = True
    full_name: str | None = Field(default=None, max_length=255)


class UserCreate(UserBase):
    password: str = Field(min_length=8, max_length=128)


class User(UserBase, table=True):
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    hashed_password: str
    items: list["Item"] = Relationship(back_populates="owner", cascade_delete=True)


class Item(SQLModel, table=True):
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    owner_id: uuid.UUID = Field(
        foreign_key="user.id", nullable=False, ondelete="CASCADE"
    )
    owner: User | None = Relationship(back_populates="items")
` });
    expect(m.entities.map((e) => e.name)).toEqual(["User", "Item"]);
    expect(m.entities[0].fields.map((f) => f.name)).toEqual(["id", "email", "is_active", "full_name", "hashed_password"]);
    expect(m.entities[0].fields[1]).toMatchObject({ type: "EmailStr", unique: true });
    expect(m.entities[1].fields.find((f) => f.name === "owner_id")).toMatchObject({ fk: "User", type: "uuid.UUID" });
    expect(m.relations).toEqual([{ from: "Item", to: "User", label: "owner_id", cardinality: "many-to-one" }]);
  });
  test("ORM migrations don't duplicate the schema", () => {
    const m = extractDataModel({
      "prisma/schema.prisma": "model User {\n  id Int @id\n}\n",
      "prisma/migrations/2021_init/migration.sql": 'CREATE TABLE "User" ("id" SERIAL NOT NULL);\nCREATE TABLE "_UserFollows" ("A" INT);',
    });
    expect(m.entities.map((e) => e.name)).toEqual(["User"]);
    expect(m.sources).toEqual(["prisma/schema.prisma"]);
  });
  test("SQLAlchemy foreign keys resolve __tablename__ to the class", () => {
    const m = extractDataModel({ "m.py": "class Team(Base):\n    __tablename__ = 'teams'\n    id = Column(Integer, primary_key=True)\n\nclass User(Base):\n    __tablename__ = 'users'\n    id = Column(Integer, primary_key=True)\n    team_id = Column(Integer, ForeignKey('teams.id'))\n" });
    expect(m.relations).toEqual([{ from: "User", to: "Team", label: "team_id", cardinality: "many-to-one" }]);
  });
  test("Mongoose with nested objects and arrays", () => {
    const m = extractDataModel({ "models/schema.js": `const { Schema } = mongoose;\nconst EventSchema = new Schema(\n  {\n    title: { type: String, required: true },\n    organizer: {\n      type: mongoose.Schema.Types.ObjectId,\n      ref: "User",\n    },\n    price: { amount: { type: Number }, currency: String },\n    tags: [String],\n    attendees: [{ type: Schema.Types.ObjectId, ref: "User" }],\n  },\n  { timestamps: true }\n);\nexport const Event = mongoose.model("Event", EventSchema);` });
    const f = Object.fromEntries(m.entities[0].fields.map((x) => [x.name, x.type]));
    expect(m.entities[0].name).toBe("Event");
    expect(f).toMatchObject({ title: "String", organizer: "ObjectId", price: "Object", tags: "String[]", attendees: "ObjectId[]" });
    expect(m.relations.map((r) => r.cardinality)).toEqual(["many-to-one", "many-to-many"]);
  });
});

describe("security", () => {
  test("secret values are never returned, only masked", () => {
    const key = "sk-ant-" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8";
    const { findings } = securityScan(["src/config.ts"], { "src/config.ts": `const k = "${key}";` }, new Set());
    const hit = findings.find((f) => f.title.includes("Anthropic"));
    expect(hit?.severity).toBe("high");
    expect(JSON.stringify(findings)).not.toContain(key);
    expect(JSON.stringify(findings)).not.toContain(key.slice(8));
  });
  test("placeholders and PyTorch's model.eval() are not flagged", () => {
    const { findings } = securityScan(["a.py", ".gitignore"], {
      "a.py": 'API_KEY = "sk-your-key-here-xxxxxxxxxxxxxxxxxxxxxxxx"\nmodel.eval()\n', ".gitignore": ".env\n",
    }, new Set());
    expect(findings.filter((f) => f.severity !== "info")).toEqual([]);
  });
  test("committed .env and wildcard CORS are reported", () => {
    const { findings } = securityScan([".env", ".env.example", "server.js", ".gitignore"], { "server.js": "app.use(cors())", ".gitignore": "node_modules" }, new Set());
    const titles = findings.map((f) => f.title);
    expect(titles).toContain("Environment file committed to the repository");
    expect(findings.filter((f) => f.file === ".env.example")).toEqual([]);
    expect(titles).toContain("CORS allows every website");
  });
  test("committed .env files are judged by what's inside", () => {
    const realKey = "sk-proj-" + "Ab3dE5gH7jK9mN1pQ3sT5vX7zB9dF1hJ";
    const scan = (env: string) => securityScan([".env", ".gitignore"], { ".env": env, ".gitignore": "node_modules" }, new Set()).findings.find((f) => f.file === ".env")!;
    expect(scan("SECRET_KEY=changethis\nPOSTGRES_PASSWORD=changethis\nDATABASE_URL=postgresql://postgres:${POSTGRES_PASSWORD}@localhost:5432/app\nAPI_KEY=\n").severity).toBe("low");
    const bad = scan(`OPENAI_API_KEY=${realKey}\nPORT=3000`);
    expect(bad.severity).toBe("high");
    expect(bad.detail).toContain("OPENAI_API_KEY");
    expect(JSON.stringify(bad)).not.toContain(realKey.slice(8));
  });
  test("browser-public Firebase keys are low severity with a lesson", () => {
    const k = "AIza" + "SyB1x2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q";
    const pub = securityScan([], { ".env.production": `VITE_APP_FIREBASE_CONFIG='{"apiKey":"${k}","authDomain":"x.firebaseapp.com"}'` }, new Set()).findings;
    expect(pub.find((f) => f.title.includes("Google"))?.severity).toBe("low");
    const server = securityScan([], { "server/maps.py": `MAPS_KEY = "${k}"` }, new Set()).findings;
    expect(server.find((f) => f.title.includes("Google"))?.severity).toBe("high");
  });
  test("local development database URLs are not leaks", () => {
    const { findings } = securityScan([".gitignore"], { ".env.example": 'DATABASE_URL="mysql://root:root@localhost:3306/taxonomy"', "docker.ts": 'const u = "postgres://app:s3cretpw@db:5432/app"', ".gitignore": ".env" }, new Set());
    expect(findings.filter((f) => f.title.includes("database"))).toEqual([]);
    const real = securityScan([".gitignore"], { "db.ts": 'const u = "postgres://app:Xk29fjQp1@prod-db.abc123.eu-west-1.rds.amazonaws.com:5432/app"', ".gitignore": ".env" }, new Set());
    expect(real.findings.some((f) => f.title.includes("database"))).toBe(true);
  });
  test("hard-coded fallbacks for secrets are reported", () => {
    const { findings } = securityScan([".gitignore"], {
      "auth.js": 'const s = process.env.JWT_SECRET || "JWT_FALLBACK_SECRET";', "cfg.py": 'KEY = os.getenv("API_KEY", "dev-key-123")', ".gitignore": ".env",
      "ok.js": 'const port = process.env.PORT || "3000";',
    }, new Set());
    expect(findings.filter((f) => f.title.includes("fallback")).map((f) => f.file).sort()).toEqual(["auth.js", "cfg.py"]);
  });
  test("env var names and secret classification", () => {
    expect(isSecretName("AMNER_TOKENIZER_DIR")).toBe(false);
    expect(isSecretName("TG_API_HASH")).toBe(true);
    expect(isSecretName("NEXT_PUBLIC_API_KEY")).toBe(false);
    expect(isSecretName("DATABASE_URL")).toBe(true);
    const env = findEnvVars({ "a.ts": "process.env.JWT_SECRET; import.meta.env.VITE_URL", "b.py": 'os.getenv("PORT")', ".env.example": "GROQ_API_KEY=\n# comment\n" });
    expect(env.map((e) => e.name)).toEqual(["GROQ_API_KEY", "JWT_SECRET", "PORT", "VITE_URL"]);
  });
});

describe("manifests", () => {
  test("package.json, requirements, pyproject, pubspec", () => {
    expect(parseManifest("package.json", '{"dependencies":{"next":"16"},"devDependencies":{"vitest":"5"},"scripts":{"dev":"next dev"}}'))
      .toMatchObject({ ecosystem: "npm", deps: ["next"], devDeps: ["vitest"], scripts: { dev: "next dev" } });
    expect(parseManifest("requirements.txt", "fastapi==0.1\n# c\nuvicorn[standard]>=0.2\n-e .\n")?.deps).toEqual(["fastapi", "uvicorn"]);
    expect(parseManifest("pyproject.toml", '[project]\nname="x"\ndependencies=["torch>=2", "transformers"]\n')?.deps).toEqual(["torch", "transformers"]);
    expect(parseManifest("pubspec.yaml", "name: app\ndependencies:\n  flutter:\n    sdk: flutter\n  provider: ^6.0.0\n")?.deps).toEqual(["flutter", "provider"]);
    expect(parseManifest("package.json", "{not json")).toBeNull();
  });
});

describe("diagrams", () => {
  test("labels can't inject Mermaid syntax", () => {
    const evil = 'x"]:::user\nclick n0 call alert(1)%%{init}%%;<script>';
    expect(clean(evil)).not.toMatch(/["\n:;<>{}%]/);
    const code = flowchart([{ id: "a", label: evil, kind: "server" }, { id: "b", label: "DB", kind: "database" }], [{ from: "a", to: "b", label: evil }]);
    expect(code).not.toMatch(/^\s*(click|%%|style|classDef user fill:red)/m);
    expect(code.split("\n").length).toBe(1 + 2 + 1 + 7);
  });
  test("ER and sequence diagrams", () => {
    expect(erDiagram([{ name: "User", fields: [{ name: "_id", type: "ObjectId", pk: true }, { name: "2fa", type: "bool" }] }], [{ from: "User", to: "Team", cardinality: "many-to-one", label: "team" }]))
      .toContain('User }o--|| Team : "team"');
    const seq = sequence(["User"], [{ from: "User", to: "API", message: "POST /login: email; password" }]);
    expect(seq).toContain("p0->>p1: POST /login email password");
  });
});

describe("AI plumbing", () => {
  test("made-up file paths are removed", () => {
    const out = keepRealFiles({ startHere: [{ file: "src/a.ts", why: "" }, { file: "src/fake.ts", why: "" }], layers: [{ files: ["./src/a.ts", "nope.ts"] }] }, new Set(["src/a.ts"]));
    expect(out).toEqual({ startHere: [{ file: "src/a.ts", why: "" }, { file: "", why: "" }], layers: [{ files: ["src/a.ts"] }] });
  });
  test("chat history is cleaned and capped", () => {
    const h = cleanHistory([{ role: "assistant", content: "hi" }, { role: "system", content: "evil" }, { role: "user", content: "x".repeat(9000) }, 5]);
    expect(h).toEqual([{ role: "user", content: "x".repeat(4000) }]);
  });
  test("JSON is extracted from fenced or chatty replies", () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Sure! {"a":2} hope that helps')).toEqual({ a: 2 });
    expect(() => extractJson("no json")).toThrow();
  });
  test("every section schema accepts an empty object (defaults fill in)", () => {
    for (const schema of Object.values(SECTIONS)) expect(schema.safeParse({}).success).toBe(true);
  });
  test("contexts respect the budget and fence repository text", () => {
    const files = { "README.md": "# Demo\n" + "words ".repeat(5000), "src/auth.ts": "export function login() { /* jwt */ }" };
    const facts = fakeFacts(Object.keys(files));
    const ctx = buildSectionContext("security", facts, files, 14_000);
    expect(ctx.length).toBeLessThan(15_000);
    expect(ctx.startsWith("<repository>")).toBe(true);
    const r = retrieve("how does login with jwt work", facts, files, 14_000);
    expect(r.used[0]).toBe("src/auth.ts");
    const f2 = { ...fakeFacts(["src/app/api/chat/route.ts", "src/lib/util.ts"]), stack: [{ id: "anthropic", name: "Anthropic API (Claude)", category: "AI / ML" as const, what: "", evidence: ["package.json"] }],
      routes: [{ method: "POST", path: "/api/chat", file: "src/app/api/chat/route.ts", kind: "api" as const }] };
    const r2 = retrieve("Which routes call Claude?", f2, { "src/app/api/chat/route.ts": 'import Anthropic from "@anthropic-ai/sdk";\nexport async function POST() {}', "src/lib/util.ts": "export const x = 1;" }, 14_000);
    expect(r2.used[0]).toBe("src/app/api/chat/route.ts");
  });
  test("Anthropic request: model, fallbacks, structured output, key never echoed", async () => {
    let sent: { url: string; headers: Headers; body: Record<string, unknown> } | null = null;
    const key = "sk-ant-api03-" + "Z".repeat(40);
    const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
      sent = { url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) };
      const events = [
        ["message_start", { type: "message_start", message: { id: "m1", type: "message", role: "assistant", model: "claude-opus-5-6", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } }],
        ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }],
        ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: '{"reply":"hello","sources":[]}' } }],
        ["content_block_stop", { type: "content_block_stop", index: 0 }],
        ["message_delta", { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 5 } }],
        ["message_stop", { type: "message_stop" }],
      ];
      const sse = events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join("");
      return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
    }) as typeof fetch;
    const schema = z.object({ reply: z.string().default(""), sources: z.array(z.string()).default([]) });
    const out = await complete({ id: "anthropic", key, model: "claude-opus-5-6" }, "sys", [{ role: "user", content: "q" }], schema, { fetchImpl: fakeFetch });
    expect(out).toEqual({ reply: "hello", sources: [] });
    expect(sent!.url).toContain("/v1/messages");
    expect(sent!.body.model).toBe("claude-opus-5-6");
    expect(sent!.body.fallbacks).toBe("default");
    expect((sent!.body.output_config as { format?: { type?: string } }).format?.type).toBe("json_schema");
    expect(sent!.headers.get("anthropic-beta")).toContain("server-side-fallback-2026-07-01");
    expect(sent!.url.startsWith("https://api.anthropic.com/")).toBe(true);
    expect(sent!.headers.get("authorization")).toBe(`Bearer ${key}`);
  });
});

describe("request guards", () => {
  const req = (h: Record<string, string>) => new Request("https://site.test/api/x", { method: "POST", headers: h });
  test("same-origin only", () => {
    expect(() => checkOrigin(req({ origin: "https://site.test", host: "site.test" }))).not.toThrow();
    expect(() => checkOrigin(req({ origin: "https://evil.test", host: "site.test" }))).toThrow();
    expect(() => checkOrigin(req({ "sec-fetch-site": "cross-site", host: "site.test" }))).toThrow();
  });
  test("visitor keys are validated and models allow-listed", () => {
    expect(providerFrom(req({ "x-llm-provider": "anthropic", "x-llm-key": "sk-ant-" + "a".repeat(30), "x-llm-model": "gpt-4" })).model).toBe("claude-opus-5-6");
    expect(() => providerFrom(req({ "x-llm-provider": "anthropic", "x-llm-key": "bad key" }))).toThrow();
    expect(() => providerFrom(req({ "x-llm-provider": "groq", "x-llm-key": "sk-ant-x" }))).toThrow();
  });
});

function fakeFacts(paths: string[]) {
  return {
    repo: { owner: "o", name: "r", fullName: "o/r", description: "demo", homepage: null, stars: 1, forks: 0, license: "MIT", topics: [], defaultBranch: "main", sha: "abc", sizeKB: 1, pushedAt: null, url: "https://github.com/o/r", private: false },
    languages: [{ name: "TypeScript", pct: 100 }], totals: { files: paths.length, readFiles: paths.length, truncated: false },
    dirs: [], keyFiles: paths.map((p) => ({ path: p, why: "" })), manifests: [], compose: [], stack: [], routes: [],
    dataModel: { entities: [], relations: [], sources: [] }, env: [], security: { findings: [], good: [] },
    architecture: { nodes: [], edges: [] }, commits: [], readme: "", tree: paths,
  };
}

describe("data model edge cases", async () => {
  const { extractDataModel } = await import("@/lib/analyze/schema");
  test("MySQL tables with options after the bracket are all read", () => {
    const sqlText = "CREATE TABLE `blog_tag` (\n  `id` int(10) unsigned NOT NULL AUTO_INCREMENT,\n  `name` varchar(100) DEFAULT '' COMMENT 'name',\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8 COMMENT='tags';\nCREATE TABLE `blog_auth` (\n  `id` int(10) NOT NULL,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB;\n";
    expect(extractDataModel({ "docs/sql/blog.sql": sqlText }).entities.map((e) => e.name)).toEqual(["blog_tag", "blog_auth"]);
  });
  test("Django custom user models count; test fixtures don't", () => {
    const m = extractDataModel({
      "accounts/models.py": "from django.contrib.auth.models import AbstractUser\n\nclass CustomUser(AbstractUser):\n    pass\n",
      "tests/unit/models/plugins/paginate.plugin.test.js": "const projectSchema = mongoose.Schema({ name: { type: String } });\nconst Project = mongoose.model('Project', projectSchema);\n",
    });
    expect(m.entities.map((e) => e.name)).toEqual(["CustomUser"]);
  });
});

describe("choosing files in a big repo", () => {
  const f = (path: string, size = 2000) => ({ path, size });
  test("manifests, schema and route map are read even when hundreds of controllers outscore them", () => {
    const tree = [
      ...Array.from({ length: 300 }, (_, i) => f(`app/controllers/api/v1/thing${i}_controller.rb`)),
      f("Gemfile"), f("package.json"), f("config/routes.rb"), f("db/schema.rb", 250_000), f("README.md"),
    ];
    const picked = chooseFiles(tree);
    for (const p of ["Gemfile", "package.json", "config/routes.rb", "db/schema.rb", "README.md"]) expect(picked).toContain(p);
  });
  test("no single package takes most of the places, and tests and CI stay a small share", () => {
    const tree = [
      ...Array.from({ length: 200 }, (_, i) => f(`packages/app-store/app${i}/api/index.ts`)),
      ...Array.from({ length: 60 }, (_, i) => f(`apps/web/app/page${i}/page.tsx`)),
      ...Array.from({ length: 60 }, (_, i) => f(`tests/api/case${i}.test.ts`)),
      ...Array.from({ length: 30 }, (_, i) => f(`.github/workflows/w${i}.yml`)),
      f("package.json"), f("apps/web/package.json"), f("packages/app-store/package.json"),
    ];
    const picked = chooseFiles(tree);
    const share = (re: RegExp) => picked.filter((p) => re.test(p)).length;
    expect(share(/^packages\/app-store\//)).toBeLessThan(picked.length * 0.7); // leftover places may go back to it
    expect(share(/^apps\/web\//)).toBeGreaterThanOrEqual(40);
    expect(share(/^tests\/|^\.github\//)).toBeLessThanOrEqual(12);
  });
});

describe("drawing a big schema", () => {
  test("a schema too big to draw shows its most connected tables and only the relations between them", async () => {
    const { ER_MAX, erDiagram, erPick } = await import("@/lib/diagrams");
    const entities = Array.from({ length: 100 }, (_, i) => ({ name: `T${i}`, fields: [{ name: "id", type: "int", pk: true }] }));
    // T90..T99 are the hubs: everything else points at them
    const relations = entities.slice(0, 90).flatMap((e, i) => [{ from: e.name, to: `T${90 + (i % 10)}` }]);
    relations.push({ from: "T1", to: "T2" });
    const picked = erPick(entities, relations).map((e) => e.name);
    expect(picked).toHaveLength(ER_MAX);
    for (let i = 90; i < 100; i++) expect(picked).toContain(`T${i}`);
    const code = erDiagram(entities, relations);
    expect(code).not.toMatch(/\bT89\b/); // T89 has one relation, like many others, and the earlier ones win the tie
    for (const line of code.split("\n").filter((l) => l.includes("--"))) {
      const [a, , b] = line.trim().split(/\s+/);
      expect(picked).toContain(a); expect(picked).toContain(b);
    }
    expect(erPick(entities.slice(0, 10), relations)).toHaveLength(10);
  });
});
