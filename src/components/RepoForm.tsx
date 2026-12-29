"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { cloneToPath } from "@/lib/github";
import { libraryItems } from "@/lib/memory";

/** Same rules as the server (src/lib/github.ts parseRepoInput), so mistakes show up before a request. */
function parse(input: string): { owner: string; repo: string } | null {
  let s = cloneToPath(input.trim()).replace(/\/+$/, "").replace(/\.git$/i, "");
  s = s.replace(/^https?:\/\/(www\.)?github\.com\//i, "").replace(/^(www\.)?github\.com\//i, "");
  const m = s.match(/^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})(?:[/?#].*)?$/);
  if (!m || m[2] === "." || m[2] === "..") return null;
  return { owner: m[1], repo: m[2] };
}

export function RepoForm({ autoFocus = false }: { autoFocus?: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    const items = libraryItems().filter((x) => parse(x.fullName));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRecent(items.slice(0, 4).map((x) => x.fullName));
    setTotal(items.length);
  }, []);

  const go = (input: string) => {
    const p = parse(input);
    if (!p) { setError("Paste a GitHub link like https://github.com/owner/repo, or just owner/repo"); return; }
    router.push(`/r/${encodeURIComponent(p.owner)}/${encodeURIComponent(p.repo)}`);
  };

  return (
    <div>
      <form onSubmit={(e) => { e.preventDefault(); go(value); }}
        className="flex h-12 items-center rounded-xl border border-line-strong bg-paper pl-4 pr-1.5 transition-colors duration-150 focus-within:border-cyan/70 focus-within:ring-2 focus-within:ring-cyan/15">
        <label htmlFor="repo" className="sr-only">GitHub repository link</label>
        <span className="hidden font-mono text-sm text-faint sm:inline" aria-hidden>github.com/</span>
        <input id="repo" value={value} autoFocus={autoFocus} onChange={(e) => { setValue(e.target.value); setError(""); }}
          placeholder="owner/repo" spellCheck={false} autoComplete="off" inputMode="url"
          className="h-full min-w-0 flex-1 bg-transparent font-mono text-sm outline-none placeholder:text-faint focus-visible:outline-none" />
        <button type="submit" className="inline-flex h-9 items-center gap-2 rounded-lg bg-chalk px-4 text-sm font-medium text-ink transition-[background-color,transform] duration-150 hover:opacity-90 active:scale-[0.98]">
          Break it down <ArrowRight size={15} strokeWidth={1.5} aria-hidden />
        </button>
      </form>
      {error && <p role="alert" className="mt-2 text-sm text-amber">{error}</p>}
      {recent.length > 0 && (
        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-faint">
          <span>Opened recently</span>
          {recent.map((r) => (
            <button key={r} onClick={() => go(r)} className="font-mono text-muted transition-colors duration-150 hover:text-chalk">{r}</button>
          ))}
          <Link href="/library" className="text-muted underline decoration-line-strong underline-offset-4 transition-colors duration-150 hover:text-chalk">
            {total > recent.length ? `All ${total} in your library` : "Your library"}
          </Link>
        </p>
      )}
    </div>
  );
}
