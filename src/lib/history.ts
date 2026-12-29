/** Reads a repository's past from GitHub: its commits, and the state of the code at a few points along the way. */
import { choosePoints, pointFiles, type History, type HistoryCommit, type HistoryPoint } from "./analyze/evolution";
import { gh, ghJson, ghRaw, readFiles, RepoError, type RepoMeta } from "./github";

type GhCommit = { sha: string; commit: { message: string; author: { name?: string; date: string } | null } };
const PER_PAGE = 100;
const MAX_COMMIT_PAGES = 12;

/**
 * The history behind a repository: every commit message (or, past 1,200 commits, a sample spread evenly over
 * the whole history that always includes the start), and the state of the code at a few points along it.
 */
export async function fetchHistory(meta: RepoMeta, token?: string): Promise<History> {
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
  await pool(jobs.filter((j) => j.need.length), 3, async (j) => {
    const read = await readFiles({ ...meta, sha: j.c.sha }, j.need, token);
    for (const [p, text] of Object.entries(read)) known.set(j.blobOf.get(p)!, text);
  });
  const points: HistoryPoint[] = plans.map(({ c, tree, blobOf, paths }) => ({
    commit: c, truncated: cut.has(c.sha), tree: tree.map(({ path, blob }) => ({ path, blob })),
    files: Object.fromEntries(paths.filter((p) => known.has(blobOf.get(p)!)).map((p) => [p, known.get(blobOf.get(p)!)!])),
  }));
  return { total, commits, complete: pages <= MAX_COMMIT_PAGES, points };
}

async function pool<T>(items: T[], width: number, run: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: width }, async () => { while (i < items.length) await run(items[i++]); }));
}
