/**
 * How a project was built up, worked out from its git history without any AI.
 *
 * The history is cut into a few stages. At the end of each one we know the whole file tree, the dependency
 * files and the schema files, so what a stage added (technologies, parts, tables) is a comparison of two
 * real states of the code, not a reading of commit messages. The messages then say how it was described.
 */
import { areaOf } from "../github";
import { buildArchitecture, projectStack, type Graph, type StackItem } from "./index";
import { parseCompose, parseManifest, type ComposeService, type Manifest } from "./manifests";
import type { Route } from "./routes";
import { extractDataModel } from "./schema";

export type HistoryCommit = { sha: string; message: string; date: string; author?: string; /** 0 = the first commit */ n: number };
/** The project as it was right after one commit. `files` holds only dependency and schema files. */
export type HistoryPoint = { commit: HistoryCommit; tree: { path: string; blob: string }[]; truncated: boolean; files: Record<string, string> };
/** The commit that brought in a technology or a table, found by going back through the versions of the file it's in. */
export type Arrival = { kind: "tech" | "tables"; name: string; sha: string; date: string; message: string };
export type History = { total: number; commits: HistoryCommit[]; /** false: too long to read every message */ complete: boolean; points: HistoryPoint[]; arrivals?: Arrival[] };
/** What today's analysis knows, used to draw the system at earlier points: a route counts from when its file exists. */
export type Today = { routes: Route[]; languages: string[] };

export type StageCommit = { sha: string; date: string; title: string };
export type Stage = {
  title: string; from: string; to: string; sha: string; prevSha: string | null;
  commits: number; files: number; added: number; removed: number; moved: number;
  /** Files per part of the project at the end of this stage, in the order of Evolution.parts. */
  sizes: number[];
  tech: string[]; techGone: string[]; parts: { path: string; files: number; movedFrom?: string }[]; partsGone: string[];
  tables: string[]; tablesGone: string[];
  /** Which commit brought what, oldest first; things whose commit wasn't found are only in the lists above. */
  arrivals: (StageCommit & { tech: string[]; tables: string[] })[];
  /** Of the files this stage added, how many are in the project today (null: not known). */
  alive: number | null;
  system: { graph: Graph; fresh: string[]; changed: string[]; gone: string[] };
  firsts: string[]; kinds: { kind: string; count: number }[]; notable: StageCommit[];
};
export type Evolution = { total: number; complete: boolean; truncated: boolean; parts: string[]; stages: Stage[]; quiet: { days: number; after: string } | null };

export const MAX_POINTS = 8;

/**
 * Which commits to look at closely. More of them early on, where a project takes shape, and each moved to the
 * longest pause nearby, since people tend to stop when a piece of work is finished. Expects oldest first.
 */
export function choosePoints(commits: HistoryCommit[], total: number): HistoryCommit[] {
  if (commits.length <= 3) return commits;
  const last = commits[commits.length - 1];
  const want = Math.min(MAX_POINTS, commits.length < 12 ? 3 : commits.length < 30 ? 5 : commits.length < 80 ? 6 : MAX_POINTS);
  const picked: HistoryCommit[] = [];
  let prev = -1;
  for (let i = 1; i < want; i++) {
    const at = Math.pow(i / want, 1.7) * (total - 1);
    const room = Math.max(1, (Math.pow((i + 1) / want, 1.7) - Math.pow(i / want, 1.7)) * (total - 1) * 0.35);
    let best = -1, pause = -Infinity;
    for (let k = prev + 1; k < commits.length - 1; k++) {
      if (Math.abs(commits[k].n - at) > room) continue;
      const gap = Date.parse(commits[k + 1].date) - Date.parse(commits[k].date);
      if (gap > pause) { pause = gap; best = k; }
    }
    if (best < 0) best = commits.findIndex((c, k) => k > prev && k < commits.length - 1 && c.n >= at); // sampled history: the next one we have
    if (best > prev) { picked.push(commits[best]); prev = best; }
  }
  return [...picked, last];
}

