import "server-only";
import { optedOut } from "./optout";
import type { Facts } from "../analyze";
import { pushList, readList } from "./store";

/**
 * "Explored on Blueprint": public repositories people have recently analysed, shown on the home and
 * explore pages. Only public repos are recorded, never who looked at them. To keep the public page
 * from being used to advertise spam or abusive repos, only repos with at least EXPLORE_MIN_STARS stars
 * are listed (default 5).
 */

export type Explored = { fullName: string; description: string | null; language: string | null; stack: string[]; stars: number; at: number };

const KEY = "explore:v1";
const minStars = () => Math.max(0, Number(process.env.EXPLORE_MIN_STARS ?? 5) || 0);

export async function recordExplored(f: Facts): Promise<void> {
  if (f.repo.private || f.repo.stars < minStars()) return;
  const item: Explored = {
    fullName: f.repo.fullName,
    description: f.repo.description ? f.repo.description.slice(0, 180) : null,
    language: f.languages[0]?.name ?? null,
    stack: f.stack.filter((s) => !/TypeScript|ESLint|Prettier|dotenv/i.test(s.name)).slice(0, 5).map((s) => s.name),
    stars: f.repo.stars,
    at: Date.now(),
  };
  await pushList(KEY, item, 300).catch(() => {});
}

/** Most recent first, one entry per repo. */
export async function listExplored(limit: number): Promise<Explored[]> {
  const seen = new Set<string>();
  const out: Explored[] = [];
  for (const e of await readList<Explored>(KEY, 300)) {
    if (!e || typeof e.fullName !== "string") continue;
    const k = e.fullName.toLowerCase();
    const [owner = "", repo = ""] = k.split("/");
    if (seen.has(k) || e.stars < minStars() || optedOut(owner, repo)) continue;
    seen.add(k);
    out.push(e);
    if (out.length >= limit) break;
  }
  return out;
}
