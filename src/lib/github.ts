/**
 * Reading a public GitHub repository, safely.
 *
 * Security notes (these are also what Blueprint teaches):
 * - We never fetch a URL the visitor typed. We parse it into an owner and a repo name, check both
 *   against GitHub's own naming rules, and only ever call two fixed hosts: api.github.com and
 *   raw.githubusercontent.com. That rules out server-side request forgery (SSRF).
 * - If the server has a GITHUB_TOKEN, that token might be able to see private repos. With the server
 *   token we refuse any repo that GitHub marks private, so a visitor can never read the token owner's
 *   private code. Private repos are read only with the signed-in visitor's own GitHub App user token,
 *   which GitHub limits to repos that person can access AND the owner installed Blueprint on.
 * - Every download has a size cap, so a huge repo cannot exhaust memory.
 */

export class RepoError extends Error {
  code?: string;
  constructor(message: string, public status = 400) {
    super(message);
    if (status === 404) this.code = "not_found";
  }
}

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;

export function validName(owner: string, repo: string): boolean {
  return OWNER_RE.test(owner) && REPO_RE.test(repo) && repo !== "." && repo !== "..";
}

/** What GitHub's "Code" button copies: "git clone ...", git@github.com:owner/repo.git, "gh repo clone owner/repo". */
export function cloneToPath(text: string): string {
  return text.replace(/^(git|gh repo)\s+clone\s+/i, "").replace(/^(ssh:\/\/)?git@github\.com[:/]/i, "");
}

/** Accepts "owner/repo", clone commands, "github.com/owner/repo", full URLs (with /tree/..., .git, etc.). */
export function parseRepoInput(input: string): { owner: string; repo: string } {
  const text = cloneToPath((input || "").trim());
  if (text.length > 300) throw new RepoError("That link is too long.");
  let path = text;
  const m = text.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/(.+)$/i);
  if (m) path = m[1];
  else if (/^[a-z]+:\/\//i.test(text) || text.includes("@")) {
    throw new RepoError("Paste a github.com link, like https://github.com/owner/repo.");
  }
  const [owner, rawRepo] = path.split(/[/?#]/).filter(Boolean);
  const repo = (rawRepo || "").replace(/\.git$/i, "");
  if (!owner || !repo || !validName(owner, repo)) {
    throw new RepoError("That doesn't look like a GitHub repository (expected owner/repo).");
  }
  return { owner, repo };
}

export type TreeEntry = { path: string; size: number };

export type RepoMeta = {
  owner: string;
  name: string;
  fullName: string;
  description: string | null;
  homepage: string | null;
  stars: number;
  forks: number;
  license: string | null;
  topics: string[];
  defaultBranch: string;
  sha: string;
  sizeKB: number;
  pushedAt: string | null;
  url: string;
  private: boolean;
};

export type Snapshot = {
  meta: RepoMeta;
  languages: Record<string, number>;
  tree: TreeEntry[];
  truncated: boolean;
  files: Record<string, string>; // path -> text content (only the files we chose to read)
  commits: { sha: string; message: string; date: string }[];
};

const API = "https://api.github.com";
const RAW = "https://raw.githubusercontent.com";

function headers(token?: string): HeadersInit {
  const h: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "blueprint-repo-explainer",
  };
  const t = token ?? process.env.GITHUB_TOKEN;
  if (t) h.Authorization = `Bearer ${t}`;
  return h;
}

export async function gh<T>(path: string, token?: string): Promise<T> {
  return ghJson<T>(await ghRaw(path, token));
}

const slow = () => new RepoError("GitHub took too long to answer. Please try again in a moment.", 504);

/** The body can time out too, after the headers arrived. */
export async function ghJson<T>(res: Response): Promise<T> {
  return (await res.json().catch(() => { throw slow(); })) as T;
}

