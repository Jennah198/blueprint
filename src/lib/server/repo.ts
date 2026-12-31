import "server-only";
import { buildFacts, type Facts } from "../analyze";
import { fetchSnapshot, validName, RepoError, type Snapshot } from "../github";
import { refuseIfOptedOut } from "./optout";
import type { Session } from "./session";
import { getJson, localGet, localSet, setJson } from "./store";

const FACTS_VERSION = "f13"; // f13: a header in include/ belongs to the folder with its code; f12: C, C++ and Rust in the module map, their source read first; f11: nested Go routes, Gorilla subrouters, readable Django patterns, inherited EF columns; f10: examples and docs no longer count as the project's stack; Elixir; every models.py read

export type Loaded = { facts: Facts; files: Record<string, string> };

/**
 * Loads a repository. Public repos are shared between visitors through the caches. If the repo isn't
 * public and the visitor is signed in, it's read with their own token and kept only in this server's
 * memory under their user id, briefly: private code never enters the shared cache.
 */
export async function loadRepo(owner: string, repo: string, opts: { onFetch?: () => Promise<void>; session?: Session | null } = {}): Promise<Loaded & { cached: boolean }> {
  refuseIfOptedOut(owner, repo);
  try {
    return await loadPublic(owner, repo, opts);
  } catch (e) {
    if (!(e instanceof RepoError) || e.status !== 404 || !opts.session) throw e;
    return loadPrivate(owner, repo, opts.session, opts.onFetch);
  }
}

async function loadPrivate(owner: string, repo: string, session: Session, onFetch?: () => Promise<void>): Promise<Loaded & { cached: boolean }> {
  const key = `psnap:${session.uid}:${owner}/${repo}`.toLowerCase();
  const hit = localGet<Snapshot>(key);
  if (hit) return { facts: buildFacts(hit), files: hit.files, cached: true };
  await onFetch?.();
  let snap: Snapshot;
  try {
    snap = await fetchSnapshot(owner, repo, session.token);
  } catch (e) {
    if (e instanceof RepoError && e.status === 401) throw Object.assign(e, { code: "expired" });
    if (e instanceof RepoError && e.status === 404) {
      throw Object.assign(new RepoError("Not found. If it's private, the owner needs to give Blueprint access to it, and you need access on GitHub.", 404), { code: "no_access" });
    }
    throw e;
  }
  localSet(key, snap, 600);
  return { facts: buildFacts(snap), files: snap.files, cached: false };
}

async function loadPublic(owner: string, repo: string, opts: { onFetch?: () => Promise<void> }): Promise<Loaded & { cached: boolean }> {
  if (!validName(owner, repo)) throw new RepoError("Invalid repository name.");
  const id = `${owner}/${repo}`.toLowerCase();
  const snap = localGet<Snapshot>(`snap:${id}`);
  const latest = await getJson<{ facts: Facts }>(`latest:${FACTS_VERSION}:${id}`);
  if (snap && latest && latest.facts.repo.sha === snap.meta.sha) return { facts: latest.facts, files: snap.files, cached: true };
  if (snap) {
    const facts = buildFacts(snap);
    await setJson(`latest:${FACTS_VERSION}:${id}`, { facts }, 900);
    return { facts, files: snap.files, cached: true };
  }
  await opts.onFetch?.();
  const fresh = await fetchSnapshot(owner, repo);
  localSet(`snap:${id}`, fresh, 1800);
  const facts = buildFacts(fresh);
  await setJson(`latest:${FACTS_VERSION}:${id}`, { facts }, 900);
  return { facts, files: fresh.files, cached: false };
}

/** Facts only (no file contents): served from the shared cache when another visitor just analysed it. */
export async function loadFacts(owner: string, repo: string, onFetch: () => Promise<void>, session?: Session | null): Promise<Facts> {
  if (!validName(owner, repo)) throw new RepoError("Invalid repository name.");
  refuseIfOptedOut(owner, repo);
  const id = `${owner}/${repo}`.toLowerCase();
  const latest = await getJson<{ facts: Facts }>(`latest:${FACTS_VERSION}:${id}`);
  if (latest) return latest.facts;
  return (await loadRepo(owner, repo, { onFetch, session })).facts;
}
