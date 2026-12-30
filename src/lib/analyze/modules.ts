/**
 * The module map: which parts of the code import which, read from the import statements of the files
 * that were downloaded. Files are grouped into modules (folders), and an arrow from A to B means code in
 * A imports code in B. Covers JavaScript/TypeScript (relative imports, tsconfig path aliases like "@/",
 * and workspace packages in a monorepo), Python (absolute and relative), Go (packages under the module
 * path in go.mod), Java and Kotlin (imports of the project's own packages), PHP (`use` through
 * composer's PSR-4 map), C# (`using` of the project's own namespaces) and Ruby, which has no imports in
 * Rails: there a file depends on another when it names a class or module only that file defines. Also C and
 * C++ (#include of the project's own headers) and Rust (`use` within a crate and between a workspace's crates).
 */

export type ModuleKind = "client" | "server" | "data" | "worker" | "program";
export type ModuleNode = { id: string; files: number; kind: ModuleKind; role: string };
export type ModuleEdge = { from: string; to: string; imports: number };
export type ModuleMap = { nodes: ModuleNode[]; edges: ModuleEdge[]; imports: number };

const CODE = /\.(m?[jt]sx?|cjs|vue|svelte|py|go|rb|java|kt|php|cs|c|h|cc|cpp|cxx|hh|hpp|hxx|rs)$/;
const C_FILE = /\.(c|h|cc|cpp|cxx|hh|hpp|hxx)$/;
const SKIP = /(^|\/)(node_modules|vendor|dist|build|\.next|__pycache__|tests?|__tests__|spec|e2e|fixtures?|__mocks__|migrations?|migrate|examples?|example-apps|benches|templates|docs?)\/|\.(test|spec)\.|_test\.go$|(^|\/)test_[^/]*\.py$|_spec\.rb$|(Test|Tests)\.(java|kt|cs)$|\.d\.ts$/;
const MAX_NODES = 14;

const KINDS: [RegExp, ModuleKind, string][] = [
  [/(^|[\/.])(models?|entities|schemas?|db|database|prisma|repositor(y|ies)|dao|store)$/i, "data", "Data and database access"],
  [/(^|[\/.])(api|routes?|routers?|controllers?|handlers?|endpoints|views|urls|server|middlewares?)$/i, "server", "Handles requests"],
  [/(^|[\/.])(components?|ui|pages|screens|widgets?|layouts?|hooks|styles?|views?|\([\w-]+\))$/i, "client", "Screens and UI"],
  [/(^|[\/.])(services?|core|domain|usecases?|logic|jobs|workers?|tasks|queues?)$/i, "worker", "Business logic"],
  [/(^|[\/.])(include|inc|headers)$/i, "program", "Public headers"],
  [/(^|[\/.])(utils?|helpers?|common|shared|lib|libs|pkg|internal|config|settings|types?)$/i, "program", "Shared code and setup"],
];

function classify(id: string, ui: boolean): { kind: ModuleKind; role: string } {
  // routes/ in a React or Vue app are pages, not request handlers
  if (ui && /(^|[\/.])(routes?|routers?|pages|views|app|features?)$/i.test(id)) return { kind: "client", role: "Pages" };
  if (CONTAINERS.test(id.split("/").pop() ?? "") || id === "(root)") return { kind: "program", role: "Top-level code" };
  for (const [re, kind, role] of KINDS) if (re.test(id)) return { kind, role };
  return { kind: "program", role: "Code" };
}

// ---- reading imports ----------------------------------------------------------------------------------

function jsSpecs(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\bimport\s+(?:type\s+)?(?:[\w*{}\s,]+\s+from\s+)?["']([^"']+)["']|\bexport\s+[\w*{}\s,]*\s+from\s+["']([^"']+)["']|\b(?:require|import)\(\s*["']([^"']+)["']\s*\)/g)) {
    out.push(m[1] ?? m[2] ?? m[3]);
  }
  return out;
}

