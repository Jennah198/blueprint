"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { Facts } from "@/lib/analyze";
import { api, ApiError } from "@/lib/client";
import { ArchitectureTab, FilesTab, OverviewTab } from "./tabs/Structure";
import { BackendTab, DataTab, FrontendTab } from "./tabs/Code";
import { DecisionsTab, SecurityTab } from "./tabs/Review";
import { AskTab, InterviewTab } from "./tabs/Learn";
import { installHref, signInHref, useAuth } from "./Auth";
import { rememberRepo } from "./RepoForm";
import { RepoContext } from "./ui";

export const TABS = [
  { id: "overview", label: "Overview" },
  { id: "architecture", label: "Architecture" },
  { id: "backend", label: "Backend" },
  { id: "frontend", label: "Frontend" },
  { id: "data", label: "Data" },
  { id: "security", label: "Security" },
  { id: "decisions", label: "Decisions" },
  { id: "ask", label: "Ask & re-derive" },
  { id: "interview", label: "Interview prep" },
  { id: "files", label: "Files" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export function Explorer({ owner, repo }: { owner: string; repo: string }) {
  const [facts, setFacts] = useState<Facts | null>(null);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const [aiAllowed, setAiAllowed] = useState(false);
  const auth = useAuth();
  const [tab, setTab] = useState<TabId>("overview");

  const load = useCallback(() => {
    setError(null);
    setFacts(null);
    api<{ facts: Facts }>("/api/analyze", { repo: `${owner}/${repo}` })
      .then((r) => {
        setFacts(r.facts);
        // Private repos aren't added to "recent" (it lives in localStorage) and start with AI off.
        if (!r.facts.repo.private) rememberRepo(r.facts.repo.owner, r.facts.repo.name);
        setAiAllowed(!r.facts.repo.private || sessionStorage.getItem(`blueprint:ai:${r.facts.repo.fullName.toLowerCase()}`) === "yes");
      })
      .catch((e) => setError(e instanceof ApiError ? { message: e.message, code: e.code } : { message: "Something went wrong." }));
  }, [owner, repo]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(load, [load]);

  useEffect(() => {
    const fromHash = () => {
      const h = window.location.hash.slice(1);
      if (TABS.some((t) => t.id === h)) setTab(h as TabId);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);

  const go = (id: TabId) => {
    setTab(id);
    history.replaceState(null, "", `#${id}`);
    document.getElementById("tab-top")?.scrollIntoView({ block: "nearest" });
  };

  if (error) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-24 text-center">
        <p className="font-mono text-xs uppercase tracking-widest text-rose">Couldn&apos;t analyse {owner}/{repo}</p>
        <p className="mt-3 text-lg">{error.message}</p>
        {(error.code === "not_found" || error.code === "no_access") && auth.configured && (
          <div className="mx-auto mt-6 max-w-md rounded-xl border border-line bg-paper/80 p-5 text-left text-sm">
            <p className="font-medium">Is it a private repository?</p>
            {!auth.user ? (
              <>
                <p className="mt-1 text-muted">Sign in with GitHub. Blueprint can then read private repos you have access to, if their owner has given Blueprint access.</p>
                <a href={signInHref()} className="mt-3 inline-block rounded-md bg-cyan px-4 py-2 font-medium text-ink">Sign in with GitHub</a>
              </>
            ) : (
              <>
                <p className="mt-1 text-muted">You&apos;re signed in as <span className="font-mono">@{auth.user.login}</span>. If you own this repo, give Blueprint read-only access to it on GitHub. You choose exactly which repos, and can remove access anytime.</p>
                <a href={installHref()} className="mt-3 inline-block rounded-md bg-cyan px-4 py-2 font-medium text-ink">Give Blueprint access on GitHub</a>
                <p className="mt-2 text-xs text-faint">If someone else owns it, they need to do this, and you need access to the repo on GitHub.</p>
              </>
            )}
          </div>
        )}
        <div className="mt-6 flex justify-center gap-3">
          <button onClick={load} className="rounded-md bg-cyan px-4 py-2 text-sm font-medium text-ink">Try again</button>
          <Link href="/" className="rounded-md border border-line px-4 py-2 text-sm">Analyse another repo</Link>
        </div>
      </div>
    );
  }
  if (!facts) return <Loading owner={owner} repo={repo} />;

  const r = facts.repo;
  return (
    <RepoContext.Provider value={{ owner: r.owner, repo: r.name, sha: r.sha, isPrivate: r.private, aiAllowed }}>
      <div className="mx-auto max-w-6xl px-4 pb-24 pt-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="font-mono text-xs uppercase tracking-[0.16em] text-cyan">Blueprint of</p>
            <h1 className="mt-1 break-words text-2xl font-semibold sm:text-3xl">
              <a href={r.url} target="_blank" rel="noopener noreferrer" className="hover:underline">{r.owner}/<span className="text-cyan">{r.name}</span></a>
            </h1>
            {r.description && <p className="mt-2 max-w-3xl text-muted">{r.description}</p>}
          </div>
          <dl className="flex gap-5 font-mono text-xs text-muted">
            <div><dt className="text-faint">stars</dt><dd className="text-chalk">{r.stars.toLocaleString()}</dd></div>
            <div><dt className="text-faint">files</dt><dd className="text-chalk">{facts.totals.files.toLocaleString()}</dd></div>
            <div><dt className="text-faint">license</dt><dd className="text-chalk">{r.license ?? "none"}</dd></div>
            <div><dt className="text-faint">commit</dt><dd className="text-chalk">{r.sha.slice(0, 7)}</dd></div>
          </dl>
        </header>

        {r.private && (
          <div className="mt-5 rounded-xl border border-amber/40 bg-amber/5 p-4 text-sm">
            <p className="font-medium text-amber">Private repository</p>
            <p className="mt-1 text-muted">
              Only people with access on GitHub can open this page. Blueprint read it with your own GitHub sign-in, and doesn&apos;t
              save or share anything about it with other visitors.
            </p>
            <label className="mt-3 flex items-start gap-2">
              <input type="checkbox" className="mt-1 accent-cyan" checked={aiAllowed} onChange={(e) => {
                setAiAllowed(e.target.checked);
                sessionStorage.setItem(`blueprint:ai:${r.fullName.toLowerCase()}`, e.target.checked ? "yes" : "no");
              }} />
              <span>
                <span className="text-chalk">Use AI explanations for this repo.</span>{" "}
                <span className="text-muted">Each AI request sends excerpts of this private code to the AI provider (Groq, or Anthropic if you use your own key). Answers aren&apos;t stored by Blueprint. Leave it off to see only what&apos;s computed from the code.</span>
              </span>
            </label>
          </div>
        )}

        <nav id="tab-top" aria-label="Sections" className="sticky top-0 z-20 -mx-4 mt-6 overflow-x-auto border-b border-line bg-ink/90 px-4 backdrop-blur">
          <ul className="flex min-w-max gap-1" role="tablist">
            {TABS.map((t) => (
              <li key={t.id}>
                <button role="tab" aria-selected={tab === t.id} onClick={() => go(t.id)}
                  className={`border-b-2 px-3 py-3 text-sm transition-colors ${tab === t.id ? "border-cyan text-chalk" : "border-transparent text-muted hover:text-chalk"}`}>
                  {t.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <div className="mt-6" role="tabpanel">
          {tab === "overview" && <OverviewTab facts={facts} />}
          {tab === "architecture" && <ArchitectureTab facts={facts} />}
          {tab === "backend" && <BackendTab facts={facts} />}
          {tab === "frontend" && <FrontendTab facts={facts} />}
          {tab === "data" && <DataTab facts={facts} />}
          {tab === "security" && <SecurityTab facts={facts} />}
          {tab === "decisions" && <DecisionsTab facts={facts} />}
          {tab === "ask" && <AskTab facts={facts} />}
          {tab === "interview" && <InterviewTab />}
          {tab === "files" && <FilesTab facts={facts} />}
        </div>
      </div>
    </RepoContext.Provider>
  );
}

function Loading({ owner, repo }: { owner: string; repo: string }) {
  const steps = ["Fetching the file tree from GitHub", "Reading manifests, schemas and routes", "Detecting the stack and data model", "Running security checks", "Drawing the architecture"];
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => Math.min(x + 1, steps.length - 1)), 1400);
    return () => clearInterval(t);
  }, [steps.length]);
  return (
    <div className="mx-auto max-w-xl px-4 py-24" aria-live="polite">
      <p className="font-mono text-xs uppercase tracking-widest text-cyan">Analysing {owner}/{repo}</p>
      <ol className="mt-6 space-y-3">
        {steps.map((s, n) => (
          <li key={s} className={`flex items-center gap-3 text-sm ${n <= i ? "text-chalk" : "text-faint"}`}>
            <span className={`h-2 w-2 rounded-full ${n < i ? "bg-mint" : n === i ? "animate-pulse bg-cyan" : "bg-line"}`} />
            {s}
          </li>
        ))}
      </ol>
    </div>
  );
}
