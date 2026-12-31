"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Facts } from "@/lib/analyze";
import type { RepoCard } from "@/lib/server/card";
import { api, ApiError } from "@/lib/client";
import { ArchitectureTab, FilesTab, OverviewTab } from "./tabs/Structure";
import { BackendTab, DataTab, FrontendTab } from "./tabs/Code";
import { DecisionsTab, SecurityTab } from "./tabs/Review";
import { EvolutionTab } from "./tabs/Evolution";
import { AskTab, InterviewTab } from "./tabs/Learn";
import { installHref, signInHref, useAuth } from "./Auth";
import { Check, Link2 } from "lucide-react";
import { rememberVisit } from "@/lib/memory";
import { btnPrimary, btnQuiet, btnSecondary, RepoContext } from "./ui";

export const TABS = [
  { id: "overview", label: "Overview" },
  { id: "architecture", label: "Architecture" },
  { id: "backend", label: "Backend" },
  { id: "frontend", label: "Frontend" },
  { id: "data", label: "Data" },
  { id: "security", label: "Security" },
  { id: "evolution", label: "Evolution" },
  { id: "decisions", label: "Decisions" },
  { id: "ask", label: "Ask & re-derive" },
  { id: "interview", label: "Interview prep" },
  { id: "files", label: "Files" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export function Explorer({ owner, repo, preview = null }: { owner: string; repo: string; preview?: RepoCard | null }) {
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
        // Private repos are never written to this browser's library (localStorage) and start with AI off.
        const f = r.facts;
        if (!f.repo.private) {
          rememberVisit({
            fullName: f.repo.fullName, description: f.repo.description ? f.repo.description.slice(0, 200) : null,
            language: f.languages[0]?.name ?? null, stars: f.repo.stars, sha: f.repo.sha,
            stack: f.stack.filter((s) => !/TypeScript|ESLint|Prettier|dotenv/i.test(s.name)).slice(0, 5).map((s) => s.name),
          });
        }
        setAiAllowed(!r.facts.repo.private || sessionStorage.getItem(`blueprint:ai:${r.facts.repo.fullName.toLowerCase()}`) === "yes");
      })
      .catch((e) => setError(e instanceof ApiError ? { message: e.message, code: e.code } : { message: "Something went wrong." }));
  }, [owner, repo]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(load, [load]);

  useEffect(() => {
    const fromHash = (e?: Event) => {
      const h = window.location.hash.slice(1);
      if (!TABS.some((t) => t.id === h)) return;
      setTab(h as TabId);
      // a link inside the page (the Overview counts) opened another tab: bring its top into view
      if (e) requestAnimationFrame(() => document.getElementById("tab-top")?.scrollIntoView({ block: "nearest" }));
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
      <div className="mx-auto max-w-xl px-6 py-24">
        <p className="font-mono text-[13px] text-faint">{owner}/{repo}</p>
        <h1 className="mt-2 text-2xl font-medium">Couldn&apos;t analyse this repository</h1>
        <p className="mt-3 text-muted">{error.message}</p>
        {error.code === "expired" && <a href={signInHref()} className={`${btnPrimary} mt-6`}>Sign in again</a>}
        {(error.code === "not_found" || error.code === "no_access") && auth.configured && (
          <div className="mt-8 rounded-xl border border-line bg-paper p-5 text-sm">
            <p className="font-medium">Is it a private repository?</p>
            {!auth.user ? (
              <>
                <p className="mt-1 leading-6 text-muted">Sign in with GitHub. Blueprint can then read private repos you have access to, if their owner has given Blueprint access.</p>
                <a href={signInHref()} className={`${btnPrimary} mt-4`}>Sign in with GitHub</a>
              </>
            ) : (
              <>
                <p className="mt-1 leading-6 text-muted">You&apos;re signed in as <span className="font-mono">@{auth.user.login}</span>. If you own this repo, give Blueprint read-only access to it on GitHub. You choose exactly which repos, and can remove access anytime.</p>
                <a href={installHref()} className={`${btnPrimary} mt-4`}>Give Blueprint access on GitHub</a>
                <p className="mt-3 text-[13px] text-faint">If someone else owns it, they need to do this, and you need access to the repo on GitHub</p>
              </>
            )}
          </div>
        )}
        <div className="mt-8 flex gap-3">
          <button onClick={load} className={btnSecondary}>Try again</button>
          <Link href="/" className={btnSecondary}>Analyse another repo</Link>
        </div>
      </div>
    );
  }
  if (!facts) return <Loading owner={owner} repo={repo} preview={preview} />;

  const r = facts.repo;
  return (
    <RepoContext.Provider value={{ owner: r.owner, repo: r.name, sha: r.sha, isPrivate: r.private, aiAllowed }}>
      <div className="mx-auto max-w-6xl px-6 pb-24 pt-10">
        <header>
          <div className="min-w-0 max-w-3xl">
            <h1>
              <a href={r.url} target="_blank" rel="noopener noreferrer" className="group block">
                <span className="block font-mono text-sm font-normal text-faint">{r.owner}/</span>
                <span className="mt-1 block break-words text-3xl font-medium tracking-tight group-hover:underline group-hover:decoration-line-strong group-hover:underline-offset-8">{r.name}</span>
              </a>
            </h1>
            {r.description && <p className="mt-3 leading-7 text-muted">{r.description}</p>}
          </div>
          <div className="mt-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
            <SheetStrip facts={facts} />
            {!r.private && <CopyLink />}
          </div>
        </header>

        {(facts.totals.truncated || facts.totals.files > 400) && <LargeRepo facts={facts} />}

        {r.private && (
          <div className="mt-6 rounded-xl border border-amber/25 bg-amber/5 p-4 text-sm">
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
                <span className="text-chalk">Use AI explanations for this repo</span>{" "}
                <span className="text-muted">Each AI request sends excerpts of this private code to the AI service: Groq on the free allowance, or the service your own key is for (Gemini, OpenAI or Anthropic). Answers aren&apos;t stored by Blueprint. Leave it off to see only what&apos;s computed from the code.</span>
              </span>
            </label>
          </div>
        )}

        <TabBar tab={tab} go={go} counts={{
          backend: facts.routes.filter((x) => x.kind !== "page").length,
          frontend: facts.routes.filter((x) => x.kind === "page").length,
          data: facts.dataModel.entities.length,
          security: facts.security.findings.length,
        }} />

        <div className="mt-8" role="tabpanel">
          {tab === "overview" && <OverviewTab facts={facts} />}
          {tab === "architecture" && <ArchitectureTab facts={facts} />}
          {tab === "backend" && <BackendTab facts={facts} />}
          {tab === "frontend" && <FrontendTab facts={facts} />}
          {tab === "data" && <DataTab facts={facts} />}
          {tab === "security" && <SecurityTab facts={facts} />}
          {tab === "evolution" && <EvolutionTab />}
          {tab === "decisions" && <DecisionsTab facts={facts} />}
          {tab === "ask" && <AskTab facts={facts} />}
          {tab === "interview" && <InterviewTab />}
          {tab === "files" && <FilesTab facts={facts} />}
        </div>
      </div>
    </RepoContext.Provider>
  );
}