/** tsconfig/jsconfig "paths": { "@/*": ["./src/*"] } as [prefix, folder] pairs; "~/" and "@/" fall back to src/. */
function jsAliases(files: Record<string, string>, tree: Set<string>): [string, string][] {
  const out: [string, string][] = [];
  for (const [p, t] of Object.entries(files)) {
    if (!/(^|\/)(ts|js)config(\.\w+)?\.json$/.test(p)) continue;
    const dir = p.includes("/") ? p.slice(0, p.lastIndexOf("/") + 1) : "";
    const baseUrl = t.match(/"baseUrl"\s*:\s*"([^"]*)"/)?.[1] ?? ".";
    for (const m of t.matchAll(/"([^"*]*)\*"\s*:\s*\[\s*"([^"*]*)\*"/g)) out.push([m[1], norm(dir + baseUrl + "/" + m[2])]);
  }
  if (!out.some(([a]) => a === "@/")) out.push(["@/", [...tree].some((p) => p.startsWith("src/")) ? "src/" : ""]);
  if (!out.some(([a]) => a === "~/")) out.push(["~/", [...tree].some((p) => p.startsWith("src/")) ? "src/" : ""]);
  return out;
}

function norm(path: string): string {
  const parts: string[] = [];
  for (const s of path.split("/")) { if (s === "..") parts.pop(); else if (s && s !== ".") parts.push(s); }
  return parts.join("/") + (path.endsWith("/") && parts.length ? "/" : "");
}

const JS_EXT = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".vue", ".svelte", "/index.ts", "/index.tsx", "/index.js", "/index.jsx"];

function resolveJs(from: string, spec: string, tree: Set<string>, aliases: [string, string][]): string | undefined {
  let base: string | undefined;
  if (spec.startsWith(".")) base = norm(from.slice(0, from.lastIndexOf("/") + 1) + spec);
  else for (const [prefix, dir] of aliases) if (prefix && spec.startsWith(prefix)) { base = norm(dir + spec.slice(prefix.length)); break; }
  if (base === undefined) return undefined; // a package from npm
  const hit = JS_EXT.map((e) => base + e).find((p) => tree.has(p));
  if (hit) return hit;
  // TypeScript written for ES modules imports "./event.js" from event.ts
  const m = base.match(/^(.*)\.(m|c)?jsx?$/);
  return m ? [".ts", ".tsx", ".mts", ".cts"].map((e) => m[1] + e).find((p) => tree.has(p)) : undefined;
}

function resolvePy(from: string, line: string, tree: Set<string>, roots: string[]): string[] {
  const out: string[] = [];
  const tryMod = (dotted: string, base: string) => {
    const p = (base ? base + "/" : "") + dotted.replace(/\./g, "/");
    return [p + ".py", p + "/__init__.py"].find((x) => tree.has(x));
  };
  let m = line.match(/^\s*from\s+(\.+)([\w.]*)\s+import\s+(.+)/);
  if (m) {
    let dir = from.split("/").slice(0, -1);
    dir = dir.slice(0, dir.length - (m[1].length - 1));
    const base = dir.join("/");
    const hit = m[2] ? tryMod(m[2], base) : undefined;
    if (hit) out.push(hit);
    else for (const name of m[3].replace(/[()]/g, "").split(",").map((x) => x.trim().split(/\s+/)[0]).filter(Boolean)) {
      const h = tryMod(m[2] ? `${m[2]}.${name}` : name, base);
      if (h) out.push(h);
    }
    return out;
  }
  m = line.match(/^\s*from\s+([\w.]+)\s+import\s+(.+)/) ?? line.match(/^\s*import\s+([\w.]+)/);
  if (m) {
    for (const root of roots) {
      const hit = (m[2] ? m[2].replace(/[()]/g, "").split(",").map((x) => x.trim().split(/\s+/)[0]).filter(Boolean).map((n) => tryMod(`${m![1]}.${n}`, root)).find(Boolean) : undefined)
        ?? tryMod(m[1], root);
      if (hit) { out.push(hit); break; }
    }
  }
  return out;
}

