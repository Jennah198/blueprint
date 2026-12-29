/** Finds the URLs an app serves, from file names (Next.js) and from route declarations in code. */
import { MAX_ROUTES } from "./limits";
import { aspnetRoutes, deviseModules, fileRouterPage, goMounts, goRoutes, goSubrouters, laravelRoutes, phoenixRoutes, nestGlobalPrefix, nestRoutes, railsRoutes, spaRoutes, springContextPath, springRoutes } from "./routes-more";

/** `path` is the full URL path where it could be worked out; `declared` is the path as written next to the handler. */
export type Route = { method: string; path: string; file: string; kind: "page" | "api"; declared?: string };

const HTTP = ["get", "post", "put", "patch", "delete", "head", "options", "all", "use"];

function nextPathFromFile(file: string, base: "app" | "pages"): string {
  let parts = file.split("/");
  const idx = parts.lastIndexOf(base);
  parts = parts.slice(idx + 1);
  parts.pop(); // file name
  const segs = parts.filter((p) => !/^\(.*\)$/.test(p) && !p.startsWith("@") && !p.startsWith("_"));
  return "/" + segs.map((s) => s.replace(/^\[\[?\.\.\.(.+?)\]?\]$/, ":$1*").replace(/^\[(.+)\]$/, ":$1")).join("/");
}