const isManifest = (p: string) => /(^|\/)(package\.json|requirements[\w-]*\.txt|pyproject\.toml|pipfile|go\.mod|cargo\.toml|gemfile|composer\.json|mix\.exs|pubspec\.yaml|pom\.xml|build\.gradle(\.kts)?|setup\.py|[^/]+\.csproj)$/i.test(p);
const isSchema = (p: string) => /(^|\/)(schema\.(prisma|ts|js)|db\/(schema\.rb|structure\.sql)|models\.py|schema\.sql)$/i.test(p);
const COMPOSE = /(^|\/)(docker-)?compose\.ya?ml$/;
const NEXT_API = /(^|\/)(pages\/api\/.+\.[jt]sx?|app\/(.+\/)?route\.[jt]s)$/;
const ASIDE = /(^|\/)(node_modules|vendor|dist|build|tests?|__tests__|spec|examples?|samples?|docs?|e2e|fixtures?|templates?)\//i;

/** Were all the files of one kind read? Only then does a missing technology or table mean it was removed. */
const readAll = (p: HistoryPoint, test: (x: string) => boolean) => p.tree.every((t) => !test(t.path) || ASIDE.test(t.path) || t.path in p.files);

/** The few files worth reading at every point: what the project depends on and what it stores. */
export function pointFiles(tree: { path: string; size: number }[]): string[] {
  const ok = tree.filter((f) => f.size > 0 && f.size < 400_000 && !ASIDE.test(f.path));
  const pick = (test: (p: string) => boolean, depth: number, max: number) => ok.map((f) => f.path).filter((p) => test(p) && p.split("/").length <= depth)
    .sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b)).slice(0, max);
  return [...pick(isManifest, 4, 25), ...pick(isSchema, 8, 10), ...pick((p) => COMPOSE.test(p), 3, 3)];
}