function Loading({ owner, repo, preview }: { owner: string; repo: string; preview: RepoCard | null }) {
  const steps = ["Fetching the file tree from GitHub", "Reading manifests, schemas and routes", "Detecting the stack and data model", "Running security checks", "Drawing the architecture"];
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => Math.min(x + 1, steps.length - 1)), 1400);
    return () => clearInterval(t);
  }, [steps.length]);
  return (
    <div className="mx-auto max-w-xl px-6 py-24">
      <h1>
        <span className="block font-mono text-[13px] font-normal text-faint">{owner}/</span>
        <span className="mt-1 block text-2xl font-medium">{repo}</span>
      </h1>
      {preview && (
        <div className="mt-4 space-y-3 text-sm text-muted">
          {preview.description && <p className="leading-6">{preview.description}</p>}
          {preview.stack.length > 0 && <p>Built with {preview.stack.join(", ")}</p>}
          {preview.flow.length > 1 && <p>How it fits together: {preview.flow.join(" → ")}</p>}
          <p className="text-faint">
            {[preview.routes ? `${preview.routes} API routes` : "", preview.entities ? `${preview.entities} data models` : "", preview.languages.length ? `written in ${preview.languages.join(", ")}` : ""].filter(Boolean).join(" · ")}
          </p>
        </div>
      )}
      <ol className="mt-8 space-y-3" aria-live="polite">
        {steps.map((s, n) => (
          <li key={s} className={`flex items-center gap-3 text-sm transition-colors duration-300 ${n <= i ? "text-chalk" : "text-faint"}`}>
            <span className="flex w-4 justify-center" aria-hidden>
              {n < i ? <Check size={14} strokeWidth={1.5} className="text-mint" />
                : n === i ? <span className="h-3 w-3 animate-spin rounded-full border border-faint border-t-cyan" />
                : <span className="h-1 w-1 rounded-full bg-faint" />}
            </span>
            {s}
          </li>
        ))}
      </ol>
    </div>
  );
}

function ago(iso: string | null): string {
  if (!iso) return "unknown";
  const d = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 86_400_000));
  return d === 0 ? "today" : d === 1 ? "yesterday" : d < 45 ? `${d} days ago` : d < 540 ? `${Math.round(d / 30)} months ago` : `${Math.round(d / 365)} years ago`;
}

/**
 * The signature: the title strip along the bottom of a drawing sheet, one ruled row of what this sheet is.
 * On a phone it folds into a grid.
 */
