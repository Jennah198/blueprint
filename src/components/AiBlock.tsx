"use client";

import { useCallback, useContext, useEffect, useState } from "react";
import { Check, PenLine, RefreshCw } from "lucide-react";
import { apiProgress, ApiError, progressText, type Progress } from "@/lib/client";
import type { SectionData, SectionId } from "@/lib/llm/sections";
import { loadExplanation, saveExplanation } from "@/lib/memory";
import type { Checks } from "@/lib/llm/verify";
import { useSettings } from "./Settings";
import { btnPrimary, btnQuiet, RepoContext, SourceTag } from "./ui";

type Result<K extends SectionId> = { data: SectionData<K>; by: string; at: string; cached: boolean; sha?: string; remembered?: boolean; checks?: Checks };
const memo = new Map<string, Result<SectionId>>();

const LOADING_LINES: Record<SectionId, string> = {
  overview: "Reading the README, manifests and entry points",
  architecture: "Tracing how the parts connect",
  backend: "Reading routes, handlers and services",
  frontend: "Reading pages, components and state",
  data: "Reading schemas and models",
  security: "Reviewing auth, secrets and input handling",
  decisions: "Looking for the reasons behind the choices",
  evolution: "Reading how the project grew, stage by stage",
  interview: "Writing interview questions about this project",
};

export function useExplain<K extends SectionId>(section: K, auto = false) {
  const { owner, repo, sha, isPrivate, aiAllowed } = useContext(RepoContext);
  const { settings } = useSettings();
  const fullName = `${owner}/${repo}`;
  const key = `${fullName}:${section}`.toLowerCase();
  const [result, setResult] = useState<Result<K> | null>(() => {
    const inPage = memo.get(key) as Result<K> | undefined;
    if (inPage) return inPage;
    if (isPrivate) return null; // private repos are never written to this browser's storage
    const saved = loadExplanation<SectionData<K>>(fullName, section);
    return saved ? { data: saved.data, by: saved.by, at: saved.at, checks: saved.checks, cached: true, sha: saved.sha, remembered: true } : null;
  });
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [filesRead, setFilesRead] = useState<string[]>([]);
  const onProgress = useCallback((p: Progress) => { setProgress(p); if (p.stage === "reading") setFilesRead(p.files); }, []);
  const [error, setError] = useState<ApiError | null>(null);

  const run = useCallback(async (fresh = false, cachedOnly = false) => {
    setLoading(true);
    setProgress(null);
    setFilesRead([]);
    setError(null);
    try {
      const r = await apiProgress<Result<K> & { none?: boolean }>("/api/explain", { owner, repo, section, fresh, cachedOnly, allowPrivateAi: isPrivate && aiAllowed }, settings, onProgress);
      if (r.none) return; // nobody has written this one yet: leave the button for the visitor to choose
      const withSha = { ...r, sha };
      memo.set(key, withSha as Result<SectionId>);
      if (!isPrivate) saveExplanation(fullName, section, { sha, data: r.data, by: r.by, at: r.at, checks: r.checks });
      setResult(withSha);
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError("Something went wrong.", 0));
    } finally {
      setLoading(false);
    }
  }, [owner, repo, section, settings, key, isPrivate, aiAllowed, sha, fullName, onProgress]);

  useEffect(() => {
    // Only a saved explanation is shown on its own; writing a new one always waits for a click.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (auto && aiAllowed && !isPrivate && !result && !memo.has(key)) void run(false, true);
  }, [auto, aiAllowed, isPrivate, key, run, result]);

  return { result, loading, error, run, progress, filesRead };
}