const dirOf = (p: string) => p.slice(0, p.lastIndexOf("/") + 1);

/** Folders whose headers belong to the system or a well-known library, never to the project being read. */
const SYSTEM_HEADERS = /^(sys|linux|asm|bits|net|netinet|arpa|mach|openssl|gnu|machine)\//;

/**
 * Finds the project's own header behind an #include. The compiler's search path isn't known, so after the
 * including file's own folder a header is looked up by the end of its path. When several match, the one
 * sharing the most folders with the including file wins, and a tie is left out rather than guessed.
 */
function headerFinder(treePaths: string[]): (from: string, spec: string, angle: boolean) => string | undefined {
  const tree = new Set(treePaths);
  const byName = new Map<string, string[]>();
  for (const p of treePaths) if (C_FILE.test(p) && !SKIP.test(p)) {
    const name = p.slice(p.lastIndexOf("/") + 1);
    const same = byName.get(name);
    if (same) same.push(p); else byName.set(name, [p]);
  }
  const shared = (a: string, b: string) => {
    const x = a.split("/"), y = b.split("/");
    let i = 0;
    while (i < x.length - 1 && i < y.length - 1 && x[i] === y[i]) i++;
    return i;
  };
  return (from, spec, angle) => {
    // <string.h> is the system's, even when the project has a string.h
    if (angle && (!spec.includes("/") || SYSTEM_HEADERS.test(spec))) return undefined;
    if (!angle) { const beside = norm(dirOf(from) + spec); if (tree.has(beside)) return beside; }
    const tail = norm(spec);
    const named = byName.get(tail.slice(tail.lastIndexOf("/") + 1)) ?? [];
    const hits = named.filter((p) => p === tail || p.endsWith("/" + tail));
    if (hits.length) {
      const best = Math.max(...hits.map((p) => shared(from, p)));
      const near = hits.filter((p) => shared(from, p) === best);
      return near.length === 1 ? near[0] : undefined;
    }
    // <oqs/common.h> can be src/common/common.h, copied into oqs/ when the library is built: true of a
    // prefix the project has a header for (oqs.h), and then the header nearest the root is the public one
    const prefix = spec.split("/")[0];
    if (!spec.includes("/") || spec.startsWith(".") || SYSTEM_HEADERS.test(spec) || !byName.has(prefix + ".h")) return undefined;
    const depth = (p: string) => p.split("/").length;
    const top = Math.min(...named.map(depth));
    const shallow = named.filter((p) => depth(p) === top);
    return shallow.length === 1 ? shallow[0] : undefined;
  };
}

/**
 * C and C++ libraries keep their headers in include/ and the code behind them elsewhere, so by folder alone
 * every arrow would end at include/. This gives such a header's own source file: include/aegis/frame.hpp is
 * src/net/frame.cpp. Only when one file beside that include/ has the name, and, if it was read, includes the
 * header; a header with no code of its own (shared types) stays where it is.
 */
