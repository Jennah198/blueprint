import "server-only";
import { buildFacts, type Facts } from "../analyze";
import { fetchSnapshot, validName, RepoError, type Snapshot } from "../github";
import { getJson, localGet, localSet, setJson } from "./store";

const FACTS_VERSION = "f4";

export type Loaded = { facts: Facts; files: Record<string, string> };

/** Loads a repository, reusing recent work so GitHub isn't asked twice within a few minutes. */
export async function loadRepo(owner: string, repo: string, opts: { onFetch?: () => Promise<void> } = {}): Promise<Loaded & { cached: boolean }> {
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
export async function loadFacts(owner: string, repo: string, onFetch: () => Promise<void>): Promise<Facts> {
  if (!validName(owner, repo)) throw new RepoError("Invalid repository name.");
  const id = `${owner}/${repo}`.toLowerCase();
  const latest = await getJson<{ facts: Facts }>(`latest:${FACTS_VERSION}:${id}`);
  if (latest) return latest.facts;
  return (await loadRepo(owner, repo, { onFetch })).facts;
}