function SheetStrip({ facts }: { facts: Facts }) {
  const r = facts.repo, t = facts.totals;
  const partial = t.readFiles < t.files;
  const cells: [string, React.ReactNode][] = [
    ["Stars", r.stars.toLocaleString("en-US")],
    ["Files", <>{t.files.toLocaleString("en-US")}{t.truncated ? "+" : ""}{partial && <span className="ml-1.5 text-faint">{t.readFiles} read</span>}</>],
    ["Language", facts.languages[0]?.name ?? "none"],
    ["License", r.license ?? "none"],
    ["Revision", <a key="rev" href={`${r.url}/tree/${r.sha}`} target="_blank" rel="noopener noreferrer" className="underline decoration-line-strong underline-offset-4 transition-colors duration-150 hover:decoration-chalk">{r.sha.slice(0, 7)}</a>],
    ["Last push", <span key="p" title={r.pushedAt ?? ""}>{ago(r.pushedAt)}</span>],
  ];
  return (
    <dl className="grid w-full grid-cols-2 gap-px overflow-hidden rounded-md border border-line-strong bg-line-strong sm:grid-cols-3 lg:flex lg:w-auto">
      {cells.map(([k, v]) => (
        <div key={k} className="bg-ink px-3 py-2 lg:min-w-28">
          <dt className="text-[11px] leading-4 text-faint">{k}</dt>
          <dd className="mt-0.5 truncate font-mono text-[13px] leading-5 tabular-nums text-chalk">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** For a repo too big to read whole: how many files were read, how they were chosen, and from which parts. */
function LargeRepo({ facts }: { facts: Facts }) {
  const t = facts.totals;
  const areas = (t.areas ?? []).filter((a) => a.files > 5);
  return (
    <div className="mt-6 rounded-lg border border-line bg-paper px-4 py-3 text-sm leading-6 text-muted">
      <p>
        <span className="text-chalk">A large repository.</span> Blueprint read {t.readFiles.toLocaleString("en-US")} of its{" "}
        {t.files.toLocaleString("en-US")}{t.truncated ? "+" : ""} files: the manifests, schemas and route maps first, then the most telling
        files of each part, so no single folder crowds out the rest. Routes, tables and AI answers cover what was read
      </p>
      {areas.length > 1 && (
        <details className="group mt-2">
          <summary className="cursor-pointer text-[13px] text-chalk underline decoration-line-strong underline-offset-4 marker:text-faint">What was read from each part</summary>
          <ul className="mt-3 grid gap-x-8 gap-y-1.5 sm:grid-cols-2">
            {areas.map((a) => (
              <li key={a.area} className="flex items-baseline gap-3 text-[13px]">
                <span className="min-w-0 truncate font-mono text-chalk">{a.area}/</span>
                <span className="ml-auto shrink-0 tabular-nums text-faint">{a.read} of {a.files.toLocaleString("en-US")}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** Copies this report's link, keeping the open tab. Hidden for private repos: their link only works for people with access. */
function CopyLink() {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className={`${btnQuiet} justify-center`} onClick={async () => {
      try { await navigator.clipboard.writeText(window.location.href); setDone(true); setTimeout(() => setDone(false), 2000); } catch { /* clipboard blocked: nothing to do */ }
    }}>
      {done ? <Check size={14} strokeWidth={1.5} aria-hidden /> : <Link2 size={14} strokeWidth={1.5} aria-hidden />}
      <span aria-live="polite">{done ? "Link copied" : "Copy link"}</span>
    </button>
  );
}

/** The section tabs. On a narrow screen they scroll sideways; a fade at either edge says more tabs are hidden there. */
function TabBar({ tab, go, counts }: { tab: TabId; go: (t: TabId) => void; counts: Partial<Record<TabId, number>> }) {
  const ref = useRef<HTMLElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
    update();
    el.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => { el.removeEventListener("scroll", update); window.removeEventListener("resize", update); };
  }, []);
  // keep the chosen tab on screen, e.g. when the Ask tab is opened from a link further down the page
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [tab]);
  return (
    <div className="sticky top-14 z-20 -mx-6 mt-8">
      <nav ref={ref} id="tab-top" aria-label="Sections" className="overflow-x-auto border-b border-line bg-ink/90 px-6 backdrop-blur [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <ul className="flex min-w-max gap-1" role="tablist">
          {TABS.map((t) => (
            <li key={t.id}>
              <button role="tab" aria-selected={tab === t.id} onClick={() => go(t.id)}
                className={`-mb-px flex h-11 items-center gap-1.5 border-b-2 px-3 text-sm transition-colors duration-150 ${tab === t.id ? "border-mark text-chalk" : "border-transparent text-muted hover:text-chalk"}`}>
                {t.label}
                {!!counts[t.id] && <span className="font-mono text-[11px] tabular-nums text-faint">{counts[t.id]}</span>}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div aria-hidden className={`pointer-events-none absolute inset-y-0 left-0 w-14 bg-gradient-to-r from-ink to-transparent transition-opacity duration-150 ${edges.left ? "opacity-100" : "opacity-0"}`} />
      <div aria-hidden className={`pointer-events-none absolute inset-y-0 right-0 w-14 bg-gradient-to-l from-ink to-transparent transition-opacity duration-150 ${edges.right ? "opacity-100" : "opacity-0"}`} />
    </div>
  );
}