/** Commit messages, tidied: the pull request's own title instead of "Merge pull request #12 from x/y". */
export function commitTitle(message: string): string {
  const lines = message.split("\n").map((l) => l.trim()).filter(Boolean);
  const first = lines[0] ?? "";
  return (/^Merge pull request #\d+/.test(first) && lines[1] ? lines[1] : first).replace(/:[a-z0-9_+-]+:\s*/g, "").trim().slice(0, 160);
}

const KINDS: [string, RegExp][] = [
  ["fixes", /^(\w+:\s*)?(fix|bug|hotfix|patch|correct|resolve|revert|repair)/i],
  ["tests", /^(test|e2e)|\b(add|more|update)\w* (unit |e2e )?tests?\b/i],
  ["docs", /^docs?\b|readme|documentation|changelog|typo/i],
  ["upkeep", /^(chore|build|ci|style|deps|bump|upgrade|update dep|lint|format|release|version|merge)\b/i],
  ["restructuring", /^(refactor|rewrite|rename|move|clean|simplify|extract|split|perf)/i],
  ["features", /^(feat|add|create|implement|introduce|support|allow|enable|build|make|new|show|let|initial|init|set ?up)/i],
];
const kindOf = (title: string) => KINDS.find(([, re]) => re.test(title.replace(/^[^\p{L}]+/u, "")))?.[0] ?? "other";

function weigh(c: HistoryCommit, title: string): number {
  if (/^Merge (branch|remote)|\bbump\b|dependabot|renovate|^chore\(deps/i.test(title) || /\[bot\]|dependabot|renovate/i.test(c.author ?? "") || title.length < 8) return -5;
  let s = ({ features: 4, restructuring: 3, other: 1, tests: 0, fixes: 0, docs: -1, upkeep: -1 } as Record<string, number>)[kindOf(title)];
  if (/\b(rewrite|migrat\w*|replac\w*|switch\w*|introduc\w*|redesign\w*|launch\w*|first|initial|from scratch|v?\d+\.0(\.0)?)\b/i.test(title)) s += 3;
  if (/!:|BREAKING/.test(c.message)) s += 3;
  if (c.message.length > 200) s += 1; // someone took the time to explain it
  return s;
}

/** The commits that say most about a stage, spread over it and in order. */
function notable(commits: HistoryCommit[], max: number): StageCommit[] {
  const all = commits.map((c) => { const title = commitTitle(c.message); return { c, title, w: weigh(c, title) }; });
  const useful = all.filter((x) => x.w > -5);
  const from = useful.length ? useful : all;
  const size = Math.max(1, Math.ceil(from.length / max));
  const seen = new Set<string>();
  const out: StageCommit[] = [];
  for (let i = 0; i < from.length; i += size) {
    const best = from.slice(i, i + size).filter((x) => !seen.has(x.title)).sort((a, b) => b.w - a.w)[0];
    if (best) { seen.add(best.title); out.push({ sha: best.c.sha, date: best.c.date, title: best.title }); }
  }
  return out;
}

const FIRSTS: [string, RegExp][] = [
  ["Automated tests", /(^|\/)(tests?|__tests__|spec|e2e|cypress)\/.+\.\w+$|[._-](test|spec)\.\w+$|_test\.go$|(^|\/)test_\w+\.py$/i],
  ["CI checks", /^\.github\/workflows\/|^\.gitlab-ci\.yml$|^\.circleci\/|^\.travis\.yml$/],
  ["Docker", /(^|\/)(Dockerfile|(docker-)?compose\.ya?ml)$/],
  ["README", /^readme(\.\w+)?$/i],
  ["License", /^(licen[cs]e|copying)(\.\w+)?$/i],
  ["Contributor guide", /(^|\/)contributing(\.\w+)?$/i],
  ["Database migrations", /(^|\/)(migrations?|migrate|alembic)\/.+\.\w+$/],
  ["Translations", /(^|\/)(locales?|i18n|translations|lang)\/.+/],
];

/** Tools that say little about what a project became. */
const MINOR_TECH = new Set(["GitHub Actions", "ESLint / Prettier", "dotenv", "Docker"]); // the last is a "first" above

/** Groups files into parts. A folder holding much of the project (src, app) is opened up, so growth inside it shows. */
export function partNamer(finalTree: string[]): (p: string) => string {
  const open = new Set<string>();
  const nameOf = (p: string): string => {
    let name = areaOf(p);
    while (open.has(name)) {
      const rest = p.slice(name.length + 1).split("/");
      if (rest.length < 2) return name;
      name = `${name}/${rest[0]}`;
    }
    return name;
  };
  for (let round = 0; round < 3; round++) {
    const count = new Map<string, number>();
    for (const p of finalTree) count.set(nameOf(p), (count.get(nameOf(p)) ?? 0) + 1);
    const big = [...count].filter(([k, n]) => k !== "(root)" && !open.has(k) && n >= 12 && n > finalTree.length * 0.4);
    if (!big.length) break;
    for (const [k] of big) open.add(k);
  }
  return nameOf;
}

type Known = { stack: StackItem[]; weight: Map<string, number>; tech: string[]; tables: string[]; tableFile: Map<string, string>; firsts: string[]; compose: ComposeService[] };

/** What can be read off one point in time. */
export function knowledge(p: HistoryPoint): Known {
  const manifests = Object.entries(p.files).map(([f, t]) => parseManifest(f, t)).filter((m): m is Manifest => !!m);
  const paths = p.tree.map((t) => t.path);
  const { stack, weight } = projectStack(manifests, paths, {});
  const entities = extractDataModel(p.files).entities;
  return {
    stack, weight, tech: stack.map((s) => s.name).filter((n) => !MINOR_TECH.has(n)),
    tables: entities.map((e) => e.name), tableFile: new Map(entities.map((e) => [e.name, e.source])),
    firsts: FIRSTS.filter(([, re]) => paths.some((x) => re.test(x) && !/node_modules\//.test(x))).map(([n]) => n),
    compose: Object.entries(p.files).filter(([f]) => COMPOSE.test(f)).flatMap(([, t]) => parseCompose(t)),
  };
}

/** The technologies and tables one version of one file names. */
export function namesIn(path: string, text: string): { tech: Set<string>; tables: Set<string> } {
  const m = parseManifest(path, text);
  return {
    tech: new Set(m ? projectStack([m], [], {}).stack.map((s) => s.name) : []),
    tables: new Set(isSchema(path) ? extractDataModel({ [path]: text }).entities.map((e) => e.name) : []),
  };
}

/** What to trace, as one job per file and point: the names first seen there, and the file that has them. */
export function toTrace(points: HistoryPoint[]): { path: string; point: number; tech: string[]; tables: string[] }[] {
  const know = points.map(knowledge);
  const jobs = new Map<string, { path: string; point: number; tech: string[]; tables: string[] }>();
  know.forEach((k, point) => {
    const add = (kind: "tech" | "tables", name: string, path?: string) => {
      if (!path || !(path in points[point].files) || know.slice(0, point).some((q) => q[kind].includes(name))) return;
      const key = `${point} ${path}`;
      const job = jobs.get(key) ?? { path, point, tech: [], tables: [] };
      job[kind].push(name); jobs.set(key, job);
    };
    for (const s of k.stack) if (k.tech.includes(s.name)) add("tech", s.name, s.evidence[0]);
    for (const t of k.tables) add("tables", t, k.tableFile.get(t));
  });
  return [...jobs.values()].sort((a, b) => b.tech.length * 3 + b.tables.length - a.tech.length * 3 - a.tables.length);
}

const list = (xs: string[], max: number) => xs.length === 1 ? xs[0] : xs.length <= max ? `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}` : `${xs.slice(0, max).join(", ")} and more`;

export function buildEvolution(h: History, today: Today = { routes: [], languages: [] }): Evolution {
  const end = h.points[h.points.length - 1];
  const nameOf = partNamer(end.tree.map((t) => t.path));
  const sizeAt = (p: HistoryPoint) => { const m = new Map<string, number>(); for (const t of p.tree) { const a = nameOf(t.path); m.set(a, (m.get(a) ?? 0) + 1); } return m; };
  const sizes = h.points.map(sizeAt);
  // the parts worth a colour: the biggest at any point, so one that was later removed still shows
  const peak = new Map<string, number>();
  for (const m of sizes) for (const [k, n] of m) if (k !== "(root)") peak.set(k, Math.max(peak.get(k) ?? 0, n));
  const parts = [...peak].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5).map(([k]) => k);

  const know = h.points.map(knowledge);
  // The stage each thing belongs to: where it was first seen, or earlier when its commit was found further back
  // (in a big repo the file that names it may not have been read at every point).
  const numbered = new Map(h.commits.map((c) => [c.sha, c.n]));
  const stageOf = (x: Arrival) => {
    const n = numbered.get(x.sha);
    const k = h.points.findIndex((p) => n !== undefined ? n <= p.commit.n : Date.parse(x.date) <= Date.parse(p.commit.date));
    return k < 0 ? h.points.length - 1 : k;
  };
  const traced = new Map((h.arrivals ?? []).map((x) => [`${x.kind} ${x.name}`, x]));
  const born = { tech: new Map<string, number>(), tables: new Map<string, number>(), firsts: new Map<string, number>() };
  const lastSeen = new Map<string, number>();
  know.forEach((k, i) => (["tech", "tables", "firsts"] as const).forEach((kind) => k[kind].forEach((name) => {
    lastSeen.set(`${kind} ${name}`, i);
    if (born[kind].has(name)) return;
    const t = traced.get(`${kind} ${name}`);
    born[kind].set(name, t ? Math.min(i, stageOf(t)) : i);
  })));

  // Which stage each file comes from, followed through moves.
  const lineage: Map<string, number>[] = [];
  h.points.forEach((p, i) => {
    const prev = i ? lineage[i - 1] : new Map<string, number>();
    const now = new Set(p.tree.map((t) => t.path));
    const left = new Map((i ? h.points[i - 1].tree : []).filter((t) => !now.has(t.path)).map((t) => [t.blob, t.path]));
    lineage.push(new Map(p.tree.map((t) => [t.path, prev.get(t.path) ?? prev.get(left.get(t.blob) ?? "") ?? i])));
  });
  const alive = h.points.map(() => 0);
  for (const from of lineage[lineage.length - 1].values()) alive[from]++;
  const whole = !h.points.some((p) => p.truncated);

  // The system as it was: everything between its first and last sighting.
  const allTech = new Map(know.flatMap((k) => k.stack.map((x) => [x.name, x] as const)));
  const graphs = h.points.map((p, i): Graph => {
    const here = new Set(p.tree.map((t) => t.path));
    const stack = [...allTech.values()].filter((x) => know[i].stack.some((y) => y.name === x.name)
      || (born.tech.has(x.name) && born.tech.get(x.name)! <= i && lastSeen.get(`tech ${x.name}`)! >= i));
    const routes = today.routes.filter((r) => here.has(r.file));
    if (!routes.some((r) => r.kind === "api")) {
      const file = p.tree.find((t) => NEXT_API.test(t.path))?.path; // an API folder that has since moved
      if (file) routes.push({ kind: "api", method: "GET", path: "/api", file });
    }
    return buildArchitecture(stack, routes, know[i].compose, today.languages, know[i].weight);
  });

  const stages = h.points.map((p, i): Stage => {
    const before = i ? h.points[i - 1] : null;
    const old = new Map((before?.tree ?? []).map((t) => [t.path, t.blob]));
    const now = new Set(p.tree.map((t) => t.path));
    const gone = [...old].filter(([path]) => !now.has(path));
    const goneBlobs = new Map(gone.map(([path, blob]) => [blob, path]));
    const fresh = p.tree.filter((t) => !old.has(t.path));
    const from = (t: { blob: string }) => goneBlobs.get(t.blob); // the same content under another name: moved, not new
    const moved = fresh.filter((t) => from(t)).length;

    const has = sizes[i], had = before ? sizes[i - 1] : new Map<string, number>();
    const least = Math.max(2, Math.round(p.tree.length * 0.01));
    const newParts = [...has].filter(([k, n]) => k !== "(root)" && !sizes.slice(0, i).some((m) => m.has(k)) && n >= least).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([path, files]) => {
      const came = fresh.filter((t) => nameOf(t.path) === path).map(from).filter((x): x is string => !!x);
      const tally = new Map<string, number>();
      for (const c of came) tally.set(nameOf(c), (tally.get(nameOf(c)) ?? 0) + 1);
      const origin = [...tally].sort((a, b) => b[1] - a[1])[0];
      return { path, files, ...(origin && came.length > files * 0.5 && origin[0] !== path ? { movedFrom: origin[0] === "(root)" ? "the top folder" : origin[0] } : {}) };
    });
    // "gone" means never seen again, so something that drops out for a while isn't gone
    const isNew = (k: keyof typeof born) => [...born[k]].filter(([, at]) => at === i).map(([name]) => name);
    const isGone = (k: "tech" | "tables") => i ? [...born[k].keys()].filter((x) => lastSeen.get(`${k} ${x}`) === i - 1) : [];
    const tech = isNew("tech"), tables = isNew("tables"), firsts = isNew("firsts");
    const arrivals = new Map<string, Stage["arrivals"][number]>();
    for (const kind of ["tech", "tables"] as const) for (const name of kind === "tech" ? tech : tables) {
      const t = traced.get(`${kind} ${name}`);
      if (!t) continue;
      const a = arrivals.get(t.sha) ?? { sha: t.sha, date: t.date, title: commitTitle(t.message), tech: [], tables: [] };
      a[kind].push(name); arrivals.set(t.sha, a);
    }
    const graph = graphs[i], was = i ? graphs[i - 1].nodes : [];
    const system = {
      graph,
      fresh: i ? graph.nodes.filter((n) => !was.some((x) => x.id === n.id)).map((n) => n.id) : [],
      changed: graph.nodes.filter((n) => was.some((x) => x.id === n.id && x.label !== n.label)).map((n) => n.id),
      gone: was.filter((x) => !graph.nodes.some((n) => n.id === x.id)).map((x) => x.label),
    };
    // a repo so large that GitHub cut its list short can't show that something is missing
    const sure = !p.truncated && !before?.truncated;

    const start = before ? before.commit.n + 1 : 0;
    const mine = h.commits.filter((c) => c.n >= start && c.n <= p.commit.n);
    const kinds = new Map<string, number>();
    for (const c of mine) { const k = kindOf(commitTitle(c.message)); if (k !== "other") kinds.set(k, (kinds.get(k) ?? 0) + 1); }
    const kindList = [...kinds].sort((a, b) => b[1] - a[1]).map(([kind, count]) => ({ kind, count }));

    const added = fresh.length - moved, removed = sure ? gone.length - moved : 0;
    const brandNew = newParts.filter((x) => !x.movedFrom && !x.path.startsWith(".")).map((x) => x.path);
    const grown = [...has].map(([k, n]) => [k, n - (had.get(k) ?? 0)] as const).filter(([k, d]) => d > 0 && k !== "(root)" && !k.startsWith("."))
      .sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => k);
    const title = !i ? (tech.length ? `Starts with ${list(tech, 3)}` : "The first version")
      : tech.length ? `Adds ${list(tech, 3)}`
      : tables.length ? `Adds ${tables.length === 1 ? "a table" : `${tables.length} tables`}: ${list(tables, 2)}`
      : moved > p.tree.length * 0.2 ? "Files are reorganised"
      : brandNew.length ? `Adds ${list(brandNew, 2)}`
      : firsts.length ? `Adds ${list(firsts.map((f) => f === "README" || f === "CI checks" || f === "Docker" ? f : f.toLowerCase()), 2)}`
      : kindList[0] && kindList[0].kind !== "features" && kindList[0].count > mine.length * 0.5 ? `Mostly ${kindList[0].kind}`
      : grown.length ? `Grows ${list(grown, 2)}`
      : "Changes what's there";
    const dates = mine.map((c) => c.date).filter(Boolean).sort();
    return {
      title, from: dates[0] ?? p.commit.date, to: dates[dates.length - 1] ?? p.commit.date, sha: p.commit.sha, prevSha: before?.commit.sha ?? null,
      commits: p.commit.n - start + 1, files: p.tree.length, added, removed, moved,
      sizes: parts.map((k) => has.get(k) ?? 0),
      tech, techGone: sure && readAll(p, isManifest) ? isGone("tech") : [], parts: newParts,
      partsGone: sure ? [...had].filter(([k, n]) => k !== "(root)" && n >= 2 && !sizes.slice(i).some((m) => m.has(k))).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k]) => k) : [],
      tables, tablesGone: sure && readAll(p, isSchema) ? isGone("tables") : [], firsts, kinds: kindList, notable: notable(mine, 12),
      arrivals: [...arrivals.values()].sort((a, b) => a.date.localeCompare(b.date)), alive: whole ? alive[i] : null, system,
    };
  });

  let quiet: Evolution["quiet"] = null;
  if (h.complete) for (let i = 1; i < h.commits.length; i++) {
    const days = Math.round((Date.parse(h.commits[i].date) - Date.parse(h.commits[i - 1].date)) / 86_400_000);
    if (days >= 30 && days > (quiet?.days ?? 0)) quiet = { days, after: h.commits[i - 1].date };
  }
  return { total: h.total, complete: h.complete, truncated: h.points.some((p) => p.truncated), parts, stages, quiet };
}

