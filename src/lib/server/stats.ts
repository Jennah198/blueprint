import "server-only";
import { createHmac } from "node:crypto";
import { addToSet, addUnique, bump, countUnique, incr, peek, removeFromSet, setSize, sharedStore, top } from "./store";

/**
 * Usage tracker: how many people use Blueprint and how many repositories have been analysed.
 *
 * Privacy by design. No names, emails, IPs or tokens are stored:
 * - signed-in users are counted by a keyed hash of their GitHub user ID (can't be turned back into the ID
 *   without SESSION_SECRET);
 * - visitors are counted approximately with HyperLogLog over a keyed hash of IP + day, which stores no
 *   readable members at all and can't link days together;
 * - public repository names are kept (they're public anyway); private repositories are only counted.
 *
 * With Upstash Redis configured the numbers are shared and permanent. Without it they live in one
 * server instance's memory and reset, which the stats page says plainly.
 */

const FOREVER = 10 * 365 * 24 * 3600;
const DAY_TTL = 400 * 24 * 3600;
const key = (k: string) => `stats:v1:${k}`;

export function day(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

function pseudonym(kind: string, value: string): string {
  const secret = process.env.SESSION_SECRET || "blueprint-stats";
  return createHmac("sha256", secret).update(`${kind}:${value}`).digest("base64url").slice(0, 22);
}

/** Never lets counting break a request. */
async function quietly(work: () => Promise<unknown>) {
  try { await work(); } catch { /* counting is best effort */ }
}

export function recordAnalysis(repo: { fullName: string; private: boolean }, ip: string) {
  return quietly(async () => {
    const today = day();
    await Promise.all([
      incr(key("analyses"), FOREVER),
      incr(key(`analyses:${today}`), DAY_TTL),
      incr(key(repo.private ? "analyses:private" : "analyses:public"), FOREVER),
      repo.private ? Promise.resolve() : addToSet(key("repos"), repo.fullName.toLowerCase()),
      repo.private ? Promise.resolve() : bump(key("top"), repo.fullName),
      addUnique(key(`people:${today}`), pseudonym(`ip:${today}`, ip), DAY_TTL),
    ]);
  });
}

export function recordSignIn(uid: number) {
  return quietly(async () => {
    const today = day();
    const isNew = await addToSet(key("users"), pseudonym("uid", String(uid)));
    await Promise.all([
      incr(key("signins"), FOREVER),
      incr(key(`signins:${today}`), DAY_TTL),
      isNew ? incr(key(`newusers:${today}`), DAY_TTL) : Promise.resolve(),
    ]);
  });
}

/** Removes someone from the signed-in people count when they delete their account. Throws if it couldn't. */
export function forgetUser(uid: number) {
  return removeFromSet(key("users"), pseudonym("uid", String(uid)));
}

export function recordAi(kind: "explain" | "chat") {
  return quietly(() => incr(key(`ai:${kind}`), FOREVER));
}

export type Stats = {
  shared: boolean;
  analyses: number; publicAnalyses: number; privateAnalyses: number; uniqueRepos: number;
  users: number; signIns: number; aiExplanations: number; aiChats: number;
  people: { today: number; week: number; month: number };
  days: { day: string; analyses: number; signIns: number; newUsers: number }[];
  topRepos: { member: string; score: number }[];
};

export async function readStats(dayCount = 30): Promise<Stats> {
  const dates = Array.from({ length: dayCount }, (_, i) => day(new Date(Date.now() - (dayCount - 1 - i) * 86400000)));
  const people = (n: number) => countUnique(dates.slice(-n).map((d) => key(`people:${d}`)));
  const [analyses, pub, priv, uniqueRepos, users, signIns, aiExplanations, aiChats, today, week, month, topRepos, days] = await Promise.all([
    peek(key("analyses")), peek(key("analyses:public")), peek(key("analyses:private")), setSize(key("repos")),
    setSize(key("users")), peek(key("signins")), peek(key("ai:explain")), peek(key("ai:chat")),
    people(1), people(7), people(dayCount), top(key("top"), 10),
    Promise.all(dates.map(async (d) => ({
      day: d,
      analyses: await peek(key(`analyses:${d}`)),
      signIns: await peek(key(`signins:${d}`)),
      newUsers: await peek(key(`newusers:${d}`)),
    }))),
  ]);
  return {
    shared: sharedStore, analyses, publicAnalyses: pub, privateAnalyses: priv, uniqueRepos, users, signIns,
    aiExplanations, aiChats, people: { today, week, month }, days, topRepos,
  };
}

/** Who may open /stats: GitHub logins listed in STATS_ADMINS (comma separated), default the site owner. */
export function isStatsAdmin(login: string | undefined): boolean {
  if (!login) return false;
  const admins = (process.env.STATS_ADMINS ?? "Jennah198").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return admins.includes(login.toLowerCase());
}

/** True when the person viewing this page (server components) is a site admin. */
export async function viewerIsAdmin(): Promise<boolean> {
  const { cookies } = await import("next/headers");
  const { SESSION_COOKIE, sessionFromCookie } = await import("./session");
  const s = sessionFromCookie((await cookies()).get(SESSION_COOKIE)?.value);
  return Boolean(s && isStatsAdmin(s.login));
}
