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
const memory = new Map<string, Entry>();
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
