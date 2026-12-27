import "server-only";
import type { Facts } from "../analyze";
import { RepoError, validName } from "../github";
import { HttpError } from "./guard";
import { optedOut } from "./optout";
import { loadRepo } from "./repo";
import { getJson, incr, setJson } from "./store";

/**
 * The small summary behind a repository's link preview (and its page description).
 *
 * Link previews are fetched by crawlers whenever someone pastes a link, so this is careful:
 * public repositories only (no session is ever used), a long-lived cache of a few hundred bytes,
 * and a site-wide hourly cap on building new ones. Past the cap, or for anything that isn't a
 * readable public repo, callers get null and show a plain card with just the name.
 * Building a card doesn't count as a visit in the usage stats or the explore list.
 */
export type RepoCard = {
  fullName: string; description: string | null; stars: number; sha: string;
  stack: string[]; flow: string[]; routes: number; entities: number; languages: string[];
};

const CARDS_PER_HOUR = Number(process.env.CARDS_PER_HOUR ?? 120);
const key = (owner: string, repo: string) => `card:v1:${owner}/${repo}`.toLowerCase();

/** The main path through the architecture graph, from the user inwards, as up to five labels. */
export function mainFlow(g: Facts["architecture"]): string[] {
  const start = g.nodes.find((n) => n.kind === "user") ?? g.nodes.find((n) => n.kind === "client") ?? g.nodes[0];
  if (!start) return [];
  const out = [start];
  let cur = start;
  while (out.length < 5) {
    const next = g.edges.filter((e) => e.from === cur.id).map((e) => g.nodes.find((n) => n.id === e.to)).find((n) => n && !out.includes(n));
    if (!next) break;
    out.push(next);
    cur = next;
  }
  return out.map((n) => n.label);
}

export function cardFrom(f: Facts): RepoCard {
  return {
    fullName: f.repo.fullName, description: f.repo.description?.slice(0, 220) ?? null, stars: f.repo.stars, sha: f.repo.sha,
    stack: f.stack.slice(0, 8).map((s) => s.name), flow: mainFlow(f.architecture), routes: f.routes.filter((r) => r.kind === "api").length,
    entities: f.dataModel.entities.length, languages: f.languages.slice(0, 3).map((l) => l.name),
  };
}

export async function repoCard(owner: string, repo: string, opts: { build?: boolean } = {}): Promise<RepoCard | null> {
  if (!validName(owner, repo) || optedOut(owner, repo)) return null;
  const hit = await getJson<RepoCard>(key(owner, repo));
  if (hit) return hit;
  if (!opts.build) return null;
  try {
    const { facts } = await loadRepo(owner, repo, {
      onFetch: async () => {
        const n = await incr(`rl:cards:${new Date().toISOString().slice(0, 13)}`, 3600);
        if (n > CARDS_PER_HOUR) throw new HttpError("busy", 429);
      },
    });
    if (facts.repo.private) return null; // never, since no session is passed, but stated for safety
    const card = cardFrom(facts);
    await setJson(key(owner, repo), card, 7 * 86400);
    return card;
  } catch (e) {
    if (e instanceof RepoError || e instanceof HttpError) return null;
    return null;
  }
}

/** Saves a card when a public repo is analysed anyway, so previews are ready before anyone shares. */
export async function rememberCard(f: Facts): Promise<void> {
  if (f.repo.private) return;
  try { await setJson(key(f.repo.owner, f.repo.name), cardFrom(f), 7 * 86400); } catch { /* best effort */ }
}
