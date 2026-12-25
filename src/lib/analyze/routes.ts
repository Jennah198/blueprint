/** Finds the URLs an app serves, from file names (Next.js) and from route declarations in code. */

export type Route = { method: string; path: string; file: string; kind: "page" | "api" };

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
  const out: Route[] = [];
  const seen = new Set<string>();
  const add = (r: Route) => {
    const k = `${r.method} ${r.path} ${r.file}`;
    if (!seen.has(k) && out.length < 400) { seen.add(k); out.push(r); }
  };

  for (const file of tree) {
    if (/node_modules\//.test(file)) continue;
    // Next.js App Router: app/**/page.tsx and app/**/route.ts
    let m = file.match(/(^|\/)app\/(?:.*\/)?(page|route)\.(t|j)sx?$/);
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
    m = file.match(/(^|\/)pages\/(.+)\.(t|j)sx?$/);
    if (m && files[file] !== undefined && !/(^|\/)_(app|document|error)$/.test(m[2])
      && /export\s+default|export\s+(async\s+)?function\s+handler/.test(files[file])) {
      const rel = m[2].replace(/(^|\/)index$/, "");
      const path = "/" + rel.split("/").filter(Boolean)
        .map((s) => s.replace(/^\[\[?\.\.\.(.+?)\]?\]$/, ":$1*").replace(/^\[(.+)\]$/, ":$1")).join("/");
      const isApi = rel === "api" || rel.startsWith("api/");
      add({ method: isApi ? "ANY" : "PAGE", path, file, kind: isApi ? "api" : "page" });
    }
  }

  for (const [file, text] of Object.entries(files)) {
    if (/\.(t|j)sx?$|\.mjs$|\.cjs$/.test(file)) {
      // Express / Fastify / Hono / Koa-router:  app.get("/x", ...), router.post('/y', ...)
      for (const x of text.matchAll(/\b(app|router|server|api|route|r|fastify|hono)\.(get|post|put|patch|delete|all)\(\s*["'`](\/[^"'`]*)["'`]/g)) {
        add({ method: x[2].toUpperCase(), path: x[3], file, kind: "api" });
      }
    } else if (file.endsWith(".py")) {
      // FastAPI / Flask:  @app.get("/x"), @router.post("/y"), @app.route("/z", methods=[...])
      for (const x of text.matchAll(/@\w+\.(get|post|put|patch|delete|route|api_route|websocket)\(\s*["']([^"']*)["']([^)]*)\)/g)) {
        let method = x[1].toUpperCase();
        if (method === "ROUTE" || method === "API_ROUTE") {
          const ms = x[3].match(/methods\s*=\s*\[([^\]]*)\]/);
          method = ms ? ms[1].replace(/["'\s]/g, "").toUpperCase() || "GET" : "GET";
        }
        add({ method, path: x[2] || "/", file, kind: "api" });
      }
      // Django urls.py:  path("x/", view), re_path(r"^y$", view)
      if (/urls\.py$/.test(file)) {
        for (const x of text.matchAll(/\b(?:re_)?path\(\s*r?["']([^"']*)["']\s*,\s*([\w.]+(?:\.as_view\(\))?|include\([^)]*\))/g)) {
          add({ method: x[2].startsWith("include") ? "INCLUDE" : "ANY", path: "/" + x[1].replace(/^\^|\$$/g, ""), file, kind: "api" });
        }
      }
      // python-telegram-bot / aiogram command handlers count as "routes" of a bot
      for (const x of text.matchAll(/CommandHandler\(\s*["'](\w+)["']/g)) add({ method: "BOT", path: "/" + x[1], file, kind: "api" });
    } else if (file.endsWith(".go")) {
      for (const x of text.matchAll(/\.(GET|POST|PUT|PATCH|DELETE|Get|Post|Put|Patch|Delete|HandleFunc|Handle)\(\s*"(\/[^"]*)"/g)) {
        const method = /^Handle/.test(x[1]) ? "ANY" : x[1].toUpperCase();
        add({ method, path: x[2], file, kind: "api" });
      }
    }
  }
  return out.filter((r) => HTTP.includes(r.method.toLowerCase()) ? r.method !== "USE" : true);
}
