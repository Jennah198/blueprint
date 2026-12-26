"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Search, Trash2 } from "lucide-react";
import { forgetEverything, forgetRepo, libraryItems, savedCounts, type LibraryItem } from "@/lib/memory";
import { RepoCard } from "./RepoCard";
import { btnQuiet, btnSecondary } from "./ui";

function ago(ts: number) {
  const s = Math.max(1, Math.round((Date.now() - ts) / 1000));
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  const d = Math.round(s / 86400);
  return d < 31 ? `${d} d ago` : new Date(ts).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export function Library() {
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const [q, setQ] = useState("");
  const [confirmAll, setConfirmAll] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setItems(libraryItems()), []);

  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (items ?? []).filter((i) => !n || i.fullName.toLowerCase().includes(n) || i.stack.some((s) => s.toLowerCase().includes(n)) || (i.description ?? "").toLowerCase().includes(n));
  }, [items, q]);

  return (
    <div className="mx-auto max-w-6xl px-6 pb-24 pt-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-medium tracking-tight">Your library</h1>
          <p className="mt-2 max-w-2xl text-muted">
            Every public repository you&apos;ve opened, with the explanations and conversations you saved. It lives in this
            browser only. Private repos are never kept here.
          </p>
        </div>
        {items && items.length > 0 && (
          confirmAll ? (
            <span className="flex items-center gap-2 text-sm">
              <span className="text-muted">Remove everything saved in this browser?</span>
              <button className={btnSecondary} onClick={() => { forgetEverything(); setItems([]); setConfirmAll(false); }}>Remove all</button>
              <button className={btnQuiet} onClick={() => setConfirmAll(false)}>Keep</button>
            </span>
          ) : (
            <button className={btnQuiet} onClick={() => setConfirmAll(true)}><Trash2 size={14} strokeWidth={1.5} aria-hidden /> Clear library</button>
          )
        )}
      </div>

      {items === null ? null : items.length === 0 ? (
        <div className="mt-12 rounded-xl border border-dashed border-line-strong p-10 text-center">
          <p className="text-chalk">Nothing here yet</p>
          <p className="mt-1 text-sm text-muted">Repositories you open appear here, with anything you saved.</p>
          <Link href="/" className={`${btnSecondary} mt-5`}>Analyse a repository</Link>
        </div>
      ) : (
        <>
          <label className="relative mt-8 block max-w-sm">
            <Search size={16} strokeWidth={1.5} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" aria-hidden />
            <span className="sr-only">Search your library</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search"
              className="h-10 w-full rounded-lg border border-line bg-paper pl-9 pr-3 text-sm outline-none transition-colors placeholder:text-faint focus:border-line-strong" />
          </label>
          <p className="mt-4 font-mono text-xs tabular-nums text-faint">{shown.length} of {items.length} repositories</p>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((i) => {
              const c = savedCounts(i.fullName);
              return (
                <RepoCard key={i.fullName} fullName={i.fullName} description={i.description} language={i.language} stack={i.stack}
                  meta={<>
                    <span>{ago(i.lastSeen)}</span>
                    {i.visits > 1 && <span>{i.visits} visits</span>}
                    {c.explanations > 0 && <span>{c.explanations} saved {c.explanations === 1 ? "explanation" : "explanations"}</span>}
                    {c.chats > 0 && <span>{c.chats} {c.chats === 1 ? "conversation" : "conversations"}</span>}
                  </>}
                  action={
                    <button aria-label={`Remove ${i.fullName} from your library`} title="Remove from library"
                      onClick={() => { forgetRepo(i.fullName); setItems(libraryItems()); }}
                      className="rounded-md p-1.5 text-faint opacity-0 transition-[opacity,color] duration-150 hover:text-chalk focus:opacity-100 group-hover:opacity-100">
                      <Trash2 size={14} strokeWidth={1.5} aria-hidden />
                    </button>
                  } />
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
