/**
 * Route detection for Spring (Java/Kotlin), ASP.NET Core (C#), Ruby on Rails and Laravel (PHP).
 * Each returns routes with their full path; `declared` keeps the path as written next to the handler
 * when a prefix was added. Kept apart from routes.ts because each framework has its own small grammar.
 */
import type { Route } from "./routes";
import { matchBlock, topLevelEntries } from "./schema";

const join = (a: string, b: string): string => {
  const parts = [a, b].map((p) => p.replace(/^\/+|\/+$/g, "")).filter(Boolean);
  return "/" + parts.join("/");
};

const firstString = (args: string | undefined): string | null => {
  if (!args) return null;
  // value = "x", path = "x", "x", {"x", "y"} -> the first string literal
  const m = args.match(/(?:\b(?:value|path)\s*=\s*)?\{?\s*"([^"]*)"/);
  return m ? m[1] : null;
};

// ---- Spring -----------------------------------------------------------------------------------------

/** @RequestMapping on the class gives the prefix; @GetMapping("x") etc. on methods give the routes. */
export function springRoutes(file: string, text: string, contextPath = ""): Route[] {
  if (!/@(Rest)?Controller\b/.test(text)) return [];
  const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  const classAt = code.search(/\b(class|interface)\s+\w+/);
  const head = classAt >= 0 ? code.slice(0, classAt) : "";
  const body = classAt >= 0 ? code.slice(classAt) : code;
  const prefix = join(contextPath, firstString(head.match(/@RequestMapping\s*\(([^)]*)\)/)?.[1]) ?? "");
  const out: Route[] = [];
  for (const m of body.matchAll(/@(Get|Post|Put|Patch|Delete|Request)Mapping\b(?:\s*\(([^)]*)\))?/g)) {
    const [, verb, args] = m;
    let methods = [verb.toUpperCase()];
    if (verb === "Request") {
      // method = RequestMethod.POST, method = {GET, POST}, or a static import: method = POST
      const list = (args ?? "").match(/\bmethod\s*=\s*(\{[^}]*\}|[\w.]+)/)?.[1] ?? "";
      const ms = [...list.matchAll(/\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g)].map((x) => x[1]);
      methods = ms.length ? ms : ["ANY"];
    }
    const declared = firstString(args) ?? "";
    const path = join(prefix, declared);
    for (const method of methods) out.push({ method, path, file, kind: "api", ...(prefix !== "/" ? { declared: declared ? "/" + declared.replace(/^\//, "") : "/" } : {}) });
  }
  return out;
}

/** server.servlet.context-path in application.properties / .yml prefixes every Spring route. */
export function springContextPath(files: Record<string, string>): string {
  for (const [file, text] of Object.entries(files)) {
    if (!/(^|\/)application(-\w+)?\.(properties|ya?ml)$/.test(file) || /-(test|dev)\./.test(file)) continue;
    const m = text.match(/server\.servlet\.context-path\s*[=:]\s*["']?(\/[\w/-]*)/) ?? text.match(/context-path\s*:\s*["']?(\/[\w/-]*)/);
    if (m) return m[1];
  }
  return "";
}

// ---- ASP.NET Core -----------------------------------------------------------------------------------

/** [Route("x")] on a controller plus [HttpGet("y")] on its actions, and minimal APIs (app.MapGet). */
export function aspnetRoutes(file: string, text: string): Route[] {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  const out: Route[] = [];
  // controllers: one class at a time, so each action gets its own controller's prefix
  // a controller is a class named ...Controller (POCO controllers need no base class) or one deriving from Controller/ControllerBase
  const classes = [...code.matchAll(/class\s+(\w+)\b([^{;]*)/g)]
    .filter((c) => /Controller$/.test(c[1]) || /:\s*[\w.<>, ]*\bController(Base)?\b/.test(c[2]))
    .map((c) => Object.assign(c, { 1: c[1].replace(/Controller$/, "") }));
  for (let i = 0; i < classes.length; i++) {
    const c = classes[i];
    const start = c.index!;
    const end = i + 1 < classes.length ? classes[i + 1].index! : code.length;
    const prevEnd = i > 0 ? classes[i - 1].index! : 0;
    const attrs = code.slice(prevEnd, start).split(/[;}]/).pop() ?? "";
    const name = c[1];
    const template = (t: string) => t.replace(/\[controller\]/gi, name).replace(/\[action\]/gi, "action").replace(/:\w+(\(\w*\))?(?=})/g, "");
    const routeAttr = attrs.match(/\[Route\(\s*"([^"]*)"/);
    const prefix = routeAttr ? template(routeAttr[1]) : "";
    const body = code.slice(start, end);
    for (const m of body.matchAll(/\[Http(Get|Post|Put|Patch|Delete)(?:\(\s*"([^"]*)"[^)]*\))?\]/g)) {
      const declared = m[2] !== undefined ? template(m[2]) : "";
      // a template starting with "/" or "~/" ignores the controller's prefix
      const absolute = /^~?\//.test(declared);
      const path = absolute ? join("", declared.replace(/^~/, "")) : join(prefix, declared);
      out.push({ method: m[1].toUpperCase(), path, file, kind: "api", ...(prefix && !absolute ? { declared: "/" + declared } : {}) });
    }
  }
  // minimal APIs: var api = app.MapGroup("/api"); api.MapGet("/items", ...)
  const groups = new Map<string, string>();
  for (const g of code.matchAll(/(\w+)\s*=\s*(\w+)\.MapGroup\(\s*"([^"]*)"/g)) groups.set(g[1], join(groups.get(g[2]) ?? "", g[3]));
  for (const m of code.matchAll(/(\w+)\.Map(Get|Post|Put|Patch|Delete)\(\s*"([^"]*)"/g)) {
    const prefix = groups.get(m[1]) ?? "";
    out.push({ method: m[2].toUpperCase(), path: join(prefix, m[3]), file, kind: "api", ...(prefix ? { declared: join("", m[3]) } : {}) });
  }
  return out;
}

// ---- Ruby on Rails ----------------------------------------------------------------------------------

const RESOURCES_ACTIONS: [string, string, "collection" | "member" | "new" | "edit"][] = [
  ["index", "GET", "collection"], ["create", "POST", "collection"], ["new", "GET", "new"],
  ["show", "GET", "member"], ["edit", "GET", "edit"], ["update", "PATCH,PUT", "member"], ["destroy", "DELETE", "member"],
];
const RESOURCE_ACTIONS: [string, string, "member" | "new" | "edit"][] = [
  ["create", "POST", "member"], ["new", "GET", "new"], ["show", "GET", "member"], ["edit", "GET", "edit"],
  ["update", "PATCH,PUT", "member"], ["destroy", "DELETE", "member"],
];

const syms = (s: string | undefined): string[] => (s ?? "").match(/\w+/g) ?? [];

function pickActions<T extends [string, ...unknown[]]>(all: T[], line: string): T[] {
  const only = line.match(/only:\s*(\[[^\]]*\]|:\w+)/)?.[1];
  const except = line.match(/except:\s*(\[[^\]]*\]|:\w+)/)?.[1];
  if (only) return all.filter((a) => syms(only).includes(a[0]));
  if (except) return all.filter((a) => !syms(except).includes(a[0]));
  return all;
}

type Frame = { member: string; collection: string; nested: string; inside: "plain" | "resources" | "member" | "collection" };

/**
 * config/routes.rb: scope / namespace prefixes, resources and resource (with only/except, param:,
 * nesting, member and collection blocks), plain verb routes and root. Devise routes are added only
 * when the model's `devise` line was read, so they're never guessed.
 */
export function railsRoutes(file: string, text: string, deviseModules: string[] = []): Route[] {
  const out: Route[] = [];
  const add = (methods: string, path: string) => { for (const m of methods.split(",")) out.push({ method: m, path: path || "/", file, kind: "api" }); };
  const root: Frame = { member: "", collection: "", nested: "", inside: "plain" };
  const stack: Frame[] = [root];
  const top = () => stack[stack.length - 1];
  // where a route declared at this level is served
  const base = () => { const f = top(); return f.inside === "member" ? f.member : f.inside === "collection" ? f.collection : f.inside === "resources" ? f.nested : f.collection; };

  // a statement that ends in a comma or an open bracket carries on to the next line
  const lines: string[] = [];
  for (const raw of text.split("\n")) {
    const line = stripRubyComment(raw).trim();
    const prev = lines[lines.length - 1];
    if (prev !== undefined && /[,({[]$/.test(prev) && !/\bdo(\s*\|[^|]*\|)?$/.test(prev)) lines[lines.length - 1] = `${prev} ${line}`;
    else lines.push(line);
  }
  for (const line of lines) {
    if (!line) continue;
    const opens = /\bdo(\s*\|[^|]*\|)?\s*$/.test(line);
    if (/^end\b/.test(line)) { if (stack.length > 1) stack.pop(); continue; }
    let pushed: Frame | null = null;
    let m: RegExpMatchArray | null;

    if ((m = line.match(/^(scope|namespace)\b\s*(?:\(?\s*)?(?::(\w+)|["']([^"']*)["'])?(.*)$/))) {
      const [, kind, sym, str, rest] = m;
      const path = kind === "namespace" ? sym ?? str ?? "" : rest.match(/path:\s*["']([^"']*)["']/)?.[1] ?? (sym ?? str ?? "");
      const p = join(base(), path);
      pushed = { member: p, collection: p, nested: p, inside: "plain" };
    } else if ((m = line.match(/^resources\s+((?::\w+\s*,?\s*)+)(.*)$/))) {
      const names = syms(m[1]);
      const opts = m[2];
      const param = opts.match(/param:\s*:(\w+)/)?.[1] ?? "id";
      const pathOpt = opts.match(/path:\s*["']([^"']*)["']/)?.[1];
      for (const name of names) {
        const coll = join(base(), pathOpt ?? name);
        const member = `${coll}/:${param}`;
        for (const [, verb, where] of pickActions(RESOURCES_ACTIONS, opts)) add(verb, where === "collection" ? coll : where === "member" ? member : where === "new" ? `${coll}/new` : `${member}/edit`);
        if (opens) pushed = { member, collection: coll, nested: `${coll}/:${name.replace(/s$/, "")}_${param}`, inside: "resources" };
      }
    } else if ((m = line.match(/^resource\s+:(\w+)(.*)$/))) {
      const p = join(base(), m[2].match(/path:\s*["']([^"']*)["']/)?.[1] ?? m[1]);
      for (const [, verb, where] of pickActions(RESOURCE_ACTIONS, m[2])) add(verb, where === "member" ? p : where === "new" ? `${p}/new` : `${p}/edit`);
      if (opens) pushed = { member: p, collection: p, nested: p, inside: "resources" };
    } else if (/^member\b/.test(line) && opens) {
      pushed = { ...top(), inside: "member" };
    } else if (/^collection\b/.test(line) && opens) {
      pushed = { ...top(), inside: "collection" };
    } else if ((m = line.match(/^(get|post|put|patch|delete|match)\s*\(?\s*(?::(\w+)|["']([^"']*)["'])(.*)$/))) {
      const [, verb, sym, str, rest] = m;
      let path = (sym ?? str ?? "").replace(/\s*=>.*$/, "");
      const on = rest.match(/on:\s*:(member|collection)/)?.[1];
      const f = top();
      const at = on === "member" ? f.member : on === "collection" ? f.collection : base();
      path = join(at, path);
      const methods = verb === "match" ? (syms(rest.match(/via:\s*(\[[^\]]*\]|:\w+)/)?.[1]).map((v) => v.toUpperCase()).join(",") || "ANY") : verb.toUpperCase();
      add(methods, path);
    } else if (/^root\b/.test(line)) {
      add("GET", base() || "/");
    } else if ((m = line.match(/^devise_for\s+:(\w+)(.*)$/))) {
      const p = join(base(), m[2].match(/path:\s*["']([^"']*)["']/)?.[1] ?? m[1]);
      const names = m[2].match(/path_names:\s*\{([^}]*)\}/)?.[1] ?? "";
      const named = (k: string, d: string) => names.match(new RegExp(`${k}:\\s*:?["']?(\\w+)`))?.[1] ?? d;
      if (deviseModules.includes("database_authenticatable")) { add("POST", `${p}/${named("sign_in", "sign_in")}`); add("DELETE", `${p}/${named("sign_out", "sign_out")}`); }
      if (deviseModules.includes("registerable")) { add("POST", p); add("PATCH,PUT", p); add("DELETE", p); }
      if (deviseModules.includes("recoverable")) { add("POST", `${p}/password`); add("PATCH,PUT", `${p}/password`); }
    } else if (opens) {
      pushed = { ...top() }; // constraints, concern, defaults... keep the same paths
    }
    if (opens) stack.push(pushed ?? { ...top() });
  }
  return out;
}

/** Removes a trailing # comment, leaving a # inside a string ("home#index") alone. */
function stripRubyComment(line: string): string {
  let quote = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) { if (c === "\\") i++; else if (c === quote) quote = ""; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === "#") return line.slice(0, i);
  }
  return line;
}

/** The modules named on a model's `devise` line (app/models/user.rb), when that file was read. */
export function deviseModules(files: Record<string, string>): string[] {
  for (const [file, text] of Object.entries(files)) {
    if (!/(^|\/)app\/models\/.+\.rb$/.test(file)) continue;
    const m = text.match(/^\s*devise\s+([^\n]+(?:\n\s+[^\n]+)*)/m);
    if (m) return syms(m[1]).filter((s) => !/^(and|do)$/.test(s));
  }
  return [];
}

// ---- Laravel ----------------------------------------------------------------------------------------

const LARAVEL_RESOURCE: [string, string, "collection" | "member" | "create" | "edit"][] = [
  ["index", "GET", "collection"], ["create", "GET", "create"], ["store", "POST", "collection"], ["show", "GET", "member"],
  ["edit", "GET", "edit"], ["update", "PUT,PATCH", "member"], ["destroy", "DELETE", "member"],
];

const singular = (w: string) => w.replace(/ies$/, "y").replace(/(ss|us)$/, "$1").replace(/s$/, "");

/** Finds the body of the closure that starts at the first "{" after `from`, by counting braces. */
function closureBody(text: string, from: number): { body: string; end: number } | null {
  const open = text.indexOf("{", from);
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return { body: text.slice(open + 1, i), end: i + 1 };
  }
  return null;
}

/**
 * routes/api.php (served under /api) and routes/web.php: Route::get/post/..., Route::match,
 * Route::resource / apiResource with only/except, and groups with a prefix, both
 * Route::group(['prefix' => 'x'], function () {...}) and Route::prefix('x')->group(function () {...}).
 */
export function laravelRoutes(file: string, text: string, prefix = /(^|\/)routes\/api\.php$/.test(file) ? "/api" : ""): Route[] {
  const out: Route[] = [];
  const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1").replace(/#[^\n]*/g, "");
  walk(code, prefix);
  return out;

  function walk(src: string, pre: string) {
    // groups first: handle their bodies with the longer prefix, then blank them out
    let rest = src;
    const patterns = [
      // Route::group(['prefix' => 'v1', 'middleware' => ['auth']], function () { ... })
      /Route::group\s*\(\s*\[((?:[^[\]]|\[[^\]]*\])*)\]\s*,\s*(?:static\s+)?function\s*\(/g,
      // Route::prefix('v1')->middleware('auth')->group(function () { ... })
      /Route::((?:\w+\((?:[^()]|\([^()]*\))*\)\s*->\s*)+)group\s*\(\s*(?:static\s+)?function\s*\(/g,
    ];
    for (const re of patterns) {
      for (let m = re.exec(rest); m; m = re.exec(rest)) {
        const opts = m[1] ?? "";
        const p = opts.match(/['"]prefix['"]\s*=>\s*['"]([^'"]*)['"]/)?.[1] ?? opts.match(/prefix\(\s*['"]([^'"]*)['"]/)?.[1] ?? "";
        const block = closureBody(rest, m.index + m[0].length);
        if (!block) break;
        walk(block.body, join(pre, p));
        rest = rest.slice(0, m.index) + " ".repeat(block.end - m.index) + rest.slice(block.end);
        re.lastIndex = 0;
      }
    }
    for (const m of rest.matchAll(/Route::(get|post|put|patch|delete|options|any)\(\s*['"]([^'"]*)['"]/g)) {
      out.push({ method: m[1] === "any" ? "ANY" : m[1].toUpperCase(), path: join(pre, m[2]), file, kind: "api", ...(pre ? { declared: join("", m[2]) } : {}) });
    }
    for (const m of rest.matchAll(/Route::match\(\s*\[([^\]]*)\]\s*,\s*['"]([^'"]*)['"]/g)) {
      const methods = (m[1].match(/\w+/g) ?? []).map((v) => v.toUpperCase());
      for (const method of methods) out.push({ method, path: join(pre, m[2]), file, kind: "api", ...(pre ? { declared: join("", m[2]) } : {}) });
    }
    for (const m of rest.matchAll(/Route::(resource|apiResource)\(\s*['"]([^'"]*)['"]\s*,[^;]*;/g)) {
      const [stmt, kind, name] = m;
      const only = stmt.match(/['"]only['"]\s*=>\s*\[([^\]]*)\]|->only\(\s*\[?([^\])]*)/);
      const except = stmt.match(/['"]except['"]\s*=>\s*\[([^\]]*)\]|->except\(\s*\[?([^\])]*)/);
      let actions = LARAVEL_RESOURCE.filter((a) => kind === "resource" || (a[0] !== "create" && a[0] !== "edit"));
      if (only) { const keep: string[] = (only[1] ?? only[2]).match(/\w+/g) ?? []; actions = actions.filter((a) => keep.includes(a[0])); }
      if (except) { const drop: string[] = (except[1] ?? except[2]).match(/\w+/g) ?? []; actions = actions.filter((a) => !drop.includes(a[0])); }
      const coll = join(pre, name);
      const last = name.split("/").pop() ?? name;
      const member = `${coll}/{${singular(last.replace(/[{}]/g, ""))}}`;
      for (const [, verbs, where] of actions) {
        const path = where === "collection" ? coll : where === "member" ? member : where === "create" ? `${coll}/create` : `${member}/edit`;
        for (const method of verbs.split(",")) out.push({ method, path, file, kind: "api" });
      }
    }
  }
}

// ---- NestJS -----------------------------------------------------------------------------------------

/** app.setGlobalPrefix('api') in main.ts prefixes every NestJS route. */
export function nestGlobalPrefix(files: Record<string, string>): string {
  for (const [file, text] of Object.entries(files)) {
    if (!/\.(t|j)s$/.test(file) || /\.(spec|test)\./.test(file)) continue;
    const m = text.match(/\.setGlobalPrefix\(\s*['"`]([^'"`]*)['"`]/);
    if (m) return m[1];
  }
  return "";
}

/** @Controller('articles') on the class plus @Get(':slug') & co on its methods. */
export function nestRoutes(file: string, text: string, globalPrefix = ""): Route[] {
  if (!/@Controller\s*\(/.test(text)) return [];
  const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
  const out: Route[] = [];
  const ctrls = [...code.matchAll(/@Controller\s*\(\s*([^)]*)\)/g)];
  for (let i = 0; i < ctrls.length; i++) {
    const c = ctrls[i];
    const end = i + 1 < ctrls.length ? ctrls[i + 1].index! : code.length;
    const arg = c[1];
    // @Controller('x'), @Controller(['x']) or @Controller({ path: 'x', version: '1' })
    const base = arg.match(/path\s*:\s*['"`]([^'"`]*)['"`]/)?.[1] ?? arg.match(/^\s*\[?\s*['"`]([^'"`]*)['"`]/)?.[1] ?? "";
    const prefix = join(globalPrefix, base);
    for (const m of code.slice(c.index!, end).matchAll(/@(Get|Post|Put|Patch|Delete|Options|Head|All)\s*\(\s*(?:\[?\s*['"`]([^'"`]*)['"`])?[^)]*\)/g)) {
      const method = m[1] === "All" ? "ANY" : m[1].toUpperCase();
      const declared = m[2] ?? "";
      out.push({ method, path: join(prefix, declared), file, kind: "api", ...(prefix !== "/" ? { declared: join("", declared) } : {}) });
    }
  }
  return out;
}

// ---- single-page app routers ------------------------------------------------------------------------

const page = (path: string, file: string): Route => ({ method: "PAGE", path: path || "/", file, kind: "page" });
const relJoin = (parent: string, p: string) => (p.startsWith("/") ? join("", p) : join(parent, p));
const strOf = (v: string | undefined) => v?.match(/^['"`]([^'"`]*)['"`]/)?.[1];

type Lazy = { files: Record<string, string>; consumed: Set<string> };

const stripComments = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

/** The route arrays declared in a file: createBrowserRouter([...]), routes: [...], const routes: Routes = [...]. */
function routeArrays(code: string): string[] {
  const out: string[] = [];
  for (const m of code.matchAll(/(?:create(?:Browser|Hash|Memory)Router|useRoutes|RouterModule\.for(?:Root|Child)|provideRouter)\s*\(\s*(?=\[)|\broutes\s*:\s*(?=\[)|(?:const|let|export\s+const)\s+\w*[rR]outes\w*\s*(?::\s*[\w.[\]<>]+\s*)?=\s*(?=\[)/g)) {
    const arr = matchBlock(code, m.index! + m[0].length);
    if (arr?.startsWith("[") && /\bpath\s*:/.test(arr)) out.push(arr);
  }
  return out;
}

/** Resolves import('./features/profile/profile.routes') from `from` to a file that was read. */
function resolveImport(from: string, spec: string, files: Record<string, string>): string | undefined {
  if (!spec.startsWith(".")) return undefined;
  const parts = from.split("/").slice(0, -1);
  for (const s of spec.split("/")) { if (s === "..") parts.pop(); else if (s !== ".") parts.push(s); }
  const base = parts.join("/");
  return [base, ...[".ts", ".js", ".tsx", ".jsx", "/index.ts", "/index.js"].map((e) => base + e)].find((p) => files[p] !== undefined && !/\/$/.test(p) && /\.(t|j)sx?$/.test(p));
}

/** Route objects: [{ path: 'a', children: [{ path: 'b' }] }] as used by React Router, Vue Router and Angular. */
function walkRouteArray(arr: string, parent: string, file: string, out: Route[], depth = 0, lazy?: Lazy) {
  if (depth > 6) return;
  const inner = arr.slice(1, -1);
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] !== "{") continue;
    const obj = matchBlock(inner, i);
    if (!obj) break;
    i += obj.length - 1;
    const entries = topLevelEntries(obj);
    const get = (k: string) => entries.find((e) => e.key === k)?.value;
    const raw = strOf(get("path"));
    const index = /^true$/.test(get("index") ?? "");
    const here = raw !== undefined ? relJoin(parent, raw) : parent;
    const shows = /\b(component|element|loadComponent|loadChildren|lazy|Component|redirectTo|redirect|components)\b/.test(obj);
    if ((raw !== undefined || index) && shows && !/^\*\*?$|^:pathMatch|^\(\.\*\)/.test(raw ?? "")) {
      if (!get("redirectTo") && !get("redirect")) out.push(page(here, file));
    }
    const kids = get("children");
    if (kids?.startsWith("[")) walkRouteArray(kids, here, file, out, depth + 1, lazy);
    // Angular lazy routes: loadChildren: () => import('./features/profile/profile.routes')
    const spec = get("loadChildren")?.match(/import\(\s*['"`]([^'"`]+)['"`]/)?.[1];
    const target = spec && lazy ? resolveImport(file, spec, lazy.files) : undefined;
    if (target && !lazy!.consumed.has(target)) {
      lazy!.consumed.add(target);
      for (const a of routeArrays(stripComments(lazy!.files[target]))) walkRouteArray(a, here, target, out, depth + 1, lazy);
    }
  }
}

/** JSX <Route path="x" ...> with nesting (React Router 5 and 6), and route-object arrays. */
export function spaRoutes(file: string, text: string, lazy?: Lazy): Route[] {
  const out: Route[] = [];
  const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
  if (/<Route\b/.test(code)) {
    const stack: string[] = [""];
    for (const t of code.matchAll(/<Route\b((?:[^>"'{}]|"[^"]*"|'[^']*'|\{(?:[^{}]|\{[^{}]*\})*\})*?)(\/?)>|<\/Route>/g)) {
      if (t[0] === "</Route>") { if (stack.length > 1) stack.pop(); continue; }
      const attrs = t[1] ?? "";
      const raw = attrs.match(/\bpath\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*['"`]([^'"`]*)['"`]\s*\})/);
      const p = raw ? raw[1] ?? raw[2] ?? raw[3] : undefined;
      const parent = stack[stack.length - 1];
      const here = p !== undefined ? relJoin(parent, p) : parent;
      const shows = /\b(element|component|render|Component|lazy)\s*=/.test(attrs) || /\bindex\b/.test(attrs);
      if ((p !== undefined || /\bindex\b/.test(attrs)) && shows && p !== "*") out.push(page(here, file));
      if (t[2] !== "/") stack.push(here);
    }
  }
  // route-object arrays: createBrowserRouter([...]), useRoutes([...]), new VueRouter({ routes: [...] }), Angular Routes
  for (const arr of routeArrays(code)) walkRouteArray(arr, "", file, out, 0, lazy);
  // TanStack Router: createFileRoute('/posts/$postId')
  for (const m of code.matchAll(/create(?:File|Lazy)?Route\(\s*['"`](\/[^'"`]*)['"`]\s*\)/g)) {
    const path = m[1].replace(/\/_[^/]+/g, "").replace(/\$([A-Za-z_]\w*)/g, ":$1").replace(/\/\$$/, "/*").replace(/\/$/, "");
    out.push(page(path, file));
  }
  return out;
}

/**
 * File-based routers, from the file tree alone: SvelteKit (src/routes/**\/+page.svelte), Nuxt
 * (pages/**\/*.vue), and Remix / React Router 7 (app/routes/posts.$id.tsx).
 */
export function fileRouterPage(file: string, remix: boolean): Route | null {
  const seg = (s: string) => s.replace(/^\[\[?\.\.\.(\w+)\]?\]$/, ":$1*").replace(/^\[\[(\w+)\]\]$/, ":$1?").replace(/\[(\w+)(?:=\w+)?\]/g, ":$1");
  let m = file.match(/(?:^|\/)src\/routes\/(.*?)\/?\+page\.svelte$/);
  if (m) return page("/" + m[1].split("/").filter((s) => s && !/^\(.*\)$/.test(s)).map(seg).join("/"), file);
  m = file.match(/(?:^|\/)pages\/(.+)\.vue$/);
  if (m && !/(^|\/)components?\//.test(file)) {
    const parts = m[1].split("/").filter((s) => !/^\(.*\)$/.test(s));
    if (parts[parts.length - 1] === "index") parts.pop();
    return page("/" + parts.map(seg).join("/"), file);
  }
  m = remix ? file.match(/(?:^|\/)app\/routes\/([^/]+?)(?:\/route)?\.(t|j)sx?$/) : null;
  if (m) {
    const parts = m[1].split(".").filter((s) => s !== "_index" && !/^_/.test(s) && s !== "index" && s !== "route")
      .map((s) => s.replace(/_$/, "").replace(/^\(\$(\w+)\)$/, ":$1?").replace(/^\$(\w+)$/, ":$1").replace(/^\$$/, "*").replace(/^\[(.+)\]$/, "$1"));
    if (/^(root|entry\.)/.test(m[1])) return null;
    return page("/" + parts.join("/"), file);
  }
  return null;
}

// ---- Go: route groups handed to another function ----------------------------------------------------

/**
 * main.go often does `articles.Register(v1.Group("/articles"))`, and the routes inside Register are
 * relative to that group. Returns, per function name, the prefixes it was given (a function can be
 * registered under more than one).
 */
export function goMounts(files: Record<string, string>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const quals = new Map<string, Set<string>>(); // which packages a function of this name is called from: lfs.RegisterRoutes, v1.RegisterRoutes
  const add = (key: string, prefix: string) => { const l = out.get(key) ?? []; if (!l.includes(prefix)) l.push(prefix); out.set(key, l); };
  const put = (pkg: string | undefined, fn: string, prefix: string) => { add(fn, prefix); if (pkg) add(`${pkg}.${fn}`, prefix); };
  for (const [file, text] of Object.entries(files)) {
    if (!file.endsWith(".go") || /_test\.go$/.test(file)) continue;
    for (const c of text.matchAll(/\b(\w+)\.([A-Z]\w*)\(/g)) quals.set(c[2], (quals.get(c[2]) ?? new Set()).add(c[1]));
    const groups = goGroups(text);
    // Register(v1.Group("/users")) and pkg.Register(r.Group("/x"))
    for (const c of text.matchAll(/(?:\b(\w+)\.)?\b([A-Z]\w*|[a-z]\w*)\(\s*(\w+)\.Group\(\s*"([^"]*)"\s*\)\s*\)/g)) {
      if (/^(Group|Use|Handle)$/.test(c[2])) continue;
      put(c[1], c[2], join(groups.get(c[3]) ?? "", c[4]));
    }
    // Register(v1) with v1 a known group
    for (const c of text.matchAll(/(?:\b(\w+)\.)?\b(\w+)\(\s*(\w+)\s*\)/g)) {
      const prefix = groups.get(c[3]);
      if (prefix && !/^(Group|Use|Run|len|append|Handle|Static)$/.test(c[2])) put(c[1], c[2], prefix);
    }
    // f.Group("/lfs", func() { lfs.RegisterRoutes(logger, f) })
    const closures = goClosures(text);
    for (const g of closures) {
      for (const c of text.slice(g.start, g.end).matchAll(/(?:\b(\w+)\.)?\b([A-Za-z]\w*)\(([^\n]*)\)\s*(?=\n|$)/g)) {
        if (/^(Group|Route|Use|Get|Post|Put|Patch|Delete|Combo|Handle|HandleFunc|Mount|func)$/.test(c[2])) continue;
        const at = goPrefixAt(closures, g.start + c.index);
        if (at.inner === g && c[3].split(",").some((x) => at.names.has(x.trim()))) put(c[1], c[2], at.prefix);
      }
    }
  }
  // two packages with a function of the same name: only the package can tell them apart
  for (const [fn, q] of quals) if (q.size > 1) out.delete(fn);
  return out;
}

const goGroups = (text: string) => {
  const groups = new Map<string, string>();
  for (const g of text.matchAll(/(\w+)\s*:?=\s*(\w+)\.Group\(\s*"([^"]*)"/g)) groups.set(g[1], join(groups.get(g[2]) ?? "", g[3]));
  return groups;
};

type GoClosure = { start: number; end: number; prefix: string; receiver: string; param: string };

/** Groups written as nested functions: f.Group("/users", func() { ... }) in Flamego, r.Route("/users", func(r chi.Router) { ... }) in Chi. */
function goClosures(text: string): GoClosure[] {
  const out: GoClosure[] = [];
  for (const m of text.matchAll(/\b(\w+)\.(?:Group|Route)\(\s*"([^"]*)"\s*,\s*func\(\s*(\w*)/g)) {
    const open = text.indexOf("(", m.index);
    const block = matchBlock(text, open);
    if (block) out.push({ start: open, end: open + block.length, prefix: m[2], receiver: m[1], param: m[3] });
  }
  return out;
}

function goPrefixAt(closures: GoClosure[], at: number): { prefix: string; names: Set<string>; root?: string; inner?: GoClosure } {
  const around = closures.filter((c) => c.start < at && at < c.end).sort((a, b) => a.start - b.start);
  return {
    prefix: around.reduce((p, c) => join(p, c.prefix), ""), names: new Set(around.flatMap((c) => [c.receiver, c.param]).filter(Boolean)),
    root: around[0]?.receiver, inner: around[around.length - 1],
  };
}

/** The function a route line sits in, and the name of its router parameter: func Register(log *Logger, router *gin.RouterGroup). */
export function goEnclosing(text: string, at: number): { fn: string; param: string } | null {
  let best: { fn: string; param: string } | null = null;
  for (const f of text.slice(0, at).matchAll(/\nfunc\s+(?:\([^)]*\)\s*)?(\w+)\s*\(([^)]*)\)/g)) {
    const p = f[2].match(/(\w+)\s+\*?[\w.]*(?:RouterGroup|Engine|Group|Router|Mux|ServeMux|App|Flame|Macaron|Echo)\b/);
    best = p ? { fn: f[1], param: p[1] } : null;
  }
  return best;
}

/** Gorilla subrouters, shared by the files of a folder: api.Users = api.Root.PathPrefix("/users").Subrouter() */
export function goSubrouters(files: Record<string, string>): Map<string, Map<string, string>> {
  const consts = new Map<string, string>();
  const go = Object.entries(files).filter(([p]) => p.endsWith(".go") && !p.endsWith("_test.go"));
  for (const [, t] of go) for (const m of t.matchAll(/^\s*(?:const\s+|var\s+)?(\w+)\s*(?:string\s*)?=\s*"(\/[^"]*)"/gm)) if (!consts.has(m[1])) consts.set(m[1], m[2]);
  const dirs = new Map<string, Map<string, string>>();
  for (const [file, t] of go) {
    const dir = file.slice(0, file.lastIndexOf("/") + 1);
    for (const m of t.matchAll(/([\w.]+)\s*:?=\s*([\w.]+)\.PathPrefix\(\s*(?:"([^"]*)"|([\w.]+))\s*\)\.Subrouter\(\)/g)) {
      const map = dirs.get(dir) ?? new Map<string, string>();
      dirs.set(dir, map);
      const last = (x: string) => x.split(".").pop()!;
      // a constant from a file that wasn't read is shown by its name, so the path isn't passed off as complete
      const own = m[3] ?? consts.get(last(m[4])) ?? `/{${last(m[4])}}`;
      map.set(last(m[1]), join(map.get(last(m[2])) ?? "", own));
    }
  }
  return dirs;
}

/** Go routes: Gin, Echo, Fiber, Chi, Gorilla, Flamego and the standard library. */
export function goRoutes(file: string, text: string, mounts: Map<string, string[]>, subrouters: Map<string, Map<string, string>>): Route[] {
  const out: Route[] = [];
  const groups = goGroups(text);
  const closures = goClosures(text);
  const subs = subrouters.get(file.slice(0, file.lastIndexOf("/") + 1));
  const pkg = text.match(/^package\s+(\w+)/m)?.[1];
  // {id:[0-9]+} is {id}; "/feed/" and "/feed" (Gin often declares both) are one route here
  const tidy = (p: string) => { const t = p.replace(/\{(\w+):(?:[^{}]|\{[^{}]*\})*\}/g, "{$1}"); return t.length > 1 ? t.replace(/\/+$/, "") || "/" : t || "/"; };
  const push = (method: string, declared: string, at: number, receiver: string) => {
    const c = goPrefixAt(closures, at);
    const inClosure = c.names.has(receiver);
    const root = inClosure ? c.root! : receiver;
    const known = groups.get(root) ?? subs?.get(root);
    // a router passed in from elsewhere: func Register(router *gin.RouterGroup) { router.GET("/feed", ...) }
    const enc = known === undefined ? goEnclosing(text, at) : null;
    const mounted = enc && enc.param === root ? mounts.get(`${pkg}.${enc.fn}`) ?? mounts.get(enc.fn) : undefined;
    // "" only makes sense under a group; other text ("Accept") is some other Get()
    if (!declared.startsWith("/") && (known === undefined && !mounted && !(inClosure && declared === ""))) return;
    for (const base of mounted?.length ? mounted : [known ?? ""]) {
      const prefix = inClosure ? join(base, c.prefix) : base;
      const path = tidy(prefix ? join(prefix, declared) : declared);
      out.push({ method, path, file, kind: "api", ...(prefix && prefix !== "/" ? { declared: tidy(declared) } : {}) });
    }
  };
  for (const x of text.matchAll(/(\w+)\.(GET|POST|PUT|PATCH|DELETE|Get|Post|Put|Patch|Delete|HandleFunc|Handle)\(\s*"([^"]*)"/g)) {
    if (!/^Handle/.test(x[2])) { push(x[2].toUpperCase(), x[3], x.index, x[1]); continue; }
    const std = x[3].match(/^(GET|POST|PUT|PATCH|DELETE|HEAD) (\/.*)$/); // Go 1.22: mux.HandleFunc("GET /users/{id}", ...)
    if (std) { push(std[1], std[2], x.index, x[1]); continue; }
    // Gorilla: .Handle("/x", h).Methods("GET", http.MethodPost)
    const open = text.indexOf("(", x.index);
    const end = open + (matchBlock(text, open)?.length ?? 1);
    const ms = text.slice(end, end + 200).match(/^\s*\.\s*Methods\(([^)]*)\)/)?.[1].match(/GET|POST|PUT|PATCH|DELETE|HEAD|Get|Post|Put|Patch|Delete|Head/g);
    for (const m of ms ?? ["ANY"]) push(m.toUpperCase(), x[3], x.index, x[1]);
  }
  // Flamego and Macaron: f.Combo("/keys").Get(list).Post(create)
  for (const x of text.matchAll(/(\w+)\.Combo\(\s*"([^"]*)"/g)) {
    let i = text.indexOf("(", x.index);
    for (;;) {
      i += matchBlock(text, i)?.length ?? text.length;
      const next = text.slice(i, i + 200).match(/^\s*\.\s*(\w+)(?=\()/);
      if (!next) break;
      if (/^(Get|Post|Put|Patch|Delete)$/.test(next[1])) push(next[1].toUpperCase(), x[2], x.index, x[1]);
      i += next[0].length;
    }
  }
  return out;
}

/** Phoenix (Elixir): scope "/api" do ... get "/users", UserController, :index ... resources "/posts", PostController ... end */
export function phoenixRoutes(file: string, text: string): Route[] {
  const out: Route[] = [];
  const stack: string[] = []; // the path each open do-block adds ("" for blocks that add none)
  const join = (p: string) => ("/" + [...stack, p].join("/")).replace(/\/{2,}/g, "/").replace(/(.)\/$/, "$1");
  // a call can run over several lines; join them so each statement is one line
  const lines = text.replace(/^\s*#.*$/gm, "").replace(/,\s*\n\s*/g, ", ").split("\n");
  for (const line of lines) {
    if (/^\s*end\b/.test(line)) { stack.pop(); continue; }
    const verb = line.match(/^\s*(get|post|put|patch|delete|live)[ (]+"([^"]*)"/);
    if (verb) out.push({ method: verb[1] === "live" ? "PAGE" : verb[1].toUpperCase(), path: join(verb[2]), file, kind: verb[1] === "live" ? "page" : "api" });
    const res = line.match(/^\s*resources[ (]+"([^"]*)"(.*)$/);
    const single = !!res && /singleton:\s*true/.test(res[2]);
    const id = single ? "" : "/:id";
    if (res) {
      const list = (k: string): string[] | undefined => res[2].match(new RegExp(`\\b${k}:\\s*\\[([^\\]]*)\\]`))?.[1].match(/\w+/g) ?? undefined;
      const only = list("only"), except: string[] = list("except") ?? [];
      const actions: [string, string, string][] = [["index", "GET", ""], ["new", "GET", "/new"], ["create", "POST", ""], ["show", "GET", id], ["edit", "GET", `${id}/edit`], ["update", "PATCH", id], ["delete", "DELETE", id]];
      for (const [name, method, tail] of actions) {
        if ((only && !only.includes(name)) || except.includes(name) || (single && name === "index")) continue;
        out.push({ method, path: join(res[1] + tail), file, kind: "api" });
      }
    }
    if (/\bdo\s*$/.test(line) || /\bfn\b.*->\s*$/.test(line)) {
      const scope = line.match(/^\s*scope[ (]+(?:path:\s*)?"([^"]*)"/)?.[1] ?? line.match(/^\s*scope\b.*\bpath:\s*"([^"]*)"/)?.[1];
      // resources "/posts" do resources "/comments" end: /posts/:post_id/comments
      stack.push(scope ?? (res ? res[1] + (single ? "" : `/:${res[1].split("/").pop()!.replace(/s$/, "")}_id`) : ""));
    }
  }
  return out;
}