export async function ghRaw(path: string, token?: string): Promise<Response> {
  const res = await fetch(API + path, { headers: headers(token), cache: "no-store", signal: AbortSignal.timeout(15000) }).catch(() => { throw slow(); });
  if (res.status === 401 && token) throw new RepoError("Your GitHub sign-in has expired. Please sign in again.", 401);
  if (res.status === 404) throw new RepoError("Repository not found. Is it public, and is the name right?", 404);
  if (res.status === 403 || res.status === 429) {
    throw new RepoError("GitHub is rate-limiting this server right now. Try again in a few minutes.", 429);
  }
  if (!res.ok) throw new RepoError(`GitHub answered ${res.status}.`, 502);
  return res;
}

// ---- which files are worth reading ---------------------------------------------------------------

const SKIP_DIR = /(^|\/)(node_modules|vendor|dist|build|out|\.next|\.nuxt|coverage|__pycache__|\.venv|venv|env|target|\.git|\.idea|\.vscode|bower_components|Pods|\.dart_tool|\.gradle|site-packages|public\/static)(\/|$)/;
const BINARY = /\.(png|jpe?g|gif|webp|ico|svg|bmp|tiff?|pdf|zip|gz|tgz|rar|7z|jar|war|exe|dll|so|dylib|bin|wasm|mp[34]|wav|ogg|mov|avi|woff2?|ttf|otf|eot|pt|pth|onnx|h5|ckpt|safetensors|pkl|npy|npz|parquet|db|sqlite3?|lock)$/i;
const LOCKFILE = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|poetry\.lock|Pipfile\.lock|Cargo\.lock|composer\.lock|Gemfile\.lock|go\.sum|bun\.lockb?)$/;

/** Schema files of big apps run long (cal.com's schema.prisma is over 100 KB) and are the one file the data model comes from. */
const BIG_SCHEMA = /(^|\/)schema\.(prisma|ts|js)$|(^|\/)db\/(schema\.rb|structure\.sql)$/;
export const MAX_FILE_BYTES = 100_000;
export const MAX_SCHEMA_BYTES = 400_000;

export function isReadable(e: TreeEntry): boolean {
  return !SKIP_DIR.test(e.path) && !BINARY.test(e.path) && !LOCKFILE.test(e.path) && !/\.min\.(js|css)$/.test(e.path)
    && e.size > 0 && e.size <= (BIG_SCHEMA.test(e.path) ? MAX_SCHEMA_BYTES : MAX_FILE_BYTES);
}

