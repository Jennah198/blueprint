import type { RepoMeta, Snapshot } from "../github";
import { areaOf, fileScore } from "../github";
import { CATALOG, type Category, normaliseDep } from "./catalog";
import { moduleMap, type ModuleMap } from "./modules";
import { parseCompose, parseManifest, type ComposeService, type Manifest } from "./manifests";
import { findRoutes, type Route } from "./routes";
import { extractDataModel, type DataModel } from "./schema";
import { findEnvVars, securityScan, type EnvVar, type Finding, type Good } from "./security";

export type StackItem = { id: string; name: string; category: Category; what: string; evidence: string[] };
export type NodeKind = "user" | "client" | "server" | "bot" | "worker" | "database" | "cache" | "storage" | "external" | "ai" | "queue" | "program";
export type GraphNode = { id: string; label: string; kind: NodeKind; detail?: string };
export type GraphEdge = { from: string; to: string; label?: string };
export type Graph = { nodes: GraphNode[]; edges: GraphEdge[] };
export type DirInfo = { path: string; files: number; role: string };

export type Facts = {
  repo: RepoMeta;
  languages: { name: string; pct: number }[];
  /** areas: the biggest parts of the repo and how many of their files were read (missing in facts saved before Dec 27). */
  totals: { files: number; readFiles: number; truncated: boolean; areas?: { area: string; files: number; read: number }[] };
  dirs: DirInfo[];
  keyFiles: { path: string; why: string }[];
  manifests: Manifest[];
  compose: ComposeService[];
  stack: StackItem[];
  routes: Route[];
  dataModel: DataModel;
  env: EnvVar[];
  security: { findings: Finding[]; good: Good[] };
  architecture: Graph;
  /** Which folders import which (missing in facts saved before Dec 27). */
  modules?: ModuleMap;
  commits: { sha: string; message: string; date: string }[];
  readme: string;
  tree: string[]; // capped list of paths, used for the file browser and to validate AI file references
};

const DIR_ROLES: [RegExp, string][] = [
  [/^(src|lib|pkg|internal)$/, "Main source code"], [/^app$/, "App code (routes/pages in Next.js; the app package elsewhere)"],
  [/^pages$/, "Page routes"], [/^(components?|ui|widgets?)$/, "Reusable UI components"], [/^(api|routes?|controllers?|handlers?|endpoints)$/, "HTTP endpoints"],
  [/^(models?|entities|schemas?|db|database|prisma|migrations?|alembic)$/, "Data model & database"], [/^(services?|core|domain|usecases?)$/, "Business logic"],
  [/^(utils?|helpers?|common|shared)$/, "Shared helpers"], [/^(hooks|store|stores|state|context)$/, "Frontend state"], [/^(public|static|assets|media)$/, "Static files (images, fonts)"],
  [/^(styles?|css|theme)$/, "Styling"], [/^(tests?|__tests__|spec|e2e)$/, "Automated tests"], [/^(docs?|documentation)$/, "Documentation"],
  [/^(scripts?|bin|tools)$/, "Developer scripts"], [/^\.github$/, "GitHub config & CI workflows"], [/^(config|configs|settings)$/, "Configuration"],
  [/^(notebooks?)$/, "Jupyter notebooks (experiments)"], [/^(data|datasets?)$/, "Data files"], [/^(android|ios|macos|windows|linux|web)$/, "Platform-specific app shell"],
  [/^(docker|deploy|infra|k8s|terraform|helm)$/, "Deployment & infrastructure"], [/^(server|backend)$/, "Backend server"], [/^(client|frontend|web)$/, "Frontend app"],
  [/^(include|inc)$/, "Public headers"], [/^(third[_-]?party|external|extern|vendor|deps)$/, "Other projects' code, copied in"], [/^fuzz$/, "Fuzz tests (random input)"],
  [/^(bench|benches|benchmarks?)$/, "Speed measurements"], [/^cmake$/, "Build configuration"],
  [/^(bot|bots)$/, "Chat bot"], [/^(templates?|views)$/, "Server-rendered templates"], [/^(locales?|i18n|lang)$/, "Translations"],
];

