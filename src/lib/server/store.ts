import "server-only";

/**
 * A tiny key-value store for caches and counters.
 *
 * With UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN (or Vercel KV's KV_REST_API_URL +
 * KV_REST_API_TOKEN) it uses Redis over HTTPS, so every server instance shares the same counters.
 * Without them it keeps everything in this process's memory, which is fine for one server and for
 * development but resets on restart.
 */

type Entry = { value: string; expires: number };
// On globalThis so pages and API routes (bundled separately by Next.js) share one memory in this process.
const gm = globalThis as unknown as { __blueprintMemory?: Map<string, Entry> };
const memory = (gm.__blueprintMemory ??= new Map<string, Entry>());
const MAX_MEMORY_ENTRIES = 2000;

const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
export const sharedStore = Boolean(url && token);

async function redis(command: (string | number)[]): Promise<unknown> {
  const res = await fetch(url!, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`store error ${res.status}`);
  return ((await res.json()) as { result: unknown }).result;
}

function sweep() {
  if (memory.size <= MAX_MEMORY_ENTRIES) return;
  const now = Date.now();
  for (const [k, v] of memory) if (v.expires < now) memory.delete(k);
  // still too big: drop the oldest insertions
  for (const k of memory.keys()) { if (memory.size <= MAX_MEMORY_ENTRIES * 0.8) break; memory.delete(k); }
}

export async function getJson<T>(key: string): Promise<T | null> {
  try {
    if (sharedStore) {
      const v = await redis(["GET", key]);
      return typeof v === "string" ? (JSON.parse(v) as T) : null;
    }
  } catch { /* fall back to memory */ }
  const e = memory.get(key);
  if (!e || e.expires < Date.now()) return null;
  return JSON.parse(e.value) as T;
}

export async function setJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
  const text = JSON.stringify(value);
  try {
    if (sharedStore && text.length < 900_000) { await redis(["SET", key, text, "EX", ttlSeconds]); return; }
  } catch { /* fall back to memory */ }
  memory.set(key, { value: text, expires: Date.now() + ttlSeconds * 1000 });
  sweep();
}

/** Adds 1 to a counter that expires after ttlSeconds; returns the new value. */
export async function incr(key: string, ttlSeconds: number): Promise<number> {
  try {
    if (sharedStore) {
      const n = Number(await redis(["INCR", key]));
      if (n === 1) await redis(["EXPIRE", key, ttlSeconds]);
      return n;
    }
  } catch { /* fall back to memory */ }
  const e = memory.get(key);
  const now = Date.now();
  const n = e && e.expires > now ? Number(e.value) + 1 : 1;
  memory.set(key, { value: String(n), expires: e && e.expires > now ? e.expires : now + ttlSeconds * 1000 });
  sweep();
  return n;
}

export async function peek(key: string): Promise<number> {
  try {
    if (sharedStore) return Number((await redis(["GET", key])) ?? 0);
  } catch { /* fall back to memory */ }
  const e = memory.get(key);
  return e && e.expires > Date.now() ? Number(e.value) : 0;
}

/** Process-local cache for big objects (repository snapshots) that shouldn't go to Redis. */
const local = new Map<string, { value: unknown; expires: number }>();
export function localGet<T>(key: string): T | null {
  const e = local.get(key);
  if (!e || e.expires < Date.now()) { local.delete(key); return null; }
  return e.value as T;
}
export function localSet(key: string, value: unknown, ttlSeconds: number) {
  if (local.size > 40) local.delete(local.keys().next().value!);
  local.set(key, { value, expires: Date.now() + ttlSeconds * 1000 });
}

/** Forgets every local entry whose key starts with the prefix (one person's private snapshots). */
export function localDrop(prefix: string) {
  for (const k of local.keys()) if (k.startsWith(prefix)) local.delete(k);
}

/** Adds an item to the front of a capped list (shared through Redis when configured). */
export async function pushList(key: string, value: unknown, max: number): Promise<void> {
  const text = JSON.stringify(value);
  try {
    if (sharedStore) { await redis(["LPUSH", key, text]); await redis(["LTRIM", key, 0, max - 1]); return; }
  } catch { /* fall back to memory */ }
  const list = lists.get(key) ?? [];
  list.unshift(text);
  lists.set(key, list.slice(0, max));
}

export async function readList<T>(key: string, count: number): Promise<T[]> {
  let raw: string[] = [];
  try {
    if (sharedStore) raw = ((await redis(["LRANGE", key, 0, count - 1])) as string[]) ?? [];
    else raw = (lists.get(key) ?? []).slice(0, count);
  } catch {
    raw = (lists.get(key) ?? []).slice(0, count);
  }
  return raw.flatMap((t) => { try { return [JSON.parse(t) as T]; } catch { return []; } });
}