function when(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export function AiBlock<K extends SectionId>({ section, auto = false, intro, children }: {
  section: K; auto?: boolean; intro: string; children: (data: SectionData<K>) => React.ReactNode;
}) {
  const { result, loading, error, run, progress, filesRead } = useExplain(section, auto);
  const { open } = useSettings();
  const { aiAllowed, sha } = useContext(RepoContext);

  if (result) {
    const stale = result.sha && result.sha !== sha;
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SourceTag kind="ai" />
          <span className="flex items-center gap-1 text-xs text-faint">
            <span>
              {result.remembered ? `Saved in this browser, ${when(result.at)}` : result.cached ? "Saved explanation" : "Just written"}
              {" · "}{result.by.replace(/^(groq|openai|gemini):(openai\/)?/, "")}
            </span>
            {(stale || result.remembered) && aiAllowed && (
              <button onClick={() => run(true)} disabled={loading} className={btnQuiet}>
                <RefreshCw size={13} strokeWidth={1.5} aria-hidden /> {loading ? "Rewriting" : "Rewrite"}
              </button>
            )}
          </span>
        </div>
        {stale && <p className="text-xs text-amber">Written for an earlier commit ({result.sha!.slice(0, 7)}). The code may have changed since</p>}
        {loading && <ProgressSteps progress={progress} files={filesRead} />}
        {error && <p role="alert" className="text-sm text-amber">{error.message}</p>}
        {result.checks && <CheckNote checks={result.checks} />}
        {children(result.data)}
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-line bg-paper p-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-xl">
          <SourceTag kind="ai" />
          <p className="mt-2 text-sm text-muted">{intro}</p>
        </div>
        <button onClick={() => run()} disabled={loading || !aiAllowed} title={aiAllowed ? undefined : "Turn on AI for this private repository at the top of the page"} className={btnPrimary}>
          <PenLine size={15} strokeWidth={1.5} aria-hidden /> {loading ? "Working" : "Explain with AI"}
        </button>
      </div>
      {!aiAllowed && <p className="mt-3 text-xs text-amber">AI is off for this private repository. You can turn it on at the top of the page</p>}
      {loading && (progress ? <ProgressSteps progress={progress} files={filesRead} /> : (
        <p className="mt-4 flex items-center gap-2 text-xs text-muted" aria-live="polite">
          <span className="h-3 w-3 animate-spin rounded-full border border-faint border-t-cyan" aria-hidden />
          {LOADING_LINES[section]}
        </p>
      ))}
      {error && (
        <div role="alert" className="mt-4 rounded-lg border border-amber/30 bg-amber/5 p-3 text-sm text-amber">
          {error.message}
          {(error.code === "quota" || error.code === "busy" || error.code === "auth") && (
            <button onClick={open} className="ml-2 underline underline-offset-4">Open AI settings</button>
          )}
        </div>
      )}
    </div>
  );
}

/** Tells the reader what the server checked, and what it removed, before showing an AI answer. */
function CheckNote({ checks }: { checks: Checks }) {
  if (!checks.checked) return null;
  const kept = checks.checked - checks.removed;
  const summary = checks.removed
    ? `Checked against the code: ${kept} of ${checks.checked} checks passed, ${checks.removed} claims removed`
    : `Checked against the code: all ${checks.checked} checks passed`;
  return (
    <details className="text-xs text-faint">
      <summary className="cursor-pointer select-none hover:text-muted">{summary}{checks.adjusted ? `, ${checks.adjusted} marked as inferred` : ""}</summary>
      <div className="mt-2 space-y-1 text-muted">
        <p>Files, routes, tables and technologies were matched against what Blueprint read from the repository. Quoted evidence lines were found in the files. Sentences that name a technology, function, route or file that isn&apos;t there were removed too. This can&apos;t judge the reasoning itself, so check important claims in the linked files.</p>
        {checks.notes.length > 0 && <ul className="list-disc space-y-0.5 pl-4">{checks.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
      </div>
    </details>
  );
}

const STEPS = ["reading", "writing", "checking"] as const;

/** Where an AI answer is: read the files, write, check against the code. Announced politely to screen readers. */
export function ProgressSteps({ progress, files }: { progress: Progress | null; files: string[] }) {
  if (progress?.stage === "waiting") return <p className="mt-3 text-xs text-muted" aria-live="polite">{progressText(progress)}</p>;
  const at = progress ? STEPS.indexOf(progress.stage as (typeof STEPS)[number]) : -1;
  const label = (s: (typeof STEPS)[number]) => s === "reading" ? (files.length ? `Read ${files.length} file${files.length === 1 ? "" : "s"}` : "Read the code") : s === "writing" ? "Write" : "Check against the code";
  return (
    <div className="mt-4 space-y-2" aria-live="polite">
      <ol className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        {STEPS.map((s, i) => (
          <li key={s} className={`flex items-center gap-1.5 ${i < at ? "text-muted" : i === at ? "text-chalk" : "text-faint"}`}>
            {i < at ? <Check size={13} strokeWidth={1.5} aria-hidden /> : <span className={`h-1.5 w-1.5 rounded-full ${i === at ? "bg-chalk" : "bg-line-strong"}`} aria-hidden />}
            {label(s)}
          </li>
        ))}
      </ol>
      {files.length > 0 && (
        <p className="truncate font-mono text-[0.7rem] text-faint" title={files.join(", ")}>
          {files.slice(0, 4).join(" · ")}{files.length > 4 ? ` · and ${files.length - 4} more` : ""}
        </p>
      )}
    </div>
  );
}