function keyFileReason(path: string): string {
  const p = path.toLowerCase();
  const name = p.split("/").pop()!;
  if (name.startsWith("readme")) return "Project description";
  if (/package\.json|requirements|pyproject|go\.mod|cargo\.toml|gemfile|composer\.json|mix\.exs|pubspec\.yaml|pom\.xml|build\.gradle|pipfile|setup\.py/.test(name)) return "Dependencies & scripts";
  if (/docker|compose|vercel|netlify|fly\.toml|render\.yaml|procfile/.test(name)) return "How it's deployed / run";
  if (/\.github\/workflows/.test(p)) return "CI pipeline";
  if (/schema\.prisma|\.sql$|migrations?\/|models?(\.|\/)|entities/.test(p)) return "Data model";
  if (/\.(jsx|tsx|vue|svelte)$/.test(name) && /routes?\/|pages?\/|views?\//.test(p)) return "Page";
  if (/routes?|router|controllers?|api\/|handlers?|urls\.py|endpoints/.test(p)) return "HTTP endpoints";
  if (/(^|\/)(app|main|server|index|manage|wsgi|asgi|bot|__main__)\.\w+$/.test(p)) return "Entry point";
  if (/middleware|proxy|auth|security/.test(p)) return "Request handling / auth";
  if (/config|settings|tsconfig/.test(p)) return "Configuration";
  if (/\.env\./.test(p)) return "Configuration variables";
  if (/page\.|layout\./.test(p)) return "Page / layout";
  return "Core code";
}

/** Folders that show, test or document a project: their dependencies aren't what the project itself is built on. */
const SIDE = /(^|\/)(examples?|samples?|demos?|docs?|dev-docs|documentation|tests?|__tests__|e2e|fixtures?|playground|benchmarks?|fuzz|templates?)\//i;
/** A package built with one of these, below the root, is the project's documentation site. */
const DOC_SITES = ["@astrojs/starlight", "@docusaurus/core", "nextra", "vitepress", "vuepress"];
const isSide = (m: Manifest) => SIDE.test(m.path) || (m.path.includes("/") && DOC_SITES.some((d) => m.deps.includes(d) || m.devDeps.includes(d)));
/** Side folders may still add how the project is tested and built, but not what it is. */
const SIDE_OK = new Set<Category>(["Testing", "Build & tooling"]);
/** A server framework that is only a dev dependency serves tests or local tooling, not the app. */
const DEV_SERVERS = new Set(["express", "fastify", "koa", "hono", "@nestjs/core"]);

/** Python imports name most packages directly; these are the common ones that don't. */
const PY_IMPORTS: Record<string, string> = { sklearn: "scikit-learn", bs4: "beautifulsoup4", dotenv: "python-dotenv", jwt: "pyjwt", telegram: "python-telegram-bot" };

/** Small Python projects often have no requirements file at all; then the imports say what they use. */
function importedPython(files: Record<string, string>): Manifest[] {
  return Object.entries(files).filter(([p]) => p.endsWith(".py")).map(([path, text]) => ({
    path, ecosystem: "py" as const, devDeps: [], scripts: {},
    deps: [...new Set([...text.matchAll(/^[ \t]*(?:import|from)[ \t]+([a-zA-Z_]\w*)/gm)].map((m) => normaliseDep(PY_IMPORTS[m[1]] ?? m[1])))],
  }));
}

/** The stack, plus how many of the project's own manifests name each technology (used to tell its main framework). */
export function projectStack(manifests: Manifest[], tree: string[], files: Record<string, string>): { stack: StackItem[]; weight: Map<string, number> } {
  const known = manifests.some((m) => m.ecosystem === "py") ? manifests : [...manifests, ...importedPython(files)];
  const inside = known.filter((m) => !isSide(m));
  const own = (inside.length ? inside : known) // a repo that is all examples is about its examples
    .map((m) => (m.ecosystem === "npm" ? { ...m, devDeps: m.devDeps.filter((d) => !DEV_SERVERS.has(d)) } : m));
  const weight = new Map<string, number>();
  const stack = detectStack(own, tree, weight);
  const side = detectStack(known, []).filter((s) => SIDE_OK.has(s.category) && !stack.some((x) => x.id === s.id));
  return { stack: [...stack, ...side], weight };
}

function detectStack(manifests: Manifest[], tree: string[], weight?: Map<string, number>): StackItem[] {
  const byEco = new Map<string, Map<string, string[]>>();
  for (const m of manifests) {
    const eco = byEco.get(m.ecosystem) ?? new Map<string, string[]>();
    for (const d of [...m.deps, ...m.devDeps]) eco.set(normaliseDep(d), [...(eco.get(normaliseDep(d)) ?? []), m.path]);
    byEco.set(m.ecosystem, eco);
  }
  const out: StackItem[] = [];
  for (const t of CATALOG) {
    const evidence = new Set<string>();
    for (const [eco, names] of Object.entries(t.match)) {
      const found = byEco.get(eco);
      if (!found) continue;
      for (const n of names ?? []) for (const f of found.get(normaliseDep(n)) ?? []) evidence.add(f);
    }
    weight?.set(t.id, evidence.size);
    if (evidence.size) out.push({ id: t.id, name: t.name, category: t.category, what: t.what, evidence: [...evidence].slice(0, 3) });
  }
  const has = (re: RegExp) => tree.find((p) => re.test(p));
  const extra = (id: string, name: string, category: Category, what: string, file?: string) => {
    if (file && !out.some((s) => s.id === id)) out.push({ id, name, category, what, evidence: [file] });
  };
  extra("docker", "Docker", "Cloud & storage", "Packages the app and everything it needs into a container image that runs the same everywhere.", has(/(^|\/)Dockerfile$|(^|\/)(docker-)?compose\.ya?ml$/));
  extra("gha", "GitHub Actions", "Build & tooling", "Runs automated jobs (tests, builds, deploys) on GitHub whenever code changes.", has(/^\.github\/workflows\/.+\.ya?ml$/));
  extra("vercel", "Vercel", "Cloud & storage", "A hosting platform for frontend and serverless apps, made by the creators of Next.js.", has(/(^|\/)vercel\.json$/));
  extra("jupyter", "Jupyter notebooks", "AI / ML", "Interactive documents mixing code, output and notes, used for experiments and analysis.", has(/\.ipynb$/));
  extra("n8n", "n8n workflows", "Messaging & queues", "A visual workflow-automation tool; workflows are stored as JSON.", has(/n8n.*\.json$/));
  extra("apps-script", "Google Apps Script", "Cloud & storage", "JavaScript that runs inside Google's servers with access to Sheets, Gmail and Calendar.", has(/\.gs$/));
  return out;
}

export function buildArchitecture(stack: StackItem[], routes: Route[], compose: ComposeService[], langs: string[], weight: Map<string, number>): Graph {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const ids = new Set(stack.map((s) => s.id));
  const by = (cat: Category) => stack.filter((s) => s.category === cat);
  const add = (n: GraphNode) => { if (!nodes.some((x) => x.id === n.id)) nodes.push(n); return n.id; };
  const link = (from: string, to: string, label?: string) => {
    if (from !== to && !edges.some((e) => e.from === from && e.to === to)) edges.push({ from, to, label });
  };

  const frontends = [...by("Frontend framework"), ...by("Mobile / desktop")].filter((s) => !["react-router", "vite"].includes(s.id));
  // in a repo with several, the one most of its packages use (sort is stable, so ties keep the catalog's order)
  const mainFront = frontends.filter((s) => ["nextjs", "nuxt", "svelte", "angular", "astro", "flutter", "react-native", "expo", "electron", "tauri"].includes(s.id))
    .sort((a, b) => (weight.get(b.id) ?? 0) - (weight.get(a.id) ?? 0))[0]
    ?? frontends.find((s) => s.id !== "react") ?? frontends[0];
  const backends = by("Backend framework").filter((s) => s.id !== "uvicorn");
  const apiRoutes = routes.filter((r) => r.kind === "api" && r.method !== "BOT");
  // endpoints in a server language, but no framework we know by name (a router of its own, or a less common one)
  const SERVER_LANGS: Record<string, string> = { go: "Go", py: "Python", rb: "Ruby", php: "PHP", java: "Java", kt: "Kotlin", cs: "C#", ex: "Elixir", rs: "Rust" };
  const serverLang = SERVER_LANGS[apiRoutes.find((r) => SERVER_LANGS[r.file.split(".").pop()!])?.file.split(".").pop() ?? ""];
  const bots = by("Bots & messaging APIs").filter((s) => ["telegram", "discord"].includes(s.id));

  const user = add({ id: "user", label: "User", kind: "user" });
  let client: string | null = null;
  let server: string | null = null;

  if (mainFront) {
    const mobile = mainFront.category === "Mobile / desktop";
    client = add({ id: "client", label: `${mobile ? "App" : "Web app"} (${mainFront.name})`, kind: "client", detail: mainFront.what });
    link(user, client, mobile ? "uses the app" : "opens in browser");
  }
  if (backends.length) {
    server = add({ id: "server", label: `API server (${backends.map((b) => b.name).join(" + ")})`, kind: "server", detail: backends[0].what });
  } else if (ids.has("nextjs") && apiRoutes.length) {
    server = add({ id: "server", label: "Next.js server (API routes)", kind: "server", detail: "API routes run on the server side of the Next.js app." });
  } else if (serverLang) {
    server = add({ id: "server", label: `API server (${serverLang})`, kind: "server", detail: `Endpoints found in the ${serverLang} code; the framework isn't one Blueprint knows.` });
  } else if ((ids.has("supabase") || ids.has("firebase")) && client) {
    server = null; // backend-as-a-service: the client talks to it directly
  }
  if (client && server) {
    const style = ids.has("graphql") ? "GraphQL" : ids.has("trpc") ? "tRPC" : ids.has("grpc") ? "gRPC" : "HTTP / JSON";
    link(client, server, style);
  } else if (server && !client) {
    link(user, server, "HTTP requests");
  }
  for (const b of bots) {
    const bot = add({ id: `bot-${b.id}`, label: `${b.name.split(" ")[0]} bot`, kind: "bot", detail: b.what });
    link(user, bot, "chats");
    if (!server) server = bot;
  }
  if (!client && !server) {
    const lang = langs[0];
    const [label, verb] = !lang ? ["Files (no code found)", "reads"] : /^(CSS|SCSS|Sass|Less|Stylus)$/.test(lang) ? [`Stylesheets (${lang})`, "adds to a page"]
      : lang === "HTML" ? ["Web page (HTML)", "opens in browser"] : [`${lang} program / library`, "runs or imports"];
    server = add({ id: "program", label, kind: "program" });
    link(user, server, verb);
  }
  const core = server ?? client!;

  const orm = by("ORM / database access")[0];
  for (const d of by("Database")) {
    const kind: NodeKind = d.id === "redis" ? "cache" : "database";
    const id = add({ id: `db-${d.id}`, label: d.name, kind, detail: d.what });
    const from = (d.id === "supabase" || d.id === "firebase") && client && !backends.length ? client : core;
    link(from, id, kind === "cache" ? "cache / sessions" : orm ? `via ${orm.name}` : "reads & writes");
  }
  if (!by("Database").length && orm) {
    const id = add({ id: "db", label: "Database", kind: "database", detail: `Accessed through ${orm.name}.` });
    link(core, id, `via ${orm.name}`);
  }
  const queue = by("Messaging & queues").find((s) => s.id !== "n8n");
  if (queue) {
    const q = add({ id: "queue", label: queue.name, kind: "queue", detail: queue.what });
    const w = add({ id: "worker", label: "Background worker", kind: "worker" });
    link(core, q, "enqueue jobs");
    link(q, w, "processes");
  }
  for (const s of [...by("AI / ML").filter((x) => ["anthropic", "openai", "groq", "langchain", "aisdk", "vectordb"].includes(x.id)),
    ...by("Payments"), ...by("Cloud & storage").filter((x) => ["s3", "cloudinary", "resend"].includes(x.id)),
    ...by("Bots & messaging APIs").filter((x) => x.id === "twilio"), ...by("Realtime"),
    ...stack.filter((x) => x.id === "telegram-client")]) {
    const kind: NodeKind = s.category === "AI / ML" ? "ai" : s.id === "s3" || s.id === "cloudinary" ? "storage" : "external";
    const id = add({ id: `ext-${s.id}`, label: s.name, kind, detail: s.what });
    link(core, id, s.category === "Realtime" ? "pushes updates" : s.id === "telegram-client" ? "reads messages" : "API calls");
  }
  // docker compose services that aren't represented yet
  for (const svc of compose) {
    const img = (svc.image ?? "").toLowerCase();
    const known = nodes.some((n) => (img && n.label.toLowerCase().includes(img.split(":")[0].split("/").pop()!)) || n.label.toLowerCase().includes(svc.name.toLowerCase()));
    if (known || svc.build) continue;
    const kind: NodeKind = /postgres|mysql|mongo|mariadb/.test(img) ? "database" : /redis/.test(img) ? "cache" : /rabbit|kafka/.test(img) ? "queue" : "external";
    const id = add({ id: `svc-${svc.name}`.replace(/[^\w-]/g, ""), label: `${svc.name}${svc.image ? ` (${svc.image.split(":")[0]})` : ""}`, kind });
    link(core, id);
  }
  return { nodes: nodes.slice(0, 18), edges: edges.slice(0, 30) };
}

/** For a big repo: its largest parts, and how much of each was read. */
function coverage(paths: string[], read: string[]): { area: string; files: number; read: number }[] {
  const all = new Map<string, number>(), got = new Map<string, number>();
  for (const p of paths) all.set(areaOf(p), (all.get(areaOf(p)) ?? 0) + 1);
  for (const p of read) got.set(areaOf(p), (got.get(areaOf(p)) ?? 0) + 1);
  return [...all.entries()].filter(([a]) => a !== "(root)").sort((a, b) => b[1] - a[1]).slice(0, 8)
    .map(([area, files]) => ({ area, files, read: got.get(area) ?? 0 }));
}

export function buildFacts(s: Snapshot): Facts {
  const paths = s.tree.map((t) => t.path);
  const manifests = Object.entries(s.files).map(([p, t]) => parseManifest(p, t)).filter((m): m is Manifest => !!m && !/node_modules\//.test(m.path));
  const compose = Object.entries(s.files).filter(([p]) => /(^|\/)(docker-)?compose\.ya?ml$/.test(p)).flatMap(([, t]) => parseCompose(t));
  const { stack, weight } = projectStack(manifests, paths, s.files);
  const totalBytes = Object.values(s.languages).reduce((a, b) => a + b, 0) || 1;
  const languages = Object.entries(s.languages).sort((a, b) => b[1] - a[1]).slice(0, 8)
    .map(([name, b]) => ({ name, pct: Math.round((b / totalBytes) * 1000) / 10 }));
  const routes = findRoutes(paths, s.files);
  const deps = new Set(manifests.flatMap((m) => [...m.deps, ...m.devDeps].map(normaliseDep)));

  const dirCount = new Map<string, number>();
  for (const p of paths) {
    const top = p.includes("/") ? p.split("/")[0] : "(root files)";
    dirCount.set(top, (dirCount.get(top) ?? 0) + 1);
  }
  const dirs = [...dirCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([path, files]) => ({
    path, files, role: path === "(root files)" ? "Config, docs and entry files" : DIR_ROLES.find(([re]) => re.test(path.toLowerCase()))?.[1] ?? "",
  }));
  const keyFiles = Object.keys(s.files).sort((a, b) => fileScore(b) - fileScore(a)).slice(0, 18).map((p) => ({ path: p, why: keyFileReason(p) }));
  const readmePath = Object.keys(s.files).find((p) => /^readme(\.\w+)?$/i.test(p));

  return {
    repo: s.meta,
    languages,
    totals: { files: paths.length, readFiles: Object.keys(s.files).length, truncated: s.truncated, areas: coverage(paths, Object.keys(s.files)) },
    dirs, keyFiles, manifests: manifests.slice(0, 12), compose, stack, routes,
    dataModel: extractDataModel(s.files),
    env: findEnvVars(s.files),
    security: securityScan(paths, s.files, deps),
    architecture: buildArchitecture(stack, routes, compose, languages.map((l) => l.name), weight),
    modules: moduleMap(s.files, paths),
    commits: s.commits,
    readme: readmePath ? s.files[readmePath].slice(0, 6000) : "",
    tree: paths.slice(0, 4000),
  };
}
