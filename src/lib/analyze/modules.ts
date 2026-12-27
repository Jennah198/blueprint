/**
 * The module map: which parts of the code import which, read from the import statements of the files
 * that were downloaded. Files are grouped into modules (folders), and an arrow from A to B means code in
 * A imports code in B. Covers JavaScript/TypeScript (relative imports and tsconfig path aliases like
 * "@/"), Python (absolute and relative) and Go (packages under the module path in go.mod).
 */

export type ModuleKind = "client" | "server" | "data" | "worker" | "program";
export type ModuleNode = { id: string; files: number; kind: ModuleKind; role: string };
export type ModuleEdge = { from: string; to: string; imports: number };
export type ModuleMap = { nodes: ModuleNode[]; edges: ModuleEdge[]; imports: number };

const CODE = /\.(m?[jt]sx?|cjs|vue|svelte|py|go)$/;
const SKIP = /(^|\/)(node_modules|vendor|dist|build|\.next|__pycache__|tests?|__tests__|spec|e2e|fixtures?|__mocks__|migrations?)\/|\.(test|spec)\.|_test\.go$|(^|\/)test_[^/]*\.py$|\.d\.ts$/;
const MAX_NODES = 14;

const KINDS: [RegExp, ModuleKind, string][] = [
  [/(^|\/)(models?|entities|schemas?|db|database|prisma|repositor(y|ies)|dao|store)$/i, "data", "Data and database access"],
  [/(^|\/)(api|routes?|routers?|controllers?|handlers?|endpoints|views|urls|server|middlewares?)$/i, "server", "Handles requests"],
  [/(^|\/)(components?|ui|pages|screens|widgets?|layouts?|hooks|styles?|views?|\([\w-]+\))$/i, "client", "Screens and UI"],
  [/(^|\/)(services?|core|domain|usecases?|logic|jobs|workers?|tasks|queues?)$/i, "worker", "Business logic"],
  [/(^|\/)(utils?|helpers?|common|shared|lib|libs|pkg|internal|config|settings|types?)$/i, "program", "Shared code and setup"],
];

function classify(id: string, ui: boolean): { kind: ModuleKind; role: string } {
  // routes/ in a React or Vue app are pages, not request handlers
  if (ui && /(^|\/)(routes?|routers?|pages|views|app|features?)$/i.test(id)) return { kind: "client", role: "Pages" };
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
  return JS_EXT.map((e) => base + e).find((p) => tree.has(p));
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

// ---- grouping files into modules ----------------------------------------------------------------------

const CONTAINERS = /^(src|app|lib|packages|apps|internal|pkg|cmd|source)$/;
const OUTER = /^(backend|server|frontend|client|web|api|mobile)$/; // containers only as the first folder

/**
 * A file's module: the path up to its first meaningful folder, skipping containers like src/, app/,
 * frontend/, backend/ and Next.js route groups, so frontend/src/components/Admin/x.tsx belongs to
 * frontend/src/components and backend/app/api/routes/items.py to backend/app/api. A module holding most
 * of the code is split one level deeper.
 */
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
  const aliases = jsAliases(files, tree);
  // monorepo workspace packages: "@calcom/lib" -> packages/lib/, read from each package.json's name
  const workspaces: [string, string][] = Object.entries(files)
    .filter(([p]) => /(^|\/)package\.json$/.test(p) && p.includes("/"))
    .map(([p, t]) => { try { const n = (JSON.parse(t) as { name?: unknown }).name; return typeof n === "string" && n ? [n, p.slice(0, p.lastIndexOf("/") + 1)] as [string, string] : null; } catch { return null; } })
    .filter((x): x is [string, string] => !!x)
    .sort((a, b) => b[0].length - a[0].length);
  const codeSet = code;
  const inWorkspace = (spec: string): string | undefined => {
    for (const [name, dir] of workspaces) {
      if (spec !== name && !spec.startsWith(name + "/")) continue;
      const sub = spec.slice(name.length + 1);
      if (sub) { const exact = resolveJs(dir + "x", "./" + sub, tree, []) ?? resolveJs(dir + "x", "./src/" + sub, tree, []); if (exact && codeSet.includes(exact)) return exact; }
      return codeSet.find((c) => c.startsWith(dir)); // any read file of that package stands for it
    }
    return undefined;
  };
  const goMod = Object.entries(files).find(([p]) => /(^|\/)go\.mod$/.test(p));
  const goModule = goMod?.[1].match(/^module\s+(\S+)/m)?.[1];
  const goRoot = goMod && goMod[0].includes("/") ? goMod[0].slice(0, goMod[0].lastIndexOf("/") + 1) : "";
  const pyRoots = ["", "src", ...new Set(code.filter((f) => f.endsWith(".py")).map((f) => f.split("/")[0]).filter((d) => !d.endsWith(".py")))];

  const key = grouper(code);
  const counts = new Map<string, number>();
  const uiCount = new Map<string, number>();
  for (const f of code) {
    counts.set(key(f), (counts.get(key(f)) ?? 0) + 1);
    if (/\.(jsx|tsx|vue|svelte)$/.test(f)) uiCount.set(key(f), (uiCount.get(key(f)) ?? 0) + 1);
  }
  const edges = new Map<string, number>();
  let imports = 0;
  const link = (from: string, target: string | undefined) => {
    if (!target || SKIP.test(target)) return;
    const a = key(from), b = key(target);
    imports++;
    if (a !== b) edges.set(`${a}\u0000${b}`, (edges.get(`${a}\u0000${b}`) ?? 0) + 1);
  };
  for (const f of code) {
    const text = files[f];
    if (/\.(m?[jt]sx?|cjs|vue|svelte)$/.test(f)) for (const s of jsSpecs(text)) link(f, resolveJs(f, s, tree, aliases) ?? (s.startsWith(".") ? undefined : inWorkspace(s)));
    else if (f.endsWith(".py")) for (const line of text.split("\n")) { if (/^\s*(from|import)\s/.test(line)) for (const t of resolvePy(f, line, tree, pyRoots)) link(f, t); }
    else if (f.endsWith(".go") && goModule) {
      const block = text.match(/^import\s*\(([\s\S]*?)\)/m)?.[1] ?? "";
      const single = [...text.matchAll(/^import\s+(?:\w+\s+)?"([^"]+)"/gm)].map((m) => m[1]);
      for (const imp of [...[...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]), ...single]) {
        if (!imp.startsWith(goModule + "/")) continue;
        const dir = goRoot + imp.slice(goModule.length + 1);
        link(f, code.find((c) => c.startsWith(dir + "/") && c.slice(dir.length + 1).indexOf("/") < 0 && c.endsWith(".go")));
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