// On globalThis so pages and API routes (bundled separately by Next.js) share one list in this process.
const g = globalThis as unknown as { __blueprintLists?: Map<string, string[]> };
const lists = (g.__blueprintLists ??= new Map<string, string[]>());

// ---- counting helpers for the usage tracker (src/lib/server/stats.ts) ----------------------------------
// The in-memory versions sit on globalThis so pages and API routes see the same numbers in one process.
const gs = globalThis as unknown as { __blueprintSets?: Map<string, Set<string>>; __blueprintZ?: Map<string, Map<string, number>> };
const sets = (gs.__blueprintSets ??= new Map<string, Set<string>>());
const zsets = (gs.__blueprintZ ??= new Map<string, Map<string, number>>());

/** Adds a member to a set (for unique counts); returns true if it was new. */
export async function addToSet(key: string, member: string): Promise<boolean> {
  try {
    if (sharedStore) return Number(await redis(["SADD", key, member])) === 1;
  } catch { /* fall back to memory */ }
  const s = sets.get(key) ?? new Set<string>();
  sets.set(key, s);
  if (s.has(member)) return false;
  s.add(member);
  return true;
}

/** Takes a member out of a set. Unlike counting, this must not fail quietly: someone asked to be removed. */
export async function removeFromSet(key: string, member: string): Promise<void> {
  if (sharedStore) await redis(["SREM", key, member]);
  sets.get(key)?.delete(member);
}

export async function setSize(key: string): Promise<number> {
  try {
    if (sharedStore) return Number(await redis(["SCARD", key]));
  } catch { /* fall back to memory */ }
  return sets.get(key)?.size ?? 0;
}

/** Approximate unique counting (HyperLogLog in Redis): stores no readable members at all. */
export async function addUnique(key: string, member: string, ttlSeconds: number): Promise<void> {
  try {
    if (sharedStore) { await redis(["PFADD", key, member]); await redis(["EXPIRE", key, ttlSeconds]); return; }
  } catch { /* fall back to memory */ }
  await addToSet(`hll:${key}`, member);
}

/** Unique members across several keys (e.g. 30 daily keys = monthly uniques). */
export async function countUnique(keys: string[]): Promise<number> {
  if (!keys.length) return 0;
  try {
    if (sharedStore) return Number(await redis(["PFCOUNT", ...keys]));
  } catch { /* fall back to memory */ }
  const all = new Set<string>();
  for (const k of keys) for (const m of sets.get(`hll:${k}`) ?? []) all.add(m);
  return all.size;
}

export async function bump(key: string, member: string): Promise<void> {
  try {
    if (sharedStore) { await redis(["ZINCRBY", key, 1, member]); return; }
  } catch { /* fall back to memory */ }
  const z = zsets.get(key) ?? new Map<string, number>();
  zsets.set(key, z);
  z.set(member, (z.get(member) ?? 0) + 1);
}

export async function top(key: string, n: number): Promise<{ member: string; score: number }[]> {
  try {
    if (sharedStore) {
      const flat = ((await redis(["ZRANGE", key, 0, n - 1, "REV", "WITHSCORES"])) as string[]) ?? [];
      const out: { member: string; score: number }[] = [];
      for (let i = 0; i + 1 < flat.length; i += 2) out.push({ member: flat[i], score: Number(flat[i + 1]) });
      return out;
    }
  } catch { /* fall back to memory */ }
  return [...(zsets.get(key) ?? new Map<string, number>())].sort((a, b) => b[1] - a[1]).slice(0, n).map(([member, score]) => ({ member, score }));
}

// ---- locks and refunds ------------------------------------------------------------------------------
const gl = globalThis as unknown as { __blueprintLocks?: Map<string, number> };
const locks = (gl.__blueprintLocks ??= new Map<string, number>());

/** Takes a short-lived lock; false if someone else holds it. Used so one AI answer is written once. */
export async function claim(key: string, ttlSeconds: number): Promise<boolean> {
  try {
    if (sharedStore) return (await redis(["SET", key, "1", "NX", "EX", ttlSeconds])) === "OK";
  } catch { /* fall back to memory */ }
  const now = Date.now();
  if ((locks.get(key) ?? 0) > now) return false;
  locks.set(key, now + ttlSeconds * 1000);
  return true;
}

export async function release(key: string): Promise<void> {
  try {
    if (sharedStore) { await redis(["DEL", key]); return; }
  } catch { /* fall back to memory */ }
  locks.delete(key);
}

/** Takes 1 back off a counter (a refund when the work it paid for failed). */
export async function decr(key: string): Promise<void> {
  try {
    if (sharedStore) { await redis(["DECR", key]); return; }
  } catch { /* fall back to memory */ }
  const e = memory.get(key);
  if (e) e.value = String(Math.max(0, Number(e.value) - 1));
}