function headerOwners(files: Record<string, string>, all: string[]): Map<string, string> {
  const stem = (p: string) => p.slice(p.lastIndexOf("/") + 1).replace(/\.\w+$/, "");
  const sources = new Map<string, string[]>();
  for (const p of all) if (/\.(c|cc|cpp|cxx)$/.test(p)) sources.set(stem(p), [...(sources.get(stem(p)) ?? []), p]);
  const owners = new Map<string, string>();
  for (const h of all) {
    const m = h.match(/^(.*?\/)?(?:include|inc|headers)\/.*\.(h|hh|hpp|hxx)$/);
    if (!m) continue;
    const beside = (sources.get(stem(h)) ?? []).filter((p) => p.startsWith(m[1] ?? "") && !/(^|\/)(third[_-]?party|external|extern|deps)\//.test(p.slice((m[1] ?? "").length)));
    if (beside.length !== 1) continue;
    const text = files[beside[0]], name = h.slice(h.lastIndexOf("/") + 1);
    if (text !== undefined && ![...text.matchAll(/^[ \t]*#[ \t]*include[ \t]*["<]([^">\n]+)[">]/gm)].some((x) => x[1].split("/").pop() === name)) continue;
    owners.set(h, beside[0]);
  }
  return owners;
}

/** The paths a Rust file uses: `use crate::{a::X, b}` gives crate::a::X and crate::b. Inline tests are left out. */
function rustPaths(text: string): string[] {
  const body = text.replace(/\/\/.*$/gm, "").split(/#\[cfg\(test\)\]\s*(?:pub\s+)?mod\s+\w+\s*\{/)[0];
  const expand = (s: string): string[] => {
    const open = s.indexOf("{");
    if (open < 0) return [s.trim().split(/\s+as\s+/)[0]];
    const prefix = s.slice(0, open).trim(), inner = s.slice(open + 1, s.lastIndexOf("}"));
    const parts: string[] = [];
    let level = 0, start = 0;
    for (let i = 0; i < inner.length; i++) {
      if (inner[i] === "{") level++;
      else if (inner[i] === "}") level--;
      else if (inner[i] === "," && level === 0) { parts.push(inner.slice(start, i)); start = i + 1; }
    }
    parts.push(inner.slice(start));
    return parts.filter((p) => p.trim()).flatMap((p) => expand(prefix + p.trim()));
  };
  return [...body.matchAll(/^\s*(?:pub(?:\([^)]*\))?\s+)?use\s+([^;]+);/gm)].flatMap((m) => expand(m[1].replace(/\s+/g, " ")));
}

/** Resolves a Rust path to the file of the module it names, inside its own crate or another crate of the workspace. */
function rustResolver(files: Record<string, string>, treePaths: string[]): (from: string, path: string) => string | undefined {
  const tree = new Set(treePaths);
  const crateDirs = treePaths.filter((p) => /(^|\/)Cargo\.toml$/.test(p) && !SKIP.test(p)).map(dirOf).sort((a, b) => b.length - a.length);
  const crates = new Map<string, string>();
  for (const dir of crateDirs) {
    const toml = files[dir + "Cargo.toml"];
    // a manifest that wasn't read: crates are nearly always named after their folder
    const name = toml === undefined ? dir.split("/").slice(-2)[0] : toml.split(/^\s*\[package\]\s*$/m)[1]?.split(/^\s*\[/m)[0].match(/^\s*name\s*=\s*"([^"]+)"/m)?.[1];
    if (name) crates.set(name.replace(/-/g, "_"), dir);
  }
  const entry = (dir: string) => [dir + "src/lib.rs", dir + "src/main.rs"].find((p) => tree.has(p));
  const inside = (root: string, segs: string[]) => {
    for (let n = segs.length; n > 0; n--) {
      const base = root + segs.slice(0, n).join("/");
      const hit = [base + ".rs", base + "/mod.rs"].find((p) => tree.has(p));
      if (hit) return hit;
    }
    return undefined;
  };
  return (from, path) => {
    const segs = path.replace(/^::/, "").split("::").map((s) => s.trim().replace(/^r#/, ""));
    const own = crateDirs.find((d) => from.startsWith(d));
    if (segs[0] === "crate") return own === undefined ? undefined : inside(own + "src/", segs.slice(1)) ?? entry(own);
    if (segs[0] === "super" || segs[0] === "self") {
      // the folder that holds this file's child modules: a/ for both a.rs and a/mod.rs
      let dir = /(^|\/)(mod|lib|main)\.rs$/.test(from) ? dirOf(from) : from.slice(0, -3) + "/";
      while (segs[0] === "super" || segs[0] === "self") if (segs.shift() === "super") dir = dirOf(dir.slice(0, -1));
      return inside(dir, segs);
    }
    const dir = crates.get(segs[0]);
    if (dir === undefined || dir === own) return undefined;
    return inside(dir + "src/", segs.slice(1)) ?? entry(dir);
  };
}

// ---- grouping files into modules ----------------------------------------------------------------------

const CONTAINERS = /^(src|app|lib|packages|apps|internal|pkg|cmd|source)$/;
const OUTER = /^(backend|server|frontend|client|web|api|mobile)$/; // containers only as the first folder

/**
 * A file's module: the path up to its first meaningful folder, skipping containers like src/, app/,
 * frontend/, backend/ and Next.js route groups, so frontend/src/components/Admin/x.tsx belongs to
 * frontend/src/components and backend/app/api/routes/items.py to backend/app/api. A module holding most
 * of the code is split one level deeper.
 */
const JVM = /^(.*?\/)?src\/main\/(java|kotlin)\/(.+)\/[^/]+\.(java|kt)$/;

/**
 * In a monorepo the parts are its packages: the outermost folder with its own package.json above a file
 * (packages/core/database, not each tiny plugin inside packages/app-store). Used when the code read spans
 * three or more packages, and the same for the crates of a Rust workspace; otherwise folders are grouped as below. Java and Kotlin files are grouped by
 * package instead (io.spring.api, io.spring.core), the way Java developers name the parts.
 */
function moduleKey(files: string[], tree: Set<string>): (f: string) => string {
  const pkgDirs = [...tree].filter((p) => /\/(package\.json|Cargo\.toml)$/.test(p) && !SKIP.test(p)).map((p) => p.slice(0, p.lastIndexOf("/")));
  const outerPkg = (f: string) => pkgDirs.filter((d) => f.startsWith(d + "/")).sort((a, b) => a.length - b.length)[0];
  const usePkgs = new Set(files.map(outerPkg).filter(Boolean)).size >= 3;
  const jvm = files.map((f) => f.match(JVM)).filter((m): m is RegExpMatchArray => !!m).map((m) => m[3].split("/"));
  let common: string[] = jvm[0] ?? [];
  for (const segs of jvm) { let i = 0; while (i < common.length && i < segs.length && common[i] === segs[i]) i++; common = common.slice(0, i); }
  const fallback = grouper(files);
  return (f: string) => {
    const j = f.match(JVM);
    if (j && jvm.length >= 3) { const segs = j[3].split("/"); return segs.slice(0, Math.min(segs.length, common.length + 1)).join("."); }
    if (usePkgs) { const d = outerPkg(f); if (d) return d; }
    return fallback(f);
  };
}

function grouper(files: string[]): (f: string) => string {
  const container = (s: string, i: number) => CONTAINERS.test(s) || (i === 0 && OUTER.test(s));
  const base = (f: string): string[] => {
    const dir = f.split("/").slice(0, -1);
    if (!dir.length) return [];
    let i = 0;
    while (i < dir.length - 1 && container(dir[i], i)) i++;
    return dir.slice(0, i + 1);
  };
  const deeper = new Set<string>();
  const key = (f: string): string => {
    const b = base(f);
    if (!b.length) return "(root)";
    const dir = f.split("/").slice(0, -1);
    return deeper.has(b.join("/")) && dir.length > b.length ? dir.slice(0, b.length + 1).join("/") : b.join("/");
  };
  const count = new Map<string, number>();
  for (const f of files) count.set(key(f), (count.get(key(f)) ?? 0) + 1);
  const [big, n] = [...count.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  if (big && big !== "(root)" && n > files.length * 0.6) {
    const subs = new Set(files.filter((f) => key(f) === big).map((f) => f.split("/").slice(0, big.split("/").length + 1)).filter((p) => p.length > big.split("/").length + 0 && files.some((x) => x.startsWith(p.join("/") + "/"))).map((p) => p.join("/")));
    if (subs.size >= 2) deeper.add(big);
  }
  return key;
}

export function moduleMap(files: Record<string, string>, treePaths: string[]): ModuleMap {
  const tree = new Set(treePaths);
  const code = Object.keys(files).filter((f) => CODE.test(f) && !SKIP.test(f));
  if (code.length < 3) return { nodes: [], edges: [], imports: 0 };
  // imports are read from the files that were downloaded, but may point at any file in the repo, and a
  // module's size is how many code files it really has
  const all = treePaths.filter((f) => CODE.test(f) && !SKIP.test(f));
  const aliases = jsAliases(files, tree);
  // monorepo workspace packages: "@calcom/lib" -> packages/lib/, read from each package.json's name
  const workspaces: [string, string][] = Object.entries(files)
    .filter(([p]) => /(^|\/)package\.json$/.test(p) && p.includes("/"))
    .map(([p, t]) => { try { const n = (JSON.parse(t) as { name?: unknown }).name; return typeof n === "string" && n ? [n, p.slice(0, p.lastIndexOf("/") + 1)] as [string, string] : null; } catch { return null; } })
    .filter((x): x is [string, string] => !!x)
    .sort((a, b) => b[0].length - a[0].length);
  const codeSet = code;
  // packages whose package.json wasn't read: "@strapi/database" is guessed to be the one workspace folder
  // named database/, and only when the scope matches the repo's own packages (never react, lodash, ...)
  const scopes = new Set(workspaces.map(([n]) => n.match(/^(@[\w.-]+)\//)?.[1]).filter(Boolean));
  const pkgFolders = new Map<string, string | null>();
  for (const p of treePaths) {
    if (!/\/package\.json$/.test(p) || SKIP.test(p)) continue;
    const dir = p.slice(0, -"package.json".length), base = dir.split("/").slice(-2)[0];
    pkgFolders.set(base, pkgFolders.has(base) ? null : dir);
  }
  const guessed = (spec: string): [string, string] | undefined => {
    const m = spec.match(/^(@[\w.-]+)\/([\w.-]+)/);
    if (!m || !scopes.has(m[1])) return undefined;
    const dir = pkgFolders.get(m[2]) ?? pkgFolders.get(m[2].replace(/^(plugin|provider)-/, ""));
    return dir ? [`${m[1]}/${m[2]}`, dir] : undefined;
  };
  const inWorkspace = (spec: string): string | undefined => {
    const g = workspaces.some(([n]) => spec === n || spec.startsWith(n + "/")) ? undefined : guessed(spec);
    for (const [name, dir] of g ? [g] : workspaces) {
      if (spec !== name && !spec.startsWith(name + "/")) continue;
      const sub = spec.slice(name.length + 1);
      if (sub) { const exact = resolveJs(dir + "x", "./" + sub, tree, []) ?? resolveJs(dir + "x", "./src/" + sub, tree, []); if (exact && codeSet.includes(exact)) return exact; }
      return codeSet.find((c) => c.startsWith(dir)) ?? all.find((c) => c.startsWith(dir)); // any file of that package stands for it
    }
    return undefined;
  };
  const goMod = Object.entries(files).find(([p]) => /(^|\/)go\.mod$/.test(p));
  const goModule = goMod?.[1].match(/^module\s+(\S+)/m)?.[1];
  const goRoot = goMod && goMod[0].includes("/") ? goMod[0].slice(0, goMod[0].lastIndexOf("/") + 1) : "";
  const pyRoots = ["", "src", ...new Set(code.filter((f) => f.endsWith(".py")).map((f) => f.split("/")[0]).filter((d) => !d.endsWith(".py")))];

  // in Rust, parser.rs beside a parser/ folder is the top of that module, not of the folder it sits in
  const rustDirs = new Set(all.filter((f) => f.endsWith(".rs")).map((f) => dirOf(f)));
  const place = (f: string) => (f.endsWith(".rs") && rustDirs.has(f.slice(0, -3) + "/") ? f.slice(0, -3) + "/mod.rs" : f);
  const group = moduleKey(all.map(place), tree);
  const key = (f: string) => group(place(f));
  const findHeader = headerFinder(treePaths);
  const owners = headerOwners(files, all);
  const resolveRust = rustResolver(files, treePaths);
  const counts = new Map<string, number>();
  const uiCount = new Map<string, number>();
  for (const f of all) {
    counts.set(key(f), (counts.get(key(f)) ?? 0) + 1);
    if (/\.(jsx|tsx|vue|svelte)$/.test(f)) uiCount.set(key(f), (uiCount.get(key(f)) ?? 0) + 1);
  }
  const edges = new Map<string, number>();
  let imports = 0;
  const link = (from: string, target: string | undefined) => {
    if (!target || SKIP.test(target)) return;
    const a = key(owners.get(from) ?? from), b = key(owners.get(target) ?? target);
    imports++;
    if (a !== b) edges.set(`${a}\u0000${b}`, (edges.get(`${a}\u0000${b}`) ?? 0) + 1);
  };
  // Java/Kotlin: com/x/app/service/UserService -> its file, and each package to its files
  const jvmClass = new Map<string, string>(), jvmPkg = new Map<string, string>();
  for (const c of all) {
    const m = c.match(/\/(?:java|kotlin)\/(.+)\.(java|kt)$/);
    if (!m) continue;
    jvmClass.set(m[1], c);
    const pkg = m[1].slice(0, m[1].lastIndexOf("/"));
    if (!jvmPkg.has(pkg)) jvmPkg.set(pkg, c);
  }
  // PHP: composer.json's PSR-4 map, App\ -> app/ when there is none
  const psr4: [string, string][] = [];
  try {
    const comp = files["composer.json"] ? JSON.parse(files["composer.json"]) as { autoload?: { "psr-4"?: Record<string, string | string[]> } } : {};
    for (const [ns, dir] of Object.entries(comp.autoload?.["psr-4"] ?? {})) psr4.push([ns, (Array.isArray(dir) ? dir[0] : dir).replace(/\/?$/, "/")]);
  } catch { /* not JSON: use the default */ }
  if (!psr4.length) psr4.push(["App\\", "app/"]);
  // C#: each namespace to a file that declares it
  const csNs = new Map<string, string>();
  for (const c of code) if (c.endsWith(".cs")) for (const m of files[c].matchAll(/^\s*namespace\s+([\w.]+)/gm)) if (!csNs.has(m[1])) csNs.set(m[1], c);
  // Ruby: class and module names defined in exactly one file
  const rbDefs = new Map<string, string | null>();
  for (const c of code) {
    if (!c.endsWith(".rb")) continue;
    for (const m of files[c].matchAll(/^\s*(?:class|module)\s+([A-Z][\w:]*)/gm)) {
      const name = m[1].split("::").pop()!;
      rbDefs.set(name, rbDefs.has(name) && rbDefs.get(name) !== c ? null : c);
    }
  }

  // Rails autoloading: Account lives in account.rb, AccountsController in accounts_controller.rb
  const rbByName = new Map<string, string | null>();
  for (const c of all) {
    if (!/^(app|lib)\/.*\.rb$/.test(c)) continue;
    const base = c.slice(c.lastIndexOf("/") + 1, -3);
    rbByName.set(base, rbByName.has(base) ? null : c);
  }
  const underscore = (n: string) => n.replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2").replace(/([a-z\d])([A-Z])/g, "$1_$2").toLowerCase();

  for (const f of code) {
    const text = files[f];
    if (f.endsWith(".rb")) {
      const seen = new Set<string>();
      const body = text.replace(/#.*$/gm, "");
      for (const m of body.matchAll(/\b([A-Z][A-Za-z0-9]+)\b/g)) {
        const target = rbDefs.get(m[1]) ?? rbByName.get(underscore(m[1]));
        if (target && target !== f && !seen.has(target)) { seen.add(target); link(f, target); }
      }
      continue;
    }
    if (C_FILE.test(f)) {
      for (const m of text.matchAll(/^[ \t]*#[ \t]*include[ \t]*(["<])([^">\n]+)[">]/gm)) link(f, findHeader(f, m[2], m[1] === "<"));
      continue;
    }
    if (f.endsWith(".rs")) {
      for (const t of new Set(rustPaths(text).map((p) => resolveRust(f, p)))) if (t !== f) link(f, t);
      continue;
    }
    if (/\.(java|kt)$/.test(f)) {
      for (const m of text.matchAll(/^import\s+(?:static\s+)?([\w.]+?)(\.\*)?\s*;?\s*$/gm)) {
        const path = m[1].replace(/\./g, "/");
        link(f, m[2] ? jvmPkg.get(path) : jvmClass.get(path) ?? jvmClass.get(path.slice(0, path.lastIndexOf("/"))));
      }
      continue;
    }
    if (f.endsWith(".php")) {
      for (const m of text.matchAll(/^use\s+([\w\\]+)(?:\s+as\s+\w+)?\s*;/gm)) {
        const ns = psr4.find(([prefix]) => m[1].startsWith(prefix));
        if (ns) { const p = ns[1] + m[1].slice(ns[0].length).replace(/\\/g, "/") + ".php"; if (tree.has(p)) link(f, p); }
      }
      continue;
    }
    if (f.endsWith(".cs")) {
      for (const m of text.matchAll(/^\s*using\s+(?:static\s+)?([\w.]+)\s*;/gm)) link(f, csNs.get(m[1]));
      continue;
    }
    if (/\.(m?[jt]sx?|cjs|vue|svelte)$/.test(f)) for (const s of jsSpecs(text)) link(f, resolveJs(f, s, tree, aliases) ?? (s.startsWith(".") ? undefined : inWorkspace(s)));
    else if (f.endsWith(".py")) for (const line of text.split("\n")) { if (/^\s*(from|import)\s/.test(line)) for (const t of resolvePy(f, line, tree, pyRoots)) link(f, t); }
    else if (f.endsWith(".go") && goModule) {
      const block = text.match(/^import\s*\(([\s\S]*?)\)/m)?.[1] ?? "";
      const single = [...text.matchAll(/^import\s+(?:\w+\s+)?"([^"]+)"/gm)].map((m) => m[1]);
      for (const imp of [...[...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]), ...single]) {
        if (!imp.startsWith(goModule + "/")) continue;
        const dir = goRoot + imp.slice(goModule.length + 1);
        link(f, all.find((c) => c.startsWith(dir + "/") && c.slice(dir.length + 1).indexOf("/") < 0 && c.endsWith(".go")));
      }
    }
  }

  // keep the modules that matter most: the most connected, then the biggest
  const degree = new Map<string, number>();
  for (const [k, n] of edges) { const [a, b] = k.split("\u0000"); degree.set(a, (degree.get(a) ?? 0) + n); degree.set(b, (degree.get(b) ?? 0) + n); }
  const keep = [...counts.keys()].filter((m) => degree.has(m))
    .sort((a, b) => (degree.get(b)! - degree.get(a)!) || (counts.get(b)! - counts.get(a)!) || a.localeCompare(b)).slice(0, MAX_NODES);
  const kept = new Set(keep);
  return {
    nodes: keep.sort().map((id) => ({ id, files: counts.get(id)!, ...classify(id, (uiCount.get(id) ?? 0) > counts.get(id)! / 2) })),
    edges: [...edges.entries()].map(([k, n]) => { const [from, to] = k.split("\u0000"); return { from, to, imports: n }; })
      .filter((e) => kept.has(e.from) && kept.has(e.to)).sort((a, b) => b.imports - a.imports).slice(0, 30),
    imports,
  };
}
