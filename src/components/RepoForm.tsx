"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

const RECENT_KEY = "blueprint:recent";

/** Same rules as the server (src/lib/github.ts parseRepoInput), so mistakes show up before a request. */
function parse(input: string): { owner: string; repo: string } | null {
  let s = input.trim().replace(/\.git$/, "").replace(/\/+$/, "");
  s = s.replace(/^https?:\/\/(www\.)?github\.com\//i, "").replace(/^(www\.)?github\.com\//i, "");
  const m = s.match(/^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})(?:[/?#].*)?$/);
  if (!m || m[2] === "." || m[2] === "..") return null;
  return { owner: m[1], repo: m[2] };
}

export function rememberRepo(owner: string, repo: string) {
  try {
    const list = (JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as string[]).filter((x) => typeof x === "string" && x.toLowerCase() !== `${owner}/${repo}`.toLowerCase());
    localStorage.setItem(RECENT_KEY, JSON.stringify([`${owner}/${repo}`, ...list].slice(0, 8)));
  } catch {}
}

export function RepoForm({ autoFocus = false }: { autoFocus?: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [recent, setRecent] = useState<string[]>([]);

  useEffect(() => {
    try {
      const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (Array.isArray(list)) setRecent(list.filter((x): x is string => typeof x === "string" && !!parse(x)).slice(0, 8));
    } catch {}
  }, []);

  const go = (input: string) => {
    const p = parse(input);
    if (!p) { setError("Paste a GitHub link like https://github.com/owner/repo, or just owner/repo."); return; }
    rememberRepo(p.owner, p.repo);
    router.push(`/r/${encodeURIComponent(p.owner)}/${encodeURIComponent(p.repo)}`);
  };

  return (
    <div>
      <form onSubmit={(e) => { e.preventDefault(); go(value); }} className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="repo" className="sr-only">GitHub repository link</label>
        <input id="repo" value={value} autoFocus={autoFocus} onChange={(e) => { setValue(e.target.value); setError(""); }}
          placeholder="https://github.com/owner/repo" spellCheck={false} autoComplete="off" inputMode="url"
          className="h-12 flex-1 rounded-lg border border-line-strong bg-ink/80 px-4 font-mono text-sm outline-none placeholder:text-faint focus:border-cyan" />
        <button type="submit" className="h-12 rounded-lg bg-cyan px-6 font-medium text-ink hover:bg-cyan/90">Break it down</button>
      </form>
      {error && <p role="alert" className="mt-2 text-sm text-amber">{error}</p>}
      {recent.length > 0 && (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-faint">
          Recent:
          {recent.map((r) => <button key={r} onClick={() => go(r)} className="rounded border border-line px-2 py-0.5 font-mono text-muted hover:border-cyan hover:text-chalk">{r}</button>)}
        </p>
      )}
    </div>
  );
}
