/** Reads a repository's past from GitHub: its commits, and the state of the code at a few points along the way. */
import { choosePoints, namesIn, pointFiles, toTrace, type Arrival, type History, type HistoryCommit, type HistoryPoint } from "./analyze/evolution";
import { gh, ghJson, ghRaw, readFiles, RepoError, type RepoMeta } from "./github";

type GhCommit = { sha: string; commit: { message: string; author: { name?: string; date: string } | null } };
const PER_PAGE = 100;
const MAX_COMMIT_PAGES = 12;

/**
 * The history behind a repository: every commit message (or, past 1,200 commits, a sample spread evenly over
 * the whole history that always includes the start), and the state of the code at a few points along it.
 * onPoints gets all of that as soon as it's read, before the slower search for the commits behind it.
 */
export async function fetchHistory(meta: RepoMeta, token?: string, onPoints: (h: History) => void = () => {}): Promise<History> {
  const base = `/repos/${meta.owner}/${meta.name}`;
  const page = (n: number) => gh<GhCommit[]>(`${base}/commits?per_page=${PER_PAGE}&sha=${meta.sha}&page=${n}`, token);
  const first = await ghRaw(`${base}/commits?per_page=${PER_PAGE}&sha=${meta.sha}`, token);
  const newest = await ghJson<GhCommit[]>(first);
  const pages = Number(first.headers.get("link")?.match(/[?&]page=(\d+)[^>]*>;\s*rel="last"/)?.[1] ?? 1);
  const wanted = new Set<number>();
  if (pages <= MAX_COMMIT_PAGES) for (let n = 2; n <= pages; n++) wanted.add(n);
  // more from the early days (high page numbers), where the project takes shape
  else for (let i = 0; i < MAX_COMMIT_PAGES - 1; i++) wanted.add(Math.max(2, Math.round(pages - Math.pow(i / (MAX_COMMIT_PAGES - 2), 1.7) * (pages - 2))));
  const got = new Map<number, GhCommit[]>([[1, newest]]);
  await pool([...wanted], 6, async (n) => { got.set(n, await page(n)); }).catch((e) => {
    if (pages > 500 && (e as RepoError).status >= 502) throw new RepoError(`This history is too long for GitHub to hand over: about ${(pages * PER_PAGE).toLocaleString("en-US")} commits. The other tabs work as usual.`, 422);
    throw e;
  });
  const total = pages === 1 ? newest.length : (pages - 1) * PER_PAGE + (got.get(pages)?.length ?? 0);
  if (!total) throw new RepoError("This repository has no commits yet.", 422);
  const commits: HistoryCommit[] = [...got].flatMap(([n, list]) => list.map((c, k) => ({
    sha: c.sha, message: c.commit.message.slice(0, 600), date: c.commit.author?.date ?? "", author: c.commit.author?.name, n: total - 1 - ((n - 1) * PER_PAGE + k),
  }))).sort((a, b) => a.n - b.n);

  const known = new Map<string, string>(); // file contents by blob id: most files don't change between two points
  const chosen = choosePoints(commits, total);
  const trees = new Map<string, { path: string; blob: string; size: number }[]>();
  const cut = new Set<string>();
  await pool(chosen, 6, async (c) => {
    const t = await gh<{ tree: { path: string; type: string; size?: number; sha: string }[]; truncated: boolean }>(`${base}/git/trees/${c.sha}?recursive=1`, token);
    if (t.truncated) cut.add(c.sha);
    trees.set(c.sha, t.tree.filter((x) => x.type === "blob").slice(0, 50_000).map((x) => ({ path: x.path, blob: x.sha, size: x.size ?? 0 })));
  });
  // each version of a file is downloaded once, from the first point that has it
  const plans = chosen.map((c) => {
    const tree = trees.get(c.sha)!;
    return { c, tree, blobOf: new Map(tree.map((t) => [t.path, t.blob])), paths: pointFiles(tree) };
  });
  const claimed = new Set<string>();
  const jobs = plans.map((p) => ({ ...p, need: p.paths.filter((x) => { const b = p.blobOf.get(x)!; if (claimed.has(b)) return false; claimed.add(b); return true; }) }));
  await pool(jobs.filter((j) => j.need.length), 8, async (j) => {
    const read = await readFiles({ ...meta, sha: j.c.sha }, j.need, token);
    for (const [p, text] of Object.entries(read)) known.set(j.blobOf.get(p)!, text);
  });
  const points: HistoryPoint[] = plans.map(({ c, tree, blobOf, paths }) => ({
    commit: c, truncated: cut.has(c.sha), tree: tree.map(({ path, blob }) => ({ path, blob })),
    files: Object.fromEntries(paths.filter((p) => known.has(blobOf.get(p)!)).map((p) => [p, known.get(blobOf.get(p)!)!])),
  }));
  const history: History = { total, commits, complete: pages <= MAX_COMMIT_PAGES, points };
  onPoints(history);
  return { ...history, arrivals: await traceArrivals(meta, points, token) };
}