export function findRoutes(tree: string[], files: Record<string, string>): Route[] {
  const py = pythonMounts(files, tree);
  const js = jsMounts(files);
  const springPrefix = springContextPath(files);
  const devise = deviseModules(files);
  const nestPrefix = nestGlobalPrefix(files);
  const goFns = goMounts(files);
  const goSubs = goSubrouters(files);
  const out: Route[] = [];
  const seen = new Set<string>();
  const add = (r: Route) => {
    // a page URL is listed once (a layout and its index page, or two files declaring "/", are the same page)
    const k = r.kind === "page" ? `PAGE ${r.path}` : `${r.method} ${r.path} ${r.file}`;
    if (!seen.has(k) && out.length < MAX_ROUTES) { seen.add(k); out.push(r); }
  };

  // Remix and React Router 7 keep pages in app/routes/, named posts.$id.tsx
  const usesNext = Object.entries(files).some(([p, t]) => /(^|\/)package\.json$/.test(p) && /"next"\s*:/.test(t));
  const remix = Object.entries(files).some(([p, t]) => /(^|\/)package\.json$/.test(p) && /"(@remix-run\/[\w-]+|@react-router\/dev)"/.test(t));
  for (const file of tree) {
    if (/node_modules\//.test(file)) continue;
    const fr = fileRouterPage(file, remix);
    if (fr) { add(fr); continue; }
    // Next.js App Router: app/**/page.tsx and app/**/route.ts
    let m = file.match(/(^|\/)app\/(?:.*\/)?(page|route)\.(t|j)sx?$/);
    // intercepting routes, (..)photo/[id]: a modal over another page, showing a URL that's already listed
    if (m && /\/\((\.{1,3}|\.\.\)\(\.\.)\)[^/]*\//.test(file)) continue;
    if (m && !/(^|\/)(components?|lib)\//.test(file)) {
      const path = nextPathFromFile(file, "app").replace(/\/$/, "") || "/";
      if (m[2] === "page") add({ method: "PAGE", path, file, kind: "page" });
      else {
        const text = files[file] || "";
        const methods = [...text.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g)].map((x) => x[1]);
        for (const method of methods.length ? [...new Set(methods)] : ["ANY"]) add({ method, path, file, kind: "api" });
      }
      continue;
    }
    // Next.js Pages Router: pages/about.tsx -> /about, pages/blog/[id].tsx -> /blog/:id, pages/api/x.ts -> /api/x
    // (pages/index/ holding several versions of one page is a template's parts, as in create-t3-app, not URLs)
    m = usesNext || !Object.keys(files).some((p) => /(^|\/)package\.json$/.test(p)) ? file.match(/(^|\/)pages\/(.+)\.(t|j)sx?$/) : null;
    if (m && files[file] !== undefined && !/(^|\/)_(app|document|error)(\/|$)/.test(m[2]) && !/^index\/(?!index$)/.test(m[2])
      && /export\s+default|export\s+(async\s+)?function\s+handler/.test(files[file])) {
      const rel = m[2].replace(/(^|\/)index$/, "");
      const path = "/" + rel.split("/").filter(Boolean)
        .map((s) => s.replace(/^\[\[?\.\.\.(.+?)\]?\]$/, ":$1*").replace(/^\[(.+)\]$/, ":$1")).join("/");
      const isApi = rel === "api" || rel.startsWith("api/");
      add({ method: isApi ? "ANY" : "PAGE", path, file, kind: isApi ? "api" : "page" });
    }
  }

  // frontend routers first, so a route file loaded lazily by another (Angular loadChildren) is read once,
  // under its parent's path, and not again on its own as if it started at /
  const lazy = { files, consumed: new Set<string>() };
  const spa = new Map<string, Route[]>();
  for (const [file, text] of Object.entries(files)) {
    if (/\.(t|j)sx?$|\.mjs$/.test(file) && !/\.(spec|test)\./.test(file) && !lazy.consumed.has(file)) spa.set(file, spaRoutes(file, text, lazy));
  }
  for (const f of lazy.consumed) spa.delete(f);
  for (const rs of spa.values()) for (const r of rs) add(r);

  for (const [file, text] of Object.entries(files)) {
    if (/\.(t|j)sx?$|\.mjs$|\.cjs$/.test(file)) {
      // Express / Fastify / Hono / Koa-router:  app.get("/x", ...), router.post('/y', ...)
      for (const x of text.matchAll(/\b(app|router|server|api|route|r|fastify|hono|\w+Router)\.(get|post|put|patch|delete|all)\(\s*["'`](\/[^"'`]*)["'`]/g)) {
        add(withPrefix({ method: x[2].toUpperCase(), path: x[3], file, kind: "api" }, js.get(file)));
      }
      // NestJS: @Controller('x') + @Get('y')
      if (!/\.(spec|test)\./.test(file)) for (const r of nestRoutes(file, text, nestPrefix)) add(r);
    } else if (file.endsWith(".py")) {
      // FastAPI / Flask:  @app.get("/x"), @router.post("/y"), @app.route("/z", methods=[...])
      // (not the ones shown as examples in docstrings: Flask's own source is full of those)
      const code = text.replace(/^([ \t]*)[rRuU]?("""|''')[\s\S]*?\2/gm, "");
      for (const x of code.matchAll(/@(\w+)\.(get|post|put|patch|delete|route|api_route|websocket)\(\s*["']([^"']*)["']([^)]*)\)/g)) {
        const [, owner, verb, declared, rest] = x;
        let method = verb.toUpperCase();
        if (method === "ROUTE" || method === "API_ROUTE") {
          const ms = rest.match(/methods\s*=\s*\[([^\]]*)\]/);
          method = ms ? ms[1].replace(/["'\s]/g, "").toUpperCase() || "GET" : "GET";
        }
        add(withPrefix({ method, path: declared || "/", file, kind: "api" }, py(file, owner)));
      }
      // Django urls.py:  path("x/", view), re_path(r"^y$", view)
      if (/urls\.py$/.test(file)) {
        for (const x of text.matchAll(/\b((?:re_)?path|url)\(\s*\(?\s*((?:r?(?:"[^"\n]*"|'[^'\n]*')\s*)+)\)?\s*,\s*([\w.]+(?:\.as_view\(\))?|include\([^)]*\))/g)) {
          const pattern = [...x[2].matchAll(/"([^"\n]*)"|'([^'\n]*)'/g)].map((p) => p[1] ?? p[2]).join("");
          add({ method: x[3].startsWith("include") ? "INCLUDE" : "ANY", path: "/" + (x[1] === "path" ? pattern : readableRegex(pattern)), file, kind: "api" });
        }
      }
      // python-telegram-bot / aiogram command handlers count as "routes" of a bot
      for (const x of text.matchAll(/CommandHandler\(\s*["'](\w+)["']/g)) add({ method: "BOT", path: "/" + x[1], file, kind: "api" });
    } else if (/\.(java|kt)$/.test(file)) {
      for (const r of springRoutes(file, text, springPrefix)) add(r);
    } else if (file.endsWith(".cs")) {
      for (const r of aspnetRoutes(file, text)) add(r);
    } else if (/router\.ex$/.test(file)) {
      for (const r of phoenixRoutes(file, text)) add(r);
    } else if (/(^|\/)config\/routes(\/[\w-]+)?\.rb$/.test(file)) {
      for (const r of railsRoutes(file, text, devise)) add(r);
    } else if (/(^|\/)routes\/(api|web)\.php$/.test(file)) {
      for (const r of laravelRoutes(file, text)) add(r);
    } else if (file.endsWith(".go") && !/_test\.go$/.test(file)) {
      for (const r of goRoutes(file, text, goFns, goSubs)) add(r);
    }
  }
  return out.filter((r) => HTTP.includes(r.method.toLowerCase()) ? r.method !== "USE" : true);
}

// ---- router prefixes --------------------------------------------------------------------------------
// A handler declared as @router.get("/{id}") is really served at /api/v1/items/{id} once its router is
// created with prefix="/items" and mounted with include_router(..., prefix="/api/v1"). These helpers
// follow those mounts so routes show their full path.

export function joinPath(a: string, b: string): string {
  if (!a) return b || "/";
  return (a.replace(/\/+$/, "") + (b === "" ? "" : b.startsWith("/") ? b : "/" + b)).replace(/\/{2,}/g, "/") || "/";
}

/** ^plugins/(?P<id>[a-z]+)/(?:(?P<format>\\w+)/)?$ -> plugins/<id>/[<format>/] */
export function readableRegex(p: string): string {
  let s = p.replace(/^\^|\$$/g, "");
  s = s.replace(/\(\?P<(\w+)>(?:\[(?:\\.|[^\]\\])*\]|\\.|[^()\\[]|\((?:\\.|[^()\\])*\))*\)/g, "<$1>");
  s = s.replace(/\(\?:([^()]*)\)\?/g, "[$1]").replace(/\(\?:([^()|]*)\)/g, "$1");
  return s.replace(/\/\?$/, "/").replace(/\\([./_-])/g, "$1");
}

function withPrefix(r: Route, prefix: string | null | undefined): Route {
  if (!prefix || prefix === "/") return r;
  return { ...r, path: joinPath(prefix, r.path), declared: r.path };
}

const kw = (args: string, name: string) => args.match(new RegExp(`\\b${name}\\s*=\\s*([^,)]+)`))?.[1]?.trim();

/** A string literal, an f-string with known constants, or settings.CONSTANT, resolved where possible. */
function pyValue(expr: string | undefined, consts: Map<string, string>): string | null {
  if (!expr) return null;
  const lit = expr.match(/^[rf]?["']([^"']*)["']$/);
  if (lit) return lit[1].replace(/\{([\w.]+)\}/g, (_, n: string) => consts.get(n.split(".").pop()!) ?? "");
  const name = expr.split(".").pop()!;
  return consts.get(name) ?? null;
}

/** Module files are looked up in the whole tree: a small __init__.py may not have been downloaded. */
function pyModuleFile(base: string, all: string[]): string | undefined {
  const want = [`${base}.py`, `${base}/__init__.py`];
  return all.find((p) => want.some((w) => p === w || p.endsWith("/" + w)));
}

/** What a name used in a Python file refers to: a router variable in some file, or a module. */
function pyResolve(file: string, name: string, files: Record<string, string>, all: string[]): { file: string; var?: string } | null {
  const text = files[file] ?? "";
  if (new RegExp(`^\\s*${name}\\s*=`, "m").test(text)) return { file, var: name };
  const dir = file.split("/").slice(0, -1);
  for (const m of text.matchAll(/^[ \t]*from[ \t]+(\.*)([\w.]*)[ \t]+import[ \t]+(?:\(([^)]*)\)|([\w \t,]+))/gm)) {
    const names = (m[3] ?? m[4]).split(",").map((x) => x.trim().split(/\s+as\s+/)).filter((n) => n[0]);
    const hit = names.find((n) => (n[1] ?? n[0]) === name);
    if (!hit) continue;
    const mod = m[2].replace(/\./g, "/");
    const base = m[1] ? [...dir.slice(0, dir.length - (m[1].length - 1)), mod].filter(Boolean).join("/") : mod;
    const asModule = pyModuleFile(base ? `${base}/${hit[0]}` : hit[0], all);
    if (asModule) return { file: asModule };
    const inModule = pyModuleFile(base, all);
    if (inModule) return { file: inModule, var: hit[0] };
  }
  return null;
}

/** Returns a lookup: (file, router variable) -> full prefix. */
export function pythonMounts(files: Record<string, string>, tree: string[] = []): (file: string, v: string) => string | null {
  const all = [...new Set([...Object.keys(files), ...tree.filter((p) => p.endsWith(".py"))])];
  const consts = new Map<string, string>();
  const own = new Map<string, string>(); // file#var -> prefix given when the router was created
  const parent = new Map<string, { at: string; prefix: string }>(); // child file#var -> where it's mounted
  const pyFiles = Object.entries(files).filter(([p]) => p.endsWith(".py"));
  for (const [, text] of pyFiles) {
    for (const m of text.matchAll(/^\s*([A-Z][A-Z0-9_]*)\s*(?::\s*[\w\[\]]+)?\s*=\s*["']([^"']*)["']/gm)) if (!consts.has(m[1])) consts.set(m[1], m[2]);
  }
  for (const [file, text] of pyFiles) {
    for (const m of text.matchAll(/^\s*(\w+)\s*=\s*(APIRouter|Blueprint|FastAPI|Flask)\(([^)]*)\)/gm)) {
      const p = pyValue(kw(m[3], m[2] === "Blueprint" ? "url_prefix" : "prefix"), consts);
      own.set(`${file}#${m[1]}`, p ?? "");
    }
    for (const m of text.matchAll(/(\w+)\.(include_router|register_blueprint)\(\s*([\w.]+)\s*(?:,([^)]*))?\)/g)) {
      const [, host, how, child, args = ""] = m;
      const prefix = pyValue(kw(args, how === "register_blueprint" ? "url_prefix" : "prefix"), consts) ?? "";
      const [head, tail] = child.includes(".") ? [child.split(".")[0], child.split(".").slice(1).join(".")] : [child, undefined];
      const target = pyResolve(file, head, files, all);
      if (!target) continue;
      const key = `${target.file}#${tail ?? target.var ?? head}`;
      if (!parent.has(key)) parent.set(key, { at: `${file}#${host}`, prefix });
    }
  }
  const memo = new Map<string, string>();
  const full = (key: string, depth = 0): string => {
    if (memo.has(key)) return memo.get(key)!;
    if (depth > 8) return "";
    const up = parent.get(key);
    const value = joinPath(joinPath(up ? full(up.at, depth + 1) : "", up?.prefix ?? ""), own.get(key) ?? "");
    memo.set(key, value === "/" ? "" : value);
    return memo.get(key)!;
  };
  const known = (key: string) => own.has(key) || parent.has(key);
  return (file, v) => {
    let key = `${file}#${v}`;
    if (!known(key)) {
      // the router is created elsewhere and imported here: `from app.api import bp`, then `@bp.route(...)`
      const t = pyResolve(file, v, files, all);
      if (t?.var) key = `${t.file}#${t.var}`;
    }
    return known(key) ? full(key) || null : null;
  };
}

/** Express-style mounts: app.use("/api/users", usersRouter) -> every route in that router's file gets the prefix. */
export function jsMounts(files: Record<string, string>): Map<string, string> {
  const direct = new Map<string, { prefix: string; from: string }>();
  const paths = Object.keys(files);
  const resolve = (from: string, spec: string) => {
    if (!spec.startsWith(".")) return undefined;
    const parts: string[] = [];
    for (const x of [...from.split("/").slice(0, -1), ...spec.split("/")]) { if (x === "..") parts.pop(); else if (x && x !== ".") parts.push(x); }
    const base = parts.join("/");
    return paths.find((p) => [base, ...[".js", ".ts", ".mjs", ".cjs", "/index.js", "/index.ts"].map((e) => base + e)].includes(p));
  };
  // app.use(BASE_API_PATH, ...): the constant's value if a file we read sets it, else its name, so the path isn't
  // passed off as complete
  const constantPath = (name: string) => {
    const re = new RegExp(`\\b${name}\\s*[=:]\\s*["'\`](/[^"'\`]*)["'\`]`);
    for (const p of paths) { const v = /\.(m?[jt]s|cjs)$/.test(p) && files[p].match(re)?.[1]; if (v) return v; }
    return `/{${name}}`;
  };
  for (const [file, text] of Object.entries(files)) {
    if (!/\.(m?[jt]s|cjs)$/.test(file)) continue;
    for (const m of text.matchAll(/(?:\b\w+|\))\s*\.(?:use|lazyUse|route|register)\(\s*(?:["'`](\/[^"'`]*)["'`]|([A-Z][A-Z0-9_]{2,}))\s*,\s*(?:require\(\s*["']([^"']+)["']\s*\)|(\w+))/g)) {
      const [, literal, constant, required, ident] = m;
      const prefix = literal ?? constantPath(constant);
      let spec = required;
      if (!spec && ident) {
        spec = (text.match(new RegExp(`import\\s+${ident}\\s+from\\s+["']([^"']+)["']`))?.[1]
          ?? text.match(new RegExp(`(?:const|let|var)\\s+${ident}\\s*=\\s*require\\(\\s*["']([^"']+)["']`))?.[1]) ?? "";
      }
      const target = spec && resolve(file, spec);
      if (target && !direct.has(target)) direct.set(target, { prefix, from: file });
      // const api = Router().use(articles).use(users); ... Router().use("/api", api): each chained router gets the prefix
      if (!target && ident) {
        const chain = text.match(new RegExp(`(?:const|let|var)\\s+${ident}\\s*=\\s*(?:express\\.)?Router\\(\\)([\\s\\S]*?);`))?.[1] ?? "";
        for (const u of chain.matchAll(/\.use\(\s*(\w+)\s*\)/g)) {
          const s2 = text.match(new RegExp(`import\\s+${u[1]}\\s+from\\s+["']([^"']+)["']`))?.[1];
          const t2 = s2 && resolve(file, s2);
          if (t2 && !direct.has(t2)) direct.set(t2, { prefix, from: file });
        }
      }
    }
  }
  // mounted without a path of its own, app.use(routes()) or module.exports = require("./app"): same prefix as the
  // file that mounts it. Only where nothing above gave the file a path.
  for (const [file, text] of Object.entries(files)) {
    if (!/\.(m?[jt]s|cjs)$/.test(file)) continue;
    const specs = [...text.matchAll(/module\.exports\s*=\s*require\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]);
    for (const m of text.matchAll(/\.use\(\s*(\w+)(?:\(\s*\))?\s*\)/g)) {
      const spec = text.match(new RegExp(`import\\s+${m[1]}\\s+from\\s+["']([^"']+)["']`))?.[1]
        ?? text.match(new RegExp(`(?:const|let|var)\\s+${m[1]}\\s*=\\s*require\\(\\s*["']([^"']+)["']`))?.[1];
      if (spec) specs.push(spec);
    }
    for (const spec of specs) {
      const target = resolve(file, spec);
      if (target && target !== file && !direct.has(target)) direct.set(target, { prefix: "", from: file });
    }
  }
  const out = new Map<string, string>();
  const full = (f: string, depth = 0): string => {
    const d = direct.get(f);
    return d && depth < 6 ? joinPath(full(d.from, depth + 1), d.prefix) : "";
  };
  for (const f of direct.keys()) out.set(f, full(f));
  return out;
}
