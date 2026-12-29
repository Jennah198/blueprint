import "server-only";
import { buildEvolution, type Evolution, type History } from "../analyze/evolution";
import { RepoError } from "../github";
import { fetchHistory } from "../history";
import { loadFacts } from "./repo";
import type { Session } from "./session";
import { getJson, localGet, localSet, setJson } from "./store";

const VERSION = "v2";

/**
 * How a repository grew. A commit's past never changes, so a public answer is kept for two weeks under the
 * commit it was worked out for. A private one stays in this server's memory, briefly, under the visitor's id.
 * onDraft gets the stages first, before the commits behind them are found.
 */
export async function loadEvolution(owner: string, repo: string, onFetch: () => Promise<void>, session?: Session | null, onDraft: (e: Evolution) => void = () => {}): Promise<Evolution> {
  const { repo: meta, routes, languages } = await loadFacts(owner, repo, onFetch, session);
  const today = { routes, languages: languages.map((l) => l.name) };
  const key = `evo:${VERSION}:${meta.fullName}@${meta.sha}`.toLowerCase();
  const draft = (h: History) => onDraft(buildEvolution(h, today));
  if (meta.private) {
    if (!session) throw new RepoError("Repository not found. Is it public, and is the name right?", 404);
    const mine = `${key}:${session.uid}`;
    const hit = localGet<Evolution>(mine);
    if (hit) return hit;
    await onFetch();
    const evolution = buildEvolution(await fetchHistory(meta, session.token, draft), today);
    localSet(mine, evolution, 600);
    return evolution;
  }
  const hit = await getJson<Evolution>(key);
  if (hit) return hit;
  await onFetch(); // reading a history costs GitHub requests, so it counts like analysing a repo
  const evolution = buildEvolution(await fetchHistory(meta, undefined, draft), today);
  await setJson(key, evolution, 14 * 86400);
  return evolution;
}