const TRACE_JOBS = 20;
const TRACE_MS = 10_000;

/**
 * Finds the commit that brought in each technology and table, by narrowing down the versions of the file that
 * names it. A file that was moved is followed to its old place. Anything not certain, or not found in time, is
 * left out: the stage it arrived in is known either way.
 */
export async function traceArrivals(meta: RepoMeta, points: HistoryPoint[], token?: string): Promise<Arrival[]> {
  const base = `/repos/${meta.owner}/${meta.name}`;
  const stopAt = Date.now() + TRACE_MS;
  const out: Arrival[] = [];
  const texts = new Map<string, Promise<ReturnType<typeof namesIn> | null>>();
  const at = (sha: string, path: string) => {
    const key = `${sha} ${path}`;
    let hit = texts.get(key);
    if (!hit) texts.set(key, hit = readFiles({ ...meta, sha }, [path], token).then((r) => path in r ? namesIn(path, r[path]) : null).catch(() => null));
    return hit;
  };
  await pool(toTrace(points).slice(0, TRACE_JOBS), TRACE_JOBS, async (job) => {
    let path = job.path, from = points[job.point].commit.sha;
    let open = [...job.tech.map((name) => ({ kind: "tech" as const, name })), ...job.tables.map((name) => ({ kind: "tables" as const, name }))];
    try {
      // each round reads one page of the file's history, or the history of the place it was moved from
      for (let round = 0; round < 4 && open.length && Date.now() < stopAt; round++) {
        const versions = await gh<GhCommit[]>(`${base}/commits?per_page=${PER_PAGE}&sha=${from}&path=${encodeURIComponent(path)}`, token); // newest first
        if (!versions.length) return;
        const oldest = versions[versions.length - 1];
        const [start, newest] = await Promise.all([at(oldest.sha, path), at(versions[0].sha, path)]);
        if (!start) return; // couldn't read it: nothing certain can be said
        const older = open.filter((x) => start[x.kind].has(x.name));
        await pool(open.filter((x) => !start[x.kind].has(x.name)), 40, async (x) => {
          let lo = 0, hi = versions.length - 1; // versions[lo] has it (checked below), versions[hi] doesn't
          if (!newest?.[x.kind].has(x.name)) return;
          while (hi - lo > 1) {
            if (Date.now() > stopAt) return;
            // three versions at a time cut the range to a quarter for the wait of one
            const probes = [...new Set([1, 2, 3].map((q) => lo + Math.round(((hi - lo) * q) / 4)))].filter((v) => v > lo && v < hi);
            const names = await Promise.all(probes.map((v) => at(versions[v].sha, path)));
            if (names.some((n) => !n)) return;
            const lacks = names.findIndex((n) => !n![x.kind].has(x.name));
            if (lacks < 0) lo = probes[probes.length - 1];
            else { hi = probes[lacks]; if (lacks) lo = probes[lacks - 1]; }
          }
          out.push(arrival(x, versions[lo]));
        });
        if (!older.length) return;
        const detail = await gh<{ parents: { sha: string }[]; files?: { filename: string; previous_filename?: string }[] }>(`${base}/commits/${oldest.sha}`, token);
        const before = detail.files?.find((f) => f.filename === path)?.previous_filename;
        if (versions.length < PER_PAGE && !before) { out.push(...older.map((x) => arrival(x, oldest))); return; } // the file began with it
        if (!detail.parents[0]) return;
        open = older; from = detail.parents[0].sha; path = before ?? path;
      }
    } catch { /* a slow or refused lookup only costs this detail */ }
  });
  return out;
}

const arrival = (x: { kind: Arrival["kind"]; name: string }, c: GhCommit): Arrival =>
  ({ ...x, sha: c.sha, date: c.commit.author?.date ?? "", message: c.commit.message.slice(0, 600) });

async function pool<T>(items: T[], width: number, run: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: width }, async () => { while (i < items.length) await run(items[i++]); }));
}