/** The evolution as text for the AI: only facts from above, so its story can be checked against them. */
export function evolutionDigest(e: Evolution): string {
  const out = [`${e.total} commits${e.complete ? "" : " (messages below are a sample across the whole history)"}, cut into ${e.stages.length} stages. Each stage compares the code at two points in time.`];
  e.stages.forEach((s, i) => {
    out.push(`\nSTAGE ${i + 1} (${s.from.slice(0, 10)} to ${s.to.slice(0, 10)}, ${s.commits} commits, ${s.files} files at the end, +${s.added} -${s.removed}${s.moved ? `, ${s.moved} moved` : ""})`);
    const line = (label: string, xs: string[], max: number) => { if (xs.length) out.push(`${label}: ${xs.slice(0, max).join(", ")}${xs.length > max ? ` and ${xs.length - max} more` : ""}`); };
    line("Technologies added", s.tech, 15); line("Technologies removed", s.techGone, 10);
    line("New parts", s.parts.map((p) => `${p.path} (${p.files} files${p.movedFrom ? `, moved from ${p.movedFrom}` : ""})`), 8); line("Parts removed", s.partsGone, 6);
    line("Tables added", s.tables, 15); line("Tables removed", s.tablesGone, 8); line("First seen", s.firsts, 8);
    for (const a of s.arrivals.slice(0, 10)) out.push(`Brought in by "${a.title}": ${[...a.tech, ...a.tables.map((t) => `table ${t}`)].slice(0, 10).join(", ")}`);
    if (i) line("Drawn into the system", s.system.graph.nodes.filter((n) => s.system.fresh.includes(n.id)).map((n) => n.label), 8);
    if (s.alive !== null && i < e.stages.length - 1 && s.added) out.push(`Files from this stage still in the project today (not counting any moved and rewritten): ${s.alive} of ${s.added}`);
    out.push("Commit messages:", ...s.notable.map((c) => `- ${c.title}`));
  });
  return out.join("\n");
}
