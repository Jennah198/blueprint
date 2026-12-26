"use client";

import { createContext, useContext } from "react";
import { githubFile } from "@/lib/client";

export type RepoCtx = { owner: string; repo: string; sha: string; isPrivate: boolean; aiAllowed: boolean };
export const RepoContext = createContext<RepoCtx>({ owner: "", repo: "", sha: "", isPrivate: false, aiAllowed: true });

export function FileLink({ path, className = "" }: { path: string; className?: string }) {
  const { owner, repo, sha } = useContext(RepoContext);
  if (!path) return null;
  return (
    <a href={githubFile(owner, repo, sha, path)} target="_blank" rel="noopener noreferrer"
      className={`break-all font-mono text-[0.8rem] text-cyan hover:underline ${className}`}>{path}</a>
  );
}

export function Panel({ title, kicker, children, className = "", right }: { title?: string; kicker?: string; children: React.ReactNode; className?: string; right?: React.ReactNode }) {
  return (
    <section className={`rounded-xl border border-line bg-paper/80 p-5 ${className}`}>
      {(title || kicker) && (
        <header className="mb-3 flex items-start justify-between gap-3">
          <div>
            {kicker && <p className="font-mono text-[0.7rem] uppercase tracking-[0.14em] text-cyan">{kicker}</p>}
            {title && <h3 className="text-base font-semibold">{title}</h3>}
          </div>
          {right}
        </header>
      )}
      {children}
    </section>
  );
}

const TONES = {
  high: "border-rose/50 bg-rose/10 text-rose",
  medium: "border-amber/50 bg-amber/10 text-amber",
  low: "border-cyan/40 bg-cyan/10 text-cyan",
  info: "border-line-strong bg-paper-2 text-muted",
  good: "border-mint/40 bg-mint/10 text-mint",
  plain: "border-line bg-paper-2 text-muted",
} as const;

export function Badge({ tone = "plain", children }: { tone?: keyof typeof TONES; children: React.ReactNode }) {
  return <span className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[0.68rem] uppercase tracking-wide ${TONES[tone]}`}>{children}</span>;
}

export function SourceTag({ kind }: { kind: "code" | "ai" }) {
  return kind === "code"
    ? <span title="Worked out directly from the code. No AI involved." className="font-mono text-[0.65rem] uppercase tracking-wider text-mint">● from the code</span>
    : <span title="Written by an AI from the code. Check important claims against the linked files." className="font-mono text-[0.65rem] uppercase tracking-wider text-violet">● AI explanation</span>;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg border border-dashed border-line p-4 text-sm text-muted">{children}</p>;
}