/** Higher score = read first. Exported for tests. */
export function fileScore(path: string): number {
  const p = path.toLowerCase();
  const name = p.split("/").pop() || "";
  const depth = p.split("/").length - 1;
  let s = 0;
  if (/^readme(\.|$)/.test(name)) s += depth === 0 ? 100 : 30;
  if (/^(package\.json|requirements[\w-]*\.txt|pyproject\.toml|pipfile|go\.mod|cargo\.toml|gemfile|composer\.json|mix\.exs|pubspec\.yaml|pom\.xml|build\.gradle(\.kts)?|setup\.py|setup\.cfg)$/.test(name) || /\.csproj$/.test(name)) s += 90;
  if (/^(dockerfile|docker-compose\.ya?ml|compose\.ya?ml|vercel\.json|netlify\.toml|fly\.toml|render\.yaml|procfile|app\.json|serverless\.ya?ml)$/.test(name)) s += 70;
  if (/\.github\/workflows\//.test(p)) s += 40;
  if (/schema\.prisma$|\.sql$|(^|\/)migrations?\//.test(p)) s += 75;
  if (/(^|\/)(models?|entities|schemas?|db|database)(\.\w+$|\/)/.test(p)) s += 60;
  // Django and Entity Framework: the models are the schema; migrations are the history of how it got there
  if (name === "models.py") s += 45;
  if (/(^|\/)migrations\/(.+\/)?(\d{4}_\w+\.py|\d{14}_[\w.]+\.cs|\w+modelsnapshot\.cs)$/.test(p)) s -= 60;
  // a file named for the whole job says more than one of many in a folder named for it
  if (/^routes?\.(t|j)s$/.test(name)) s += 30;
  if (/(^|\/)(db|data|database|schema)\/(.*\/)?schema\.(t|j)s$/.test(p)) s += 30;
  if (/\.down\.sql$|(^|\/)down\.sql$/.test(p)) s -= 150; // undoes the migration beside it
  if (/(^|\/)(drizzle|typeorm|sequelize|mongoose|knexfile)/.test(p)) s += 55;
  if (/(^|\/)(routes?|router|controllers?|api\d*|handlers?|views|endpoints|urls)(\.\w+$|\/)/.test(p)) s += 55;
  if (/(^|\/)(app|main|server|index|manage|wsgi|asgi|cli|__main__|bot)\.(py|ts|js|go|rs|mjs|cjs|jsx|tsx)$/.test(p)) s += 50;
  // frontend route files: app.routes.ts, profile.routes.ts, app-routing.module.ts, router/index.js
  if (/[.-]routes?\.(t|j)sx?$|-routing\.module\.ts$|^(routing|routes?\.config)\.(t|j)sx?$/.test(name) || /(^|\/)router\/index\.(t|j)s$/.test(p)) s += 55;
  if (/(^|\/)(middleware|proxy|auth|security|config|settings)\.\w+$/.test(p)) s += 50;
  // Java, Kotlin, C#, PHP and Ruby name files after what they hold: ArticlesController.cs, ArticleApi.java, AppDbContext.cs
  if (/(controller|api|resource|endpoints?)\.(java|kt|cs|php|rb)$/.test(name)) s += 55;
  if (/(dbcontext|context)\.cs$|(^|\/)(domain|entity)\//.test(p)) s += 50;
  if (/^(program|startup)\.cs$|^application(-\w+)?\.(properties|ya?ml)$|^(application|\w+application)\.(java|kt)$/.test(name)) s += 50;
  if (/(^|\/)app\/.*(page|layout|route)\.(t|j)sx?$/.test(p)) s += 45;
  if (/(^|\/)pages\/.*\.(t|j)sx?$/.test(p)) s += 35;
  if (/(^|\/)(next|vite|nuxt|svelte|astro|tailwind|webpack|tsconfig|angular)\.?config\.\w+$|tsconfig\.json$/.test(p)) s += 30;
  if (/(^|\/)\.env(\.[\w.-]+)?$|(^|\/)env\.example$/.test(p)) s += 45; // committed .env files are read so the scanner can judge them
  if (/(^|\/)(services?|lib|utils?|core|store|stores|hooks|context)(\/|\.)/.test(p)) s += 20;
  if (/(^|\/)(components?|screens?|widgets?)\//.test(p)) s += 15;
  // C, C++ and Rust name files after what they do (aead.cpp, kdf.rs), so the names above rarely match them
  if (/\.(c|h|cc|cpp|cxx|hh|hpp|hxx|rs)$/.test(name)) s += 25;
  if (/^api\.(h|hh|hpp|hxx)$/.test(name)) s -= 55; // a C header listing functions, not a web API
  // someone else's library copied into the repo
  if (/(^|\/)(third[_-]?party|external|extern|deps)\//.test(p)) s -= 50;
  if (/(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\./.test(p)) s -= 35;
  // examples, demos and docs show how to use a project, not how it's built
  if (/(^|\/)(examples?|samples?|demos?|e2e|fixtures?|docs?|dev-docs|documentation|playground|benchmarks?)\//.test(p)) s -= 35;
  // generated code (API clients, protobuf output) is long and says little about how the project was designed
  if (/\.gen\.|\.generated\.|_pb2\.py$|\.pb\.go$|(^|\/)(generated|__generated__|gen)\/|(^|\/)client\/(core|sdk)\//.test(p)) s -= 45;
  if (/\.(md|txt|rst)$/.test(name) && !/^readme/.test(name)) s -= 10;
  if (/\.(json|ya?ml|toml)$/.test(name) && s < 20) s -= 5;
  if (/\.(ipynb|csv|tsv|xml|log|map)$/.test(name)) s -= 40;
  s -= depth * 3;
  return s;
}

const MAX_FILES = 150;
const MAX_BYTES = 1_500_000;
const MAX_ANCHORS = 40;
const MAX_TABLE_FILES = 90;
const MAX_NESTED_MIGRATIONS = 20;
const MAX_SAME_NAME = 3;

/**
 * Files that say how a project is built, wherever the scores of its ordinary files go: manifests, schemas,
 * route maps, compose files, the README. In a big repo, a hundred controllers can each outscore the Gemfile,
 * so these are taken first (shallowest first, so the root and each workspace package come before deep copies).
 */
function isAnchor(path: string): boolean {
  const p = path.toLowerCase();
  const name = p.split("/").pop() || "";
  const depth = p.split("/").length - 1;
  if (ASIDE.test(path)) return false; // a test fixture's package.json says nothing about the project
  if (depth === 0 && /^readme(\.|$)/.test(name)) return true;
  if (/^(package\.json|requirements\.txt|pyproject\.toml|pipfile|go\.mod|cargo\.toml|gemfile|composer\.json|mix\.exs|pubspec\.yaml|pom\.xml|build\.gradle(\.kts)?|setup\.py)$/.test(name) || /\.csproj$/.test(name)) return depth <= 3;
  if (/^(pnpm-workspace\.yaml|turbo\.json|nx\.json|lerna\.json)$/.test(name)) return depth === 0;
  if (/^(docker-compose\.ya?ml|compose\.ya?ml|vercel\.json|fly\.toml|render\.yaml|procfile)$/.test(name)) return depth <= 2;
  if (/(^|\/)schema\.prisma$|(^|\/)db\/schema\.rb$|(^|\/)config\/routes\.rb$|(^|\/)routes\/(web|api)\.php$/.test(p)) return true;
  if (/dbcontext\.cs$/.test(name)) return true; // Entity Framework's list of tables
  if (/^(urls|settings)\.py$/.test(name)) return depth <= 2;
  if (/^tsconfig\.json$/.test(name)) return depth <= 2;
  return false;
}

/**
 * Route maps: the files that say which URLs an app serves and where each group of them is mounted. A big app
 * keeps them deep down, behind hundreds of model files that score as well, so a few are always read.
 */
const ROUTE_MAP = /(^|\/)(routes?|router)\.(t|j)s$|(^|\/)(web|http)\/(.*\/)?(app|backend)\.(t|j)s$|(^|\/)(api|routes?|router|web)\.go$|(^|\/)(db|data|database|schema)\/(.*\/)?schema\.(t|j)s$/i;
const MAX_ROUTE_MAPS = 24;

/** The part of the repo a file belongs to: the package in a monorepo (packages/x), else the top folder. */
export function areaOf(path: string): string {
  const parts = path.split("/");
  if (parts.length === 1) return "(root)";
  if (/^(packages|apps|libs|services|modules|extensions|plugins|crates|projects)$/.test(parts[0]) && parts.length > 2) return parts.slice(0, 2).join("/");
  return parts[0];
}

/**
 * Picks what to read: the anchors, then the best-scoring files, with no one part of the repo taking more than
 * about a third of the places, so a monorepo's app isn't crowded out by eighty plugins. Places left over once
 * every part has had its share go back to the best scores.
 */
/** Tests, examples, docs and CI: useful context in small doses, never the bulk of what's read. */
const ASIDE = /(^|\/)(tests?|__tests__|spec|examples?|samples?|demos?|e2e|fixtures?|docs?|dev-docs|documentation|playground|benchmarks?)\/|\.(test|spec)\.|(^|\/)\.github\//;
const MAX_ASIDE = 12;

export function chooseFiles(tree: TreeEntry[]): string[] {
  const readable = tree.filter(isReadable);
  const picked: string[] = [];
  const taken = new Set<string>();
  let bytes = 0;
  let aside = 0;
  const take = (e: TreeEntry) => {
    if (taken.has(e.path) || picked.length >= MAX_FILES || bytes + e.size > MAX_BYTES) return false;
    const isAside = ASIDE.test(e.path) && !isAnchor(e.path);
    if (isAside && aside >= MAX_ASIDE) return false;
    picked.push(e.path); taken.add(e.path); bytes += e.size;
    if (isAside) aside++;
    return true;
  };
  const depth = (p: string) => p.split("/").length;
  const anchorsPerGroup = new Map<string, number>();
  for (const e of readable.filter((x) => isAnchor(x.path)).sort((a, b) => depth(a.path) - depth(b.path) || fileScore(b.path) - fileScore(a.path) || a.path.localeCompare(b.path))) {
    if (picked.length >= MAX_ANCHORS) break;
    const g = e.path.split("/")[0];
    if (e.path.includes("/") && (anchorsPerGroup.get(g) ?? 0) >= 12) continue; // a hundred extension manifests aren't a hundred anchors
    if (take(e)) anchorsPerGroup.set(g, (anchorsPerGroup.get(g) ?? 0) + 1);
  }

  const maps = readable.filter((e) => !taken.has(e.path) && ROUTE_MAP.test(e.path) && !ASIDE.test(e.path))
    .sort((a, b) => fileScore(b.path) - fileScore(a.path) || a.path.localeCompare(b.path)).slice(0, MAX_ROUTE_MAPS);
  for (const e of maps) take(e);
  // a map's own folder, app.js beside routes.js, usually says how it's mounted; and in Go, api4/api.go sits among
  // the files that add its routes, where a longer file declares more of them
  const mapDirs = new Set(maps.map((e) => e.path.slice(0, e.path.lastIndexOf("/") + 1)));
  for (const e of readable) if (/(^|\/)(app|index)\.(t|j)s$/.test(e.path) && mapDirs.has(e.path.slice(0, e.path.lastIndexOf("/") + 1)) && /(^|\/)(web|http|api|server|routes?)\//.test(e.path)) take(e);
  const score = (e: TreeEntry) => fileScore(e.path) + (/(^|\/)api\d*\/[^/]+\.go$/.test(e.path) && !/_test\.go$/.test(e.path) && mapDirs.has(e.path.slice(0, e.path.lastIndexOf("/") + 1)) ? 60 + Math.min(9, e.size / 10_000) : 0);

  // the classes next to an Entity Framework DbContext are its tables: read them before other folders called Entities
  const efDirs = picked.filter((p) => /dbcontext\.cs$/i.test(p)).map((p) => p.slice(0, p.lastIndexOf("/") + 1));
  // (small files, one per table, so they come on top of the usual number instead of crowding out the rest)
  const tables = readable.filter((e) => !taken.has(e.path) && e.size <= 20_000 && /(^|\/)(entities|models|domain)\/.*\.cs$/i.test(e.path) && efDirs.some((d) => e.path.startsWith(d)))
    .sort((a, b) => depth(a.path) - depth(b.path) || a.path.localeCompare(b.path)).slice(0, MAX_TABLE_FILES);
  for (const e of tables) if (bytes + e.size <= MAX_BYTES) { taken.add(e.path); bytes += e.size; }
  const ranked = readable.filter((e) => !taken.has(e.path)).sort((a, b) => score(b) - score(a) || a.path.localeCompare(b.path));
  // each part of the repo gets at most 30% of the places, and each top folder (all of packages/, all of
  // extensions/) at most 45%, so neither one big package nor a hundred small plugins crowd out the rest
  const quota = Math.max(12, Math.ceil(MAX_FILES * 0.3));
  const groupQuota = Math.max(20, Math.ceil(MAX_FILES * 0.45));
  // and inside a plain top folder like Rails' app/, one subfolder (app/controllers) at most 25%, leaving room
  // for app/models; a monorepo package (apps/web) is one app and is not split
  const subQuota = Math.max(8, Math.ceil(MAX_FILES * 0.25));
  const subOf = (p: string) => { const a = areaOf(p); const rest = p.slice(a.length + 1).split("/"); return rest.length > 1 ? `${a}/${rest[0]}` : a; };
  const perArea = new Map<string, number>(), perGroup = new Map<string, number>(), perSub = new Map<string, number>();
  const count = (p: string) => {
    perArea.set(areaOf(p), (perArea.get(areaOf(p)) ?? 0) + 1);
    perSub.set(subOf(p), (perSub.get(subOf(p)) ?? 0) + 1);
    const g = p.includes("/") ? p.split("/")[0] : "(root)";
    perGroup.set(g, (perGroup.get(g) ?? 0) + 1);
  };
  // migrations that share a part of the repo with other code (server/channels/db/migrations) leave room for it
  let nestedMigrations = 0;
  const isNestedMigration = (p: string) => /\/migrations?\//.test(p.slice(subOf(p).length)) && !/migrations?$/.test(subOf(p));
  picked.forEach(count);
  // a C library can hold a hundred variants of one algorithm, each with its own params.h: a few show the pattern
  const copies = new Map<string, number>();
  for (const e of ranked) {
    if (picked.length >= MAX_FILES) break;
    if (fileScore(e.path) < 0 && picked.length >= 40) break;
    const g = e.path.includes("/") ? e.path.split("/")[0] : "(root)";
    if ((perArea.get(areaOf(e.path)) ?? 0) >= quota || (perGroup.get(g) ?? 0) >= groupQuota || (!areaOf(e.path).includes("/") && (perSub.get(subOf(e.path)) ?? 0) >= subQuota)) continue;
    const cName = /\.(c|h|cc|cpp|cxx|hh|hpp|hxx)$/i.test(e.path) ? e.path.slice(e.path.lastIndexOf("/") + 1) : "";
    if (cName && (copies.get(cName) ?? 0) >= MAX_SAME_NAME) continue;
    const nested = isNestedMigration(e.path);
    if (nested && nestedMigrations >= MAX_NESTED_MIGRATIONS) continue;
    if (take(e)) { count(e.path); if (nested) nestedMigrations++; if (cName) copies.set(cName, (copies.get(cName) ?? 0) + 1); }
  }
  for (const e of ranked) {
    if (picked.length >= MAX_FILES) break;
    if (fileScore(e.path) < 0) break;
    take(e);
  }
  for (const e of tables) if (taken.has(e.path)) picked.push(e.path);
  return picked;
}

function rawUrl(owner: string, repo: string, sha: string, path: string) {
  return `${RAW}/${owner}/${repo}/${sha}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

const FILE_TIMEOUT_MS = 8_000;
const READ_BUDGET_MS = 35_000; // the analyze route may run 60 seconds in all

/**
 * Downloads the chosen files. One that fails is tried once more. If too many are still missing we stop with
 * an error: a report built on half the files would state wrong facts ("no database") as if they were true.
 */
export async function readFiles(meta: RepoMeta, paths: string[], token?: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const deadline = Date.now() + READ_BUDGET_MS;
  let queue = paths;
  let failed: string[] = [];
  let i = 0;
  async function worker() {
    while (i < queue.length) {
      const path = queue[i++];
      const left = deadline - Date.now();
      if (left <= 0) { failed.push(path); continue; }
      const signal = AbortSignal.timeout(Math.min(FILE_TIMEOUT_MS, left));
      try {
        // Private files come through the API with the visitor's token; public ones from the raw host.
        const res = token
          ? await fetch(`${API}/repos/${meta.owner}/${meta.name}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${meta.sha}`, {
            headers: { ...headers(token), Accept: "application/vnd.github.raw" }, cache: "no-store", signal,
          })
          : await fetch(rawUrl(meta.owner, meta.name, meta.sha, path), { cache: "no-store", signal });
        if (!res.ok) { if (res.status !== 404) failed.push(path); continue; }
        const text = await res.text();
        if (text.length <= (BIG_SCHEMA.test(path) ? MAX_SCHEMA_BYTES : 150_000) && !text.includes("\u0000")) out[path] = text;
      } catch {
        failed.push(path);
      }
    }
  }
  await Promise.all(Array.from({ length: 16 }, worker));
  if (failed.length) {
    queue = failed; failed = []; i = 0;
    await Promise.all(Array.from({ length: 16 }, worker));
  }
  // one or two unreadable files should not fail the whole analysis
  if (failed.length > Math.max(2, paths.length * 0.1)) {
    throw new RepoError("GitHub didn't send all of this repository's files just now. Please try again in a moment.", 502);
  }
  return out;
}

type GhRepo = {
  private: boolean; full_name: string; name: string; owner: { login: string }; description: string | null;
  homepage: string | null; stargazers_count: number; forks_count: number; license: { spdx_id?: string; name?: string } | null;
  topics?: string[]; default_branch: string; size: number; pushed_at: string | null; html_url: string;
};

/**
 * `userToken` is the signed-in visitor's GitHub App token. Without it, only public repos are allowed.
 */
export async function fetchSnapshot(owner: string, repo: string, userToken?: string): Promise<Snapshot> {
  if (!validName(owner, repo)) throw new RepoError("Invalid repository name.");
  const t = userToken;
  const r = await gh<GhRepo>(`/repos/${owner}/${repo}`, t);
  if (r.private && !t) throw new RepoError("Repository not found. Is it public, and is the name right?", 404);
  const branch = await gh<{ commit: { sha: string } }>(`/repos/${owner}/${repo}/branches/${encodeURIComponent(r.default_branch)}`, t);
  const meta: RepoMeta = {
    owner: r.owner.login, name: r.name, fullName: r.full_name, description: r.description,
    homepage: r.homepage && /^https?:\/\//.test(r.homepage) ? r.homepage : null,
    stars: r.stargazers_count, forks: r.forks_count,
    license: r.license?.spdx_id && r.license.spdx_id !== "NOASSERTION" ? r.license.spdx_id : r.license?.name ?? null,
    topics: (r.topics || []).slice(0, 20), defaultBranch: r.default_branch, sha: branch.commit.sha,
    sizeKB: r.size, pushedAt: r.pushed_at, url: r.html_url, private: r.private,
  };
  const [languages, treeRes, commits] = await Promise.all([
    gh<Record<string, number>>(`/repos/${owner}/${repo}/languages`, t),
    gh<{ tree: { path: string; type: string; size?: number }[]; truncated: boolean }>(
      `/repos/${owner}/${repo}/git/trees/${meta.sha}?recursive=1`, t),
    gh<{ sha: string; commit: { message: string; author: { date: string } | null } }[]>(
      `/repos/${owner}/${repo}/commits?per_page=40&sha=${meta.sha}`, t).catch(() => []),
  ]);
  const tree = treeRes.tree.filter((t) => t.type === "blob").slice(0, 50_000)
    .map((t) => ({ path: t.path, size: t.size ?? 0 }));
  const files = await readFiles(meta, chooseFiles(tree), r.private ? t : undefined);
  return {
    meta, languages, tree, truncated: treeRes.truncated, files,
    commits: commits.map((c) => ({
      sha: c.sha.slice(0, 7), message: c.commit.message.split("\n").slice(0, 6).join("\n").slice(0, 400),
      date: c.commit.author?.date ?? "",
    })),
  };
}
