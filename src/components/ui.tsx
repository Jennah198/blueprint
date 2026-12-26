"use client";

import { createContext, useContext } from "react";
import { githubFile } from "@/lib/client";

export type RepoCtx = { owner: string; repo: string; sha: string; isPrivate: boolean; aiAllowed: boolean };
export const RepoContext = createContext<RepoCtx>({ owner: "", repo: "", sha: "", isPrivate: false, aiAllowed: true });

/** Shared button looks: one primary (off-white on ink), one secondary (raised surface + hairline). */
export const btnPrimary =
  "inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-chalk px-4 text-sm font-medium text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.4)] transition-[background-color,transform] duration-150 hover:opacity-90 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40";
export const btnSecondary =
  "inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-line-strong bg-paper-2 px-4 text-sm text-chalk transition-[background-color,border-color,transform] duration-150 hover:border-faint/60 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40";
export const btnQuiet =
  "inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs text-muted transition-colors duration-150 hover:bg-paper-2 hover:text-chalk";

export function FileLink({ path, className = "" }: { path: string; className?: string }) {
  const { owner, repo, sha } = useContext(RepoContext);
  if (!path) return null;
  return (
    <a href={githubFile(owner, repo, sha, path)} target="_blank" rel="noopener noreferrer"
      className={`break-all font-mono text-[0.8rem] text-muted underline decoration-line-strong underline-offset-4 transition-colors duration-150 hover:text-cyan hover:decoration-cyan/50 ${className}`}>{path}</a>
  );
}

export function Panel({ title, kicker, children, className = "", right }: { title?: string; kicker?: string; children: React.ReactNode; className?: string; right?: React.ReactNode }) {
  return (
    <section className={`rounded-xl border border-line bg-paper p-5 ${className}`}>
      {(title || kicker || right) && (
        <header className="mb-4 flex items-start justify-between gap-3">
          <div>
            {kicker && <p className="text-[13px] text-faint">{kicker}</p>}
            {title && <h3 className="mt-0.5 text-[15px] font-medium">{title}</h3>}
          </div>
          {right}
        </header>
      )}
      {children}
    </section>
  );
}

const TONES = {
  high: "bg-rose/12 text-rose",
  medium: "bg-amber/12 text-amber",
  low: "bg-cyan/10 text-cyan",
  info: "bg-paper-2 text-muted",
  good: "bg-mint/12 text-mint",
  plain: "bg-paper-2 text-muted",
} as const;

export function Badge({ tone = "plain", children }: { tone?: keyof typeof TONES; children: React.ReactNode }) {
  return <span className={`inline-flex h-5 items-center rounded px-1.5 font-mono text-[11px] ${TONES[tone]}`}>{children}</span>;
}

/** Where a block comes from: computed from the code, or written by an AI. A status dot, not a pill. */
export function SourceTag({ kind }: { kind: "code" | "ai" }) {
  return (
    <span title={kind === "code" ? "Worked out directly from the code. No AI involved." : "Written by an AI from the code. Check important claims against the linked files."}
      className="inline-flex items-center gap-1.5 text-xs text-faint">
      <span className={`h-1.5 w-1.5 rounded-full ${kind === "code" ? "bg-mint" : "bg-violet"}`} aria-hidden />
      {kind === "code" ? "From the code" : "AI explanation"}
    </span>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg border border-dashed border-line-strong p-4 text-sm text-muted">{children}</p>;
}

/**
 * The signature: an engineer's title block, the little table in the corner of a technical drawing that
 * says what the drawing is and where it came from.
 */
export function TitleBlock({ rows, className = "" }: { rows: [string, React.ReactNode][]; className?: string }) {
  return (
    <dl className={`grid grid-cols-[auto_1fr] overflow-hidden rounded-md border border-line-strong font-mono text-[11px] leading-4 ${className}`}>
      {rows.map(([k, v], i) => (
        <div key={k} className={`contents ${i > 0 ? "[&>*]:border-t [&>*]:border-line" : ""}`}>
          <dt className="border-r border-line px-2 py-1 text-faint">{k}</dt>
          <dd className="min-w-0 truncate px-2 py-1 text-muted">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A short numbered marker for ordered steps, in the meta colour. */
export function StepNo({ n }: { n: number }) {
  return <span className="mt-0.5 w-6 shrink-0 font-mono text-xs tabular-nums text-faint">{String(n).padStart(2, "0")}</span>;
}

/** An exact line from the repository that backs up an AI claim (checked on the server before it's shown). */
export function Evidence({ quote, file }: { quote: string; file?: string }) {
  if (!quote) return null;
  return (
    <figure className="mt-2 border-l border-line-strong pl-3">
      <blockquote className="overflow-x-auto whitespace-pre font-mono text-[0.72rem] leading-5 text-faint" title="Copied from the code and checked to exist">{quote}</blockquote>
      {file && <figcaption className="mt-1 text-[0.7rem] text-faint">in <FileLink path={file} className="text-[0.7rem]" /></figcaption>}
    </figure>
  );
}
