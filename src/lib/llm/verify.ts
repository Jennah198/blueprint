import type { Facts } from "../analyze";
import type { Evolution } from "../analyze/evolution";
import { locate, redact } from "./material";
import { cleanAnswer, known as knownIn } from "./prose";
import { routeKey } from "./route-key";
import type { SectionData, SectionId } from "./sections";

/**
 * Checks an AI answer against the repository before anyone sees it.
 *
 * The model is asked to stick to the material, but asking isn't enough, so every checkable claim is
 * tested against two things we know are true: the static facts (detected stack, routes, data model,
 * scanner findings) and the file text itself (quoted evidence must really appear in the file).
 * Ordinary sentences are checked too (prose.ts). Claims that fail are removed, or downgraded when they're still useful as an inference, and the
 * reader is told how many were removed and why.
 */

export type Checks = { checked: number; removed: number; adjusted: number; notes: string[] };

export { routeKey };

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export function verifySection<K extends SectionId>(section: K, input: SectionData<K>, facts: Facts, files: Record<string, string>, evolution?: Evolution): { data: SectionData<K>; checks: Checks } {
  const checks: Checks = { checked: 0, removed: 0, adjusted: 0, notes: [] };
  const note = (text: string) => { if (checks.notes.length < 8) checks.notes.push(text); };
  const exists = (p: string) => !!p && facts.tree.includes(p);
  const quoteFile = (quote: string, file?: string) => locate(quote, files, file && files[file] !== undefined ? file : undefined);

  /** Keep items that pass; count and explain the rest. */
  function keep<T>(items: T[], test: (x: T) => boolean | "adjusted", label: (x: T) => string, why: string): T[] {
    return items.filter((x) => {
      checks.checked++;
      const ok = test(x);
      if (ok === "adjusted") { checks.adjusted++; return true; }
      if (!ok) { checks.removed++; note(`${label(x)}: ${why}`); }
      return ok;
    });
  }

  const d = structuredClone(input) as Record<string, unknown> & SectionData<K>;

  // File paths written inside sentences ("the entry point backend/main.py ...") are checked too.
  const fixed = fixPathsInText(d, facts.tree, section !== "evolution"); // an old stage may really have used the other name
  for (const n of fixed) { checks.checked++; checks.adjusted++; note(n); }

  // Every sentence that names something which can be looked up.
  const tally = { checked: 0, removed: 0, notes: [] as string[] };
  const later = (stage: number) => new Set((evolution?.stages ?? []).slice(stage).flatMap((s) => s.tech).flatMap((t) => t.split(" / ")));
  cleanAnswer(d, knownIn(facts, files, evolution), tally, section === "evolution" ? later : undefined);
  checks.checked += tally.checked; checks.removed += tally.removed;
  for (const n of tally.notes) note(n);

  switch (section) {
    case "overview": {
      const o = d as unknown as SectionData<"overview">;
      const known = facts.stack.flatMap((s) => [key(s.name), key(s.id)]);
      const deps = new Set(facts.manifests.flatMap((m) => [...m.deps, ...m.devDeps]).map(key));
      o.stackReasons = keep(o.stackReasons, (t) => {
        const k = key(t.tech);
        return k.length >= 2 && (deps.has(k) || known.some((n) => n === k || (k.length >= 4 && (n.includes(k) || k.includes(n)))));
      }, (t) => `"${t.tech}"`, "not part of the detected stack, so it was left out");
      o.startHere = keep(o.startHere, (x) => exists(x.file), (x) => `Suggested file "${x.file || "(none)"}"`, "doesn't exist in the repository");
      break;
    }
    case "architecture": {
      const a = d as unknown as SectionData<"architecture">;
      // a component must have a real file, or be something the code shows the system uses
      const seen = new Set([...facts.architecture.nodes.map((n) => n.label), ...facts.stack.map((s) => s.name), ...facts.compose.flatMap((c) => [c.name, c.image ?? ""])]
        .flatMap((x) => x.toLowerCase().split(/[^a-z0-9]+/)).filter((w) => w.length > 3));
      a.components = keep(a.components, (c) => c.files.length > 0 || c.kind === "client" || /\b(user|visitor|browser|client|admin)s?\b/i.test(c.name)
        || c.name.toLowerCase().split(/[^a-z0-9]+/).some((w) => seen.has(w)), (c) => `Component "${c.name}"`, "has no file and isn't in the detected stack");
      const ids = new Set(a.components.map((c) => c.id));
      a.connections = keep(a.connections, (c) => ids.has(c.from) && ids.has(c.to), (c) => `Connection ${c.from} → ${c.to}`, "refers to a component that isn't listed");
      break;
    }
    case "backend": {
      const b = d as unknown as SectionData<"backend">;
      const api = facts.routes.filter((r) => r.kind === "api");
      const routes = new Map(api.flatMap((r) => [[routeKey(r.method, r.path), r], ...(r.declared ? [[routeKey(r.method, r.declared), r] as const] : [])] as [string, typeof r][]));
      // Routers are often mounted under a prefix (FastAPI include_router, Express app.use("/api", router)),
      // so "/private/users/" is the detected "/users/" in private.py seen from outside.
      const prefixed = (method: string, path: string, file: string) => {
        const want = routeKey(method, path);
        return api.find((r) => {
          const k = routeKey(r.method, r.path);
          if (k.split(" ")[0] !== want.split(" ")[0]) return false;
          const rp = k.slice(k.indexOf(" ") + 1), wp = want.slice(want.indexOf(" ") + 1);
          if (rp === "/") return file === r.file && wp.split("/").filter(Boolean).length === 1;
          if (file === r.file && wp !== "/" && rp.endsWith(wp)) return true; // written without the prefix it's mounted under
          return wp.endsWith(rp) && wp.length > rp.length && (!exists(file) || file === r.file);
        });
      };
      b.endpoints = keep(b.endpoints, (e) => {
        const r = routes.get(routeKey(e.method || "GET", e.path)) ?? prefixed(e.method || "GET", e.path, e.file);
        if (r) {
          if (!exists(e.file)) e.file = r.file;
          if (r.path.length > e.path.length && routeKey("GET", r.path).endsWith(routeKey("GET", e.path).slice(4))) e.path = r.path; // the full address
          return true;
        }
        const found = quoteFile(e.evidence, e.file);
        if (found) { e.file = found; return true; }
        return false;
      }, (e) => `Endpoint ${e.method} ${e.path}`, "not found among the detected routes and no matching line in the code");
      b.logic = keep(b.logic, (l) => {
        const found = quoteFile(l.evidence, l.files[0]);
        if (found) { if (!l.files.includes(found)) l.files = [found, ...l.files].slice(0, 8); return true; }
        if (l.files.length) { l.evidence = ""; return "adjusted"; }
        return false;
      }, (l) => `"${l.title}"`, "couldn't be tied to any file");
      break;
    }
    case "frontend": {
      const f = d as unknown as SectionData<"frontend">;
      const pages = new Set(facts.routes.filter((r) => r.kind === "page").map((r) => routeKey("GET", r.path)));
      f.screens = keep(f.screens, (x) => exists(x.file) || pages.has(routeKey("GET", x.route)), (x) => `Screen ${x.route}`, "no such page or file");
      f.components = keep(f.components, (x) => exists(x.file) || (!!x.name && !!quoteFile(x.name)), (x) => `Component "${x.name}"`, "not found in the code");
      break;
    }
    case "data": {
      const dm = d as unknown as SectionData<"data">;
      const names = new Map<string, string>();
      for (const e of facts.dataModel.entities) { names.set(key(e.name), e.name); if (e.table) names.set(key(e.table), e.name); }
      if (names.size) {
        dm.entities = keep(dm.entities, (e) => {
          const real = names.get(key(e.name)) ?? names.get(key(e.name.replace(/s$/i, "")));
          if (!real) return false;
          if (real !== e.name) { e.name = real; return "adjusted"; }
          return true;
        }, (e) => `Entity "${e.name}"`, "isn't in the schema Blueprint read");
        const valid = new Set(dm.entities.map((e) => key(e.name)));
        dm.relations = keep(dm.relations, (r) => valid.has(key(r.from)) && valid.has(key(r.to)), (r) => `Relation ${r.from} → ${r.to}`, "involves an entity that isn't in the schema");
      } else {
        dm.entities = keep(dm.entities, (e) => !!quoteFile(e.name), (e) => `Entity "${e.name}"`, "its name doesn't appear in the code");
      }
      break;
    }
    case "security": {
      const sec = d as unknown as SectionData<"security">;
      const scanned = facts.security.findings;
      sec.risks = keep(sec.risks, (r) => {
        const where = r.where.replace(/[:#]L?\d+(-\d+)?$/, "").trim();
        const found = quoteFile(r.evidence, exists(where) ? where : undefined);
        if (found) { r.where = found; return true; }
        // A risk the scanner also found is grounded even without a quote, but the scanner's verdict wins:
        // it read values the AI never sees (committed .env files are withheld), so the AI can't upgrade it.
        const match = scanned.find((s) => (s.file && s.file === where) || key(s.title) === key(r.title));
        if (match) {
          r.evidence = ""; r.where = match.file ?? r.where;
          const sev = match.severity === "info" ? "low" : match.severity;
          // the AI disagreed with the scanner: show the scanner's own factual description instead
          if (r.severity.toLowerCase() !== sev) { r.severity = sev; r.why = match.detail; }
          return "adjusted";
        }
        return false;
      }, (r) => `Risk "${r.title}"`, "no matching code was found, so it was left out");
      sec.risks = sec.risks.map((r) => ({ ...r, severity: ["high", "medium", "low"].includes(r.severity.toLowerCase()) ? r.severity.toLowerCase() : "low" }));
      break;
    }
    case "decisions": {
      const dc = d as unknown as SectionData<"decisions">;
      dc.decisions = keep(dc.decisions, (x) => {
        const found = quoteFile(x.evidence, x.file);
        if (found) {
          x.file = found;
          // "stated" means the authors wrote down WHY: a doc line that gives a reason, not one that just names the tool
          const documented = /readme|\.md$|docs?\/|adr/i.test(found) || /^(#|\/\/|\/\*|\*)/.test(x.evidence.trim());
          const givesReason = /\b(because|since|so that|in order to|chose|chosen|decided|decision|instead of|rather than|why|trade-?off|advantage|benefit|we (use|picked|went with)\b.*\bto\b)/i.test(x.evidence);
          if (x.confidence === "stated" && !(documented && givesReason)) { x.confidence = "inferred"; return "adjusted"; }
          return true;
        }
        // still useful as reasoning, but not presented as proven
        const changed = x.confidence !== "inferred" || !!x.evidence;
        x.confidence = "inferred"; x.evidence = ""; x.file = "";
        return changed ? "adjusted" : true;
      }, (x) => `"${x.decision}"`, "");
      break;
    }
    case "evolution": {
      const ev = d as unknown as SectionData<"evolution">;
      const stages = evolution?.stages ?? [];
      const flat = (t: string) => redact(t).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
      const seen = new Set<number>();
      ev.phases = keep(ev.phases, (p) => {
        const stage = stages[p.stage - 1];
        if (!stage || seen.has(p.stage)) return false;
        seen.add(p.stage);
        // nobody wrote the reason down, so it's shown as the inference it is
        if (p.why && !/\b(likely|probably|perhaps|possibly|seems?|suggests?|may|might)\b/i.test(p.why)) p.why = `Likely: ${p.why}`;
        const quote = flat(p.evidence);
        const hit = quote.length >= 6 ? [...stage.arrivals, ...stage.notable].find((c) => flat(c.title).includes(quote)) : undefined;
        p.sha = hit?.sha ?? "";
        if (hit) { p.evidence = hit.title; return true; }
        const had = !!p.evidence;
        p.evidence = "";
        return had ? "adjusted" : true; // the stage itself is real; only the quote couldn't be found
      }, (p) => `Stage ${p.stage}`, "isn't one of the stages found in the history");
      ev.phases.sort((a, b) => a.stage - b.stage);
      break;
    }
    case "interview":
      break;
  }
  return { data: d, checks };
}

const PATH_IN_TEXT = /(?<![\w/.-])((?:[\w@.-]+\/)+[\w.-]+\.(?:py|tsx?|jsx?|mjs|cjs|go|rb|php|java|kt|rs|dart|vue|svelte|prisma|sql|ya?ml|toml|json|md))(?![\w/-])/g;

/** Real path for a mentioned one that doesn't exist: the unique file with that name whose folders include the mentioned ones, in order. */
export function resolvePath(mentioned: string, tree: string[]): string | null {
  const want = mentioned.replace(/^\.?\//, "").split("/");
  const name = want[want.length - 1];
  const hits = tree.filter((p) => {
    const parts = p.split("/");
    if (parts[parts.length - 1] !== name) return false;
    let i = 0;
    for (const part of parts.slice(0, -1)) if (part === want[i]) i++;
    return i === want.length - 1;
  });
  return hits.length === 1 ? hits[0] : null;
}

const COMPOSE = /(?<![\w/.-])(?:docker-)?compose\.ya?ml(?![\w/-])/g;

/** Docker Compose reads four spellings of its file, and models tend to write the old one. */
function fixComposeName(text: string, tree: string[], notes: string[]): string {
  const real = [...new Set(tree.map((p) => p.slice(p.lastIndexOf("/") + 1)).filter((n) => /^(?:docker-)?compose\.ya?ml$/.test(n)))];
  // several spellings in use, or a text that already gives the right one ("renamed from ..."), is left alone
  if (real.length !== 1 || [...text.matchAll(COMPOSE)].some((m) => m[0] === real[0])) return text;
  return text.replace(COMPOSE, (m) => { notes.push(`"${m}" corrected to ${real[0]}`); return real[0]; });
}

/** Corrects (or, when it can't, flags) file paths mentioned in free text. Mutates; returns notes. */
export function fixPathsInText(value: unknown, tree: string[], composeName = true): string[] {
  const notes: string[] = [];
  const real = new Set(tree);
  const fix = (text: string) => (composeName ? fixComposeName(text, tree, notes) : text).replace(PATH_IN_TEXT, (m: string) => {
    const clean = m.replace(/^\.\//, "");
    if (real.has(clean)) return m;
    const r = resolvePath(clean, tree);
    if (r) { notes.push(`"${m}" corrected to ${r}`); return r; }
    notes.push(`"${m}" doesn't exist in the repository; treat that sentence with care`);
    return `${m} (not found in the repo)`;
  });
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return fix(v);
    if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = walk(v[i]); return v; }
    if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) {
        // these fields are checked separately (exact paths and verbatim quotes)
        if (k === "file" || k === "files" || k === "where" || k === "evidence") continue;
        (v as Record<string, unknown>)[k] = walk(x);
      }
    }
    return v;
  };
  walk(value);
  return notes;
}
