"use client";
import type { Checks } from "./llm/verify";

/**
 * What Blueprint remembers in this browser (localStorage), so explanations and conversations survive a
 * refresh, closing the tab, or signing out. Only public repositories are ever written here; private
 * ones live in the open page only. Nothing here is sent anywhere.
 *
 * Every entry is listed in an index with its last-used time, so when the browser's storage fills up
 * (usually ~5 MB) the least recently used entries are removed first.
 */

const PREFIX = "blueprint:";
const INDEX = `${PREFIX}index:v1`;
const LIBRARY = `${PREFIX}library:v1`;
const OLD_RECENT = `${PREFIX}recent`;
const MAX_ENTRIES = 160;

export type LibraryItem = {
  fullName: string; // owner/name as GitHub writes it
  description: string | null;
  language: string | null;
  stack: string[];
  stars: number;
  sha: string;
  firstSeen: number;
  lastSeen: number;
  visits: number;
};

export type SavedExplanation<T = unknown> = { sha: string; data: T; by: string; at: string; checks?: Checks };
export type SavedChat = { role: "user" | "assistant"; content: string; sources?: string[]; read?: string[]; confidence?: string; unverifiedCode?: number }[];

const id = (fullName: string) => fullName.toLowerCase();
const xKey = (fullName: string, section: string) => `${PREFIX}x:${id(fullName)}:${section}`;
const cKey = (fullName: string, mode: string) => `${PREFIX}c:${id(fullName)}:${mode}`;

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function index(): Record<string, number> {
  const v = read<Record<string, number>>(INDEX);
  return v && typeof v === "object" ? v : {};
}

function evict(count: number) {
  const idx = index();
  for (const [k] of Object.entries(idx).sort((a, b) => a[1] - b[1]).slice(0, count)) {
    localStorage.removeItem(k);
    delete idx[k];
  }
  localStorage.setItem(INDEX, JSON.stringify(idx));
}

/** Writes a value; on a full storage it frees the oldest entries and tries again. */
function write(key: string, value: unknown, track = true) {
  const text = JSON.stringify(value);
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      localStorage.setItem(key, text);
      if (track) {
        const idx = index();
        idx[key] = Date.now();
        localStorage.setItem(INDEX, JSON.stringify(idx));
        if (Object.keys(idx).length > MAX_ENTRIES) evict(Object.keys(idx).length - MAX_ENTRIES);
      }
      return;
    } catch {
      evict(10); // storage full
    }
  }
}

function touch(key: string) {
  try {
    const idx = index();
    if (key in idx) { idx[key] = Date.now(); localStorage.setItem(INDEX, JSON.stringify(idx)); }
  } catch { /* ignore */ }
}

// ---- library: every public repo opened in this browser ------------------------------------------------

export function libraryItems(): LibraryItem[] {
  const list = read<LibraryItem[]>(LIBRARY);
  const items = Array.isArray(list) ? list.filter((x) => x && typeof x.fullName === "string") : [];
  // carry over the old "recent" list once
  const old = read<string[]>(OLD_RECENT);
  if (Array.isArray(old) && old.length) {
    const now = Date.now();
    for (const [i, name] of old.entries()) {
      if (typeof name === "string" && !items.some((x) => id(x.fullName) === id(name))) {
        items.push({ fullName: name, description: null, language: null, stack: [], stars: 0, sha: "", firstSeen: now - i, lastSeen: now - i, visits: 1 });
      }
    }
    try { localStorage.removeItem(OLD_RECENT); localStorage.setItem(LIBRARY, JSON.stringify(items)); } catch { /* ignore */ }
  }
  return items.sort((a, b) => b.lastSeen - a.lastSeen); // stable: ties keep their stored order
}

export function rememberVisit(item: Omit<LibraryItem, "firstSeen" | "lastSeen" | "visits">) {
  const items = libraryItems();
  const now = Date.now();
  const existing = items.find((x) => id(x.fullName) === id(item.fullName));
  const next = existing
    ? [{ ...existing, ...item, lastSeen: now, visits: existing.visits + 1 }, ...items.filter((x) => x !== existing)]
    : [{ ...item, firstSeen: now, lastSeen: now, visits: 1 }, ...items];
  write(LIBRARY, next.slice(0, 300), false);
}

export function forgetRepo(fullName: string) {
  const items = libraryItems().filter((x) => id(x.fullName) !== id(fullName));
  write(LIBRARY, items, false);
  const idx = index();
  const prefixes = [`${PREFIX}x:${id(fullName)}:`, `${PREFIX}c:${id(fullName)}:`];
  for (const k of Object.keys(idx)) {
    if (prefixes.some((p) => k.startsWith(p))) { localStorage.removeItem(k); delete idx[k]; }
  }
  localStorage.setItem(INDEX, JSON.stringify(idx));
}

export function forgetEverything() {
  for (const k of Object.keys(localStorage)) {
    if (k.startsWith(PREFIX) && k !== `${PREFIX}settings`) localStorage.removeItem(k);
  }
}

/** What must not outlive a sign-in in this tab: which private repos AI was turned on for. */
export function forgetSession() {
  for (const k of Object.keys(sessionStorage)) if (k.startsWith(`${PREFIX}ai:`)) sessionStorage.removeItem(k);
}

/** Everything of Blueprint's in this browser, the visitor's own AI key included. */
export function wipeBrowser() {
  for (const store of [localStorage, sessionStorage]) for (const k of Object.keys(store)) if (k.startsWith(PREFIX)) store.removeItem(k);
}

/** How much is saved for a repo, for the library list. */
export function savedCounts(fullName: string): { explanations: number; chats: number } {
  const idx = index();
  const x = `${PREFIX}x:${id(fullName)}:`, c = `${PREFIX}c:${id(fullName)}:`;
  let explanations = 0, chats = 0;
  for (const k of Object.keys(idx)) {
    if (k.startsWith(x)) explanations++;
    else if (k.startsWith(c)) chats++;
  }
  return { explanations, chats };
}

// ---- explanations and conversations ------------------------------------------------------------------

export function loadExplanation<T>(fullName: string, section: string): SavedExplanation<T> | null {
  const key = xKey(fullName, section);
  const v = read<SavedExplanation<T>>(key);
  if (v) touch(key);
  return v;
}

export function saveExplanation(fullName: string, section: string, value: SavedExplanation) {
  write(xKey(fullName, section), value);
}

export function loadChat(fullName: string, mode: string): SavedChat {
  const key = cKey(fullName, mode);
  const v = read<SavedChat>(key);
  if (v) touch(key);
  return Array.isArray(v) ? v : [];
}

export function saveChat(fullName: string, mode: string, messages: SavedChat) {
  const key = cKey(fullName, mode);
  if (!messages.length) { localStorage.removeItem(key); const idx = index(); delete idx[key]; localStorage.setItem(INDEX, JSON.stringify(idx)); return; }
  write(key, messages.slice(-40));
}
