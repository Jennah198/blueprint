"use client";

import { useCallback, useContext, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/client";
import type { SectionData, SectionId } from "@/lib/llm/sections";
import { useSettings } from "./Settings";
import { RepoContext, SourceTag } from "./ui";

type Result<K extends SectionId> = { data: SectionData<K>; by: string; at: string; cached: boolean };
const memo = new Map<string, Result<SectionId>>();

const LOADING_LINES: Record<SectionId, string> = {
  overview: "Reading the README, manifests and entry points…",
  architecture: "Tracing how the parts connect…",
  backend: "Reading routes, handlers and services…",
  frontend: "Reading pages, components and state…",
  data: "Reading schemas and models…",
  security: "Reviewing auth, secrets and input handling…",
  decisions: "Looking for the reasons behind the choices…",
  interview: "Writing interview questions about this project…",
};

export function useExplain<K extends SectionId>(section: K, auto = false) {
  const { owner, repo, isPrivate, aiAllowed } = useContext(RepoContext);
  const { settings } = useSettings();
  const key = `${owner}/${repo}:${section}`.toLowerCase();
  const [result, setResult] = useState<Result<K> | null>(() => (memo.get(key) as Result<K> | undefined) ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const run = useCallback(async (fresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const r = await api<Result<K>>("/api/explain", { owner, repo, section, fresh, allowPrivateAi: isPrivate && aiAllowed }, settings);
      memo.set(key, r as Result<SectionId>);
      setResult(r);
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError("Something went wrong.", 0));
    } finally {
      setLoading(false);
    }
  }, [owner, repo, section, settings, key, isPrivate, aiAllowed]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (auto && aiAllowed && !memo.has(key)) void run();
  }, [auto, aiAllowed, key, run]);

  return { result, loading, error, run };
}

export function AiBlock<K extends SectionId>({ section, auto = false, intro, children }: {
  section: K; auto?: boolean; intro: string; children: (data: SectionData<K>) => React.ReactNode;
}) {
  const { result, loading, error, run } = useExplain(section, auto);
  const { settings, open } = useSettings();
  const { aiAllowed } = useContext(RepoContext);

  if (result) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SourceTag kind="ai" />
          <span className="text-xs text-faint">
            {result.cached ? "Saved explanation" : "Just written"} · {result.by.replace(/^groq:openai\//, "")}
            {settings.provider !== "free" && (
              <button onClick={() => run(true)} disabled={loading} className="ml-2 text-cyan hover:underline disabled:opacity-50">{loading ? "Rewriting…" : "Rewrite with my key"}</button>
            )}
          </span>
        </div>
        {children(result.data)}
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-dashed border-line-strong bg-paper/50 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-xl">
          <SourceTag kind="ai" />
          <p className="mt-1 text-sm text-muted">{intro}</p>
        </div>
        <button onClick={() => run()} disabled={loading || !aiAllowed} title={aiAllowed ? undefined : "Turn on AI for this private repository at the top of the page"}
          className="rounded-md bg-cyan px-4 py-2 text-sm font-medium text-ink hover:bg-cyan/90 disabled:opacity-60">
          {loading ? "Working…" : "Explain with AI"}
        </button>
      </div>
      {!aiAllowed && <p className="mt-3 text-xs text-amber">AI is off for this private repository. You can turn it on at the top of the page.</p>}
      {loading && <p className="mt-3 animate-pulse font-mono text-xs text-cyan" aria-live="polite">{LOADING_LINES[section]} (can take up to a minute)</p>}
      {error && (
        <div role="alert" className="mt-3 rounded-md border border-amber/40 bg-amber/10 p-3 text-sm text-amber">
          {error.message}
          {(error.code === "quota" || error.code === "busy" || error.code === "auth") && (
            <button onClick={open} className="ml-2 underline">Open AI settings</button>
          )}
        </div>
      )}
    </div>
  );
}
