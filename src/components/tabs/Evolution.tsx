"use client";

import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Evolution, Stage } from "@/lib/analyze/evolution";
import { flowchart } from "@/lib/diagrams";
import { apiProgress, ApiError } from "@/lib/client";
import { AiBlock } from "../AiBlock";
import { Mermaid } from "../Mermaid";
import { Markdown } from "../Markdown";
import { Badge, btnSecondary, Inline, Panel, RepoContext, SourceTag } from "../ui";

const memo = new Map<string, Evolution>();
const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];
const OTHER = "var(--color-line-strong)";

const day = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
};
const span = (s: Stage) => day(s.from) === day(s.to) ? day(s.to) : `${day(s.from)} to ${day(s.to)}`;
const num = (n: number) => n.toLocaleString("en-US");
const count = (n: number, one: string) => `${num(n)} ${one}${n === 1 ? "" : "s"}`;

/** How the project was built up: stages from comparing the code at points in its history, then the AI's telling of it. */
export function EvolutionTab() {
  const { owner, repo, sha } = useContext(RepoContext);
  const key = `${owner}/${repo}@${sha}`;
  const [evo, setEvo] = useState<Evolution | null>(memo.get(key) ?? null);
  const [trace, setTrace] = useState<"" | "running" | "done" | "failed">("");
  const tracing = trace === "running";
  const [error, setError] = useState("");
  const load = useCallback(() => {
    setError("");
    let shown = false;
    // the stages come first; the commits behind them are filled in when they're found
    const onDraft = (p: unknown) => { shown = true; setTrace("running"); setEvo((p as { evolution: Evolution }).evolution); };
    apiProgress<{ evolution: Evolution }>("/api/evolution", { repo: `${owner}/${repo}` }, undefined, onDraft)
      .then((r) => { memo.set(key, r.evolution); setEvo(r.evolution); setTrace((t) => t && "done"); })
      .catch((e) => { if (shown) setTrace("failed"); else setError(e instanceof ApiError ? e.message : "Something went wrong."); });
  }, [owner, repo, key]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (!memo.has(key)) load(); }, [key, load]);

  if (error) {
    return (
      <div role="alert" className="rounded-xl border border-line bg-paper p-5 text-sm">
        <p className="text-muted">{error}</p>
        <button onClick={load} className={`${btnSecondary} mt-4`}>Try again</button>
      </div>
    );
  }
  if (!evo) {
    return (
      <p className="flex items-center gap-2 rounded-xl border border-line bg-paper p-5 text-sm text-muted" aria-live="polite">
        <span className="h-3 w-3 animate-spin rounded-full border border-faint border-t-cyan" aria-hidden />
        Going back through the history and comparing the code at each point
      </p>
    );
  }
  const first = evo.stages[0], last = evo.stages[evo.stages.length - 1];
  const imported = evo.stages.length > 1 && first.commits <= 3 && first.files > last.files * 0.5 && first.files > 20;
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-medium">How it was built</h2>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">
          {count(evo.total, "commit")} from {day(first.from)} to {day(last.to)}, from {count(first.files, "file")} to {num(last.files)}.
          {evo.stages.length > 1 && " Each stage below compares the code itself at two points in time, so it shows what really arrived, whatever the commit messages say."}
          {evo.quiet && ` The longest quiet spell was ${num(evo.quiet.days)} days, after ${day(evo.quiet.after)}.`}
        </p>
        {imported && <p className="mt-2 max-w-3xl text-sm leading-6 text-amber">Most of the code was already there in the first commits, so the project was probably started somewhere else. This history can&apos;t show how that part was built</p>}
        {!evo.complete && <p className="mt-2 max-w-3xl text-[13px] leading-6 text-faint">This history is too long to read every message, so the commits shown come from a sample spread over all of it. What was added at each stage doesn&apos;t depend on the sample.</p>}
        {evo.truncated && <p className="mt-2 max-w-3xl text-[13px] leading-6 text-faint">GitHub lists only part of a repository this large, so file counts are minimums and removals aren&apos;t shown.</p>}
      </div>
      {trace && ( // stays as a line when it's done, so nothing jumps while someone reads
        <p className="flex items-center gap-2 text-[13px] text-muted" aria-live="polite">
          {tracing && <span className="h-3 w-3 shrink-0 animate-spin rounded-full border border-faint border-t-cyan" aria-hidden />}
          {tracing ? "Finding the exact commit behind each addition. You can read on meanwhile" : trace === "done" ? "The commits behind each addition are in the stages below" : "The commits behind each addition couldn't be found this time"}
        </p>
      )}
      {evo.stages.length > 1 && <Growth evo={evo} />}
      <Replay evo={evo} />
      <ol className="space-y-4">
        {evo.stages.map((s, i) => <StageCard key={s.sha} s={s} n={i + 1} last={i === evo.stages.length - 1} />)}
      </ol>
      {!tracing && <AiBlock section="evolution" intro="Tell the story behind these stages: what each one was about, why things likely came in this order, and what you can learn from it.">
        {(d) => (
          <div className="space-y-5">
            {d.story && <Panel title="The story"><Markdown text={d.story} /></Panel>}
            {d.phases.length > 0 && (
              <ol className="space-y-4">
                {d.phases.map((p) => (
                  <li key={p.stage} className="rounded-xl border border-line bg-paper p-5">
                    <h3 className="font-medium"><a href={`#stage-${p.stage}`} onClick={(e) => { e.preventDefault(); document.getElementById(`stage-${p.stage}`)?.scrollIntoView({ block: "center" }); }} className="mr-2 font-mono text-xs text-faint underline decoration-line-strong underline-offset-4 hover:text-chalk">Stage {p.stage}</a><Inline text={p.title} /></h3>
                    <Markdown text={p.what} className="mt-2 text-sm" />
                    <dl className="mt-3 grid gap-3 text-sm md:grid-cols-2">
                      {p.why && <div><dt className="text-faint">Why then</dt><dd className="mt-1"><Inline text={p.why} /></dd></div>}
                      {p.buildsOn && <div><dt className="text-faint">Builds on</dt><dd className="mt-1"><Inline text={p.buildsOn} /></dd></div>}
                    </dl>
                    {p.evidence && <p className="mt-3 border-l border-line-strong pl-3 text-[13px] text-faint">Commit: <CommitLink sha={p.sha} title={p.evidence} /></p>}
                  </li>
                ))}
              </ol>
            )}
            <div className="grid gap-5 md:grid-cols-2">
              {d.order && <Panel title="Why this order"><Markdown text={d.order} className="text-sm" /></Panel>}
              {d.lessons.length > 0 && <Panel title="What to copy"><ul className="list-disc space-y-1.5 pl-4 text-sm">{d.lessons.map((l, i) => <li key={i}>{l}</li>)}</ul></Panel>}
            </div>
          </div>
        )}
      </AiBlock>}
    </div>
  );
}

function CommitLink({ sha, title }: { sha: string; title: string }) {
  const { owner, repo } = useContext(RepoContext);
  return (
    <a href={`https://github.com/${owner}/${repo}/commit/${sha}`} target="_blank" rel="noopener noreferrer"
      className="text-muted underline decoration-line-strong underline-offset-4 transition-colors duration-150 [overflow-wrap:anywhere] hover:text-chalk">{title}</a>
  );
}

/** One bar per stage, as long as the project was big, split into its largest parts. */
function Growth({ evo }: { evo: Evolution }) {
  const [on, setOn] = useState<{ stage: number; part: number } | null>(null);
  const max = Math.max(...evo.stages.map((s) => s.files));
  const other = (s: Stage) => s.files - s.sizes.reduce((a, b) => a + b, 0);
  const name = (i: number) => evo.parts[i] ?? "Everything else";
  const value = (s: Stage, i: number) => i < evo.parts.length ? s.sizes[i] : other(s);
  const all = [...evo.parts.keys(), evo.parts.length];
  return (
    <Panel title="How it piled up" right={<SourceTag kind="code" />}>
      <p className="text-[13px] text-faint">Files in each part of the project at the end of every stage</p>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px]">
        {all.map((i) => (
          <li key={i} className="flex min-w-0 items-center gap-1.5 text-muted">
            <span className="h-2.5 w-2.5 shrink-0 rounded-[2px]" style={{ background: COLORS[i] && i < evo.parts.length ? COLORS[i] : OTHER }} aria-hidden />
            <span className={`[overflow-wrap:anywhere] ${i < evo.parts.length ? "font-mono text-[12px]" : ""}`}>{name(i)}</span>
          </li>
        ))}
      </ul>
      <ol className="mt-4 space-y-2" onMouseLeave={() => setOn(null)} aria-hidden>
        {evo.stages.map((s, n) => (
          <li key={s.sha} className="grid grid-cols-[1.25rem_1fr_3.75rem] items-center gap-2">
            <span className="font-mono text-xs tabular-nums text-faint">{n + 1}</span>
            <span className="flex h-6 items-center gap-[2px]" style={{ width: `${Math.max(1.5, (s.files / max) * 100)}%` }}>
              {all.filter((i) => value(s, i) > 0).map((i, k, shown) => (
                <span key={i} onMouseEnter={() => setOn({ stage: n, part: i })} onClick={() => setOn({ stage: n, part: i })}
                  className="flex h-6 min-w-px items-center" style={{ flexGrow: value(s, i), flexBasis: 0 }}>
                  <span className={`h-4 w-full transition-opacity duration-150 ${k === shown.length - 1 ? "rounded-r-[4px]" : ""} ${on && on.part !== i ? "opacity-40" : ""}`} style={{ background: i < evo.parts.length ? COLORS[i] : OTHER }} />
                </span>
              ))}
            </span>
            <span className="text-right font-mono text-xs tabular-nums text-muted">{num(s.files)}</span>
          </li>
        ))}
      </ol>
      <p className="mt-3 min-h-5 text-[13px] text-muted" aria-hidden>
        {on ? <>Stage {on.stage + 1}: <span className="text-chalk">{name(on.part)}</span>, {count(value(evo.stages[on.stage], on.part), "file")}</> : <span className="text-faint">Point at or tap a bar to see its number</span>}
      </p>
      <details className="mt-2 text-[13px]">
        <summary className="cursor-pointer text-faint hover:text-muted">The same numbers as a table</summary>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-faint"><tr><th className="py-1 pr-4 font-normal">Stage</th>{all.map((i) => <th key={i} className="whitespace-nowrap px-2 py-1 text-right font-normal">{name(i)}</th>)}<th className="px-2 py-1 text-right font-normal">All</th></tr></thead>
            <tbody className="font-mono tabular-nums">
              {evo.stages.map((s, n) => <tr key={s.sha} className="border-t border-line"><td className="py-1 pr-4">{n + 1}</td>{all.map((i) => <td key={i} className="px-2 py-1 text-right">{num(value(s, i))}</td>)}<td className="px-2 py-1 text-right">{num(s.files)}</td></tr>)}
            </tbody>
          </table>
        </div>
      </details>
    </Panel>
  );
}

/** The system diagram at every stage where it changed, to step through. */
function Replay({ evo }: { evo: Evolution }) {
  const steps = useMemo(() => evo.stages.map((s, i) => ({ s, n: i + 1 })).filter(({ s }, i) => !i || s.system.fresh.length + s.system.changed.length + s.system.gone.length > 0), [evo]);
  const [at, setAt] = useState(0);
  const { s, n } = steps[at];
  const code = useMemo(() => flowchart(s.system.graph.nodes, s.system.graph.edges, "LR", [...s.system.fresh, ...s.system.changed]), [s]);
  if (steps.length < 2) return null;
  const labels = (ids: string[]) => s.system.graph.nodes.filter((x) => ids.includes(x.id)).map((x) => x.label).join(", ");
  return (
    <section aria-label="How the system took shape" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-medium">How the system took shape</h3>
          <p className="mt-1 text-[13px] text-faint">Step through the stages where the diagram changed. What&apos;s new has a thick, bright outline</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setAt(at - 1)} disabled={at === 0} className={btnSecondary}>Back</button>
          <span className="min-w-14 text-center font-mono text-xs tabular-nums text-muted">{at + 1} of {steps.length}</span>
          <button onClick={() => setAt(at + 1)} disabled={at === steps.length - 1} className={btnSecondary}>Next</button>
        </div>
      </div>
      <Mermaid code={code} title={`Stage ${n} · ${day(s.to)}`} rev={s.sha} />
      <p className="text-sm text-muted" aria-live="polite">
        {at === 0 ? "Where it started." : [
          s.system.fresh.length ? `New: ${labels(s.system.fresh)}.` : "", s.system.changed.length ? `Changed: ${labels(s.system.changed)}.` : "", s.system.gone.length ? `No longer there: ${s.system.gone.join(", ")}.` : "",
        ].filter(Boolean).join(" ")}
      </p>
    </section>
  );
}

function StageCard({ s, n, last }: { s: Stage; n: number; last: boolean }) {
  const { owner, repo } = useContext(RepoContext);
  const rows: [string, React.ReactNode][] = [];
  const chips = (xs: string[], max = 14) => <span className="flex flex-wrap gap-1.5">{xs.slice(0, max).map((x) => <Badge key={x}>{x}</Badge>)}{xs.length > max && <span className="text-xs text-faint">and {xs.length - max} more</span>}</span>;
  const placed = new Set(s.arrivals.flatMap((a) => [...a.tech, ...a.tables]));
  const tech = s.tech.filter((x) => !placed.has(x)), tables = s.tables.filter((x) => !placed.has(x));
  if (s.arrivals.length) rows.push([n === 1 ? "What came in, and with which commit" : "What was added, and by which commit", (
    <ul key="a" className="space-y-3">{s.arrivals.slice(0, 8).map((a) => (
      <li key={a.sha}>
        {chips([...a.tech, ...a.tables])}
        <p className="mt-1 text-[13px] leading-5"><CommitLink sha={a.sha} title={a.title} /> <span className="whitespace-nowrap text-faint">{day(a.date)}</span></p>
      </li>
    ))}{s.arrivals.length > 8 && <li className="text-xs text-faint">and {s.arrivals.length - 8} more commits</li>}</ul>
  )]);
  if (tech.length) rows.push([placed.size ? "Also new" : "Technology", chips(tech)]);
  if (s.parts.length) rows.push(["New parts", (
    <ul key="p" className="space-y-1">{s.parts.map((p) => <li key={p.path}><span className="font-mono text-[12px] [overflow-wrap:anywhere]">{p.path}</span> <span className="text-faint">{count(p.files, "file")}{p.movedFrom ? `, moved from ${p.movedFrom}` : ""}</span></li>)}</ul>
  )]);
  if (tables.length) rows.push([n === 1 ? "Tables" : "New tables", chips(tables)]);
  if (s.firsts.length) rows.push(["First seen", s.firsts.join(", ")]);
  const gone = [...s.techGone, ...s.partsGone, ...s.tablesGone];
  if (gone.length) rows.push(["Gone", chips(gone, 10)]);
  if (s.kinds.length) rows.push(["Commits about", s.kinds.slice(0, 4).map((k) => `${k.kind} (${k.count})`).join(", ")]);
  const [head, rest] = [s.notable.slice(0, 4), s.notable.slice(4)];
  const commits = (xs: typeof head) => <ul className="space-y-1.5">{xs.map((c) => <li key={c.sha} className="text-sm leading-5"><CommitLink sha={c.sha} title={c.title} /></li>)}</ul>;
  return (
    <li id={`stage-${n}`} className="scroll-mt-32 rounded-xl border border-line bg-paper p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <h3 className="min-w-0 font-medium [overflow-wrap:anywhere]"><span className="mr-2 font-mono text-xs text-faint">Stage {n}</span>{s.title}</h3>
        <a href={s.prevSha ? `https://github.com/${owner}/${repo}/compare/${s.prevSha.slice(0, 12)}...${s.sha.slice(0, 12)}` : `https://github.com/${owner}/${repo}/tree/${s.sha}`} target="_blank" rel="noopener noreferrer"
          className="text-[13px] text-muted underline decoration-line-strong underline-offset-4 transition-colors duration-150 hover:text-chalk">{s.prevSha ? "See the changes" : "See the code then"}</a>
      </div>
      <p className="mt-1 text-[13px] text-faint">{span(s)} · {count(s.commits, "commit")} · {num(s.added)} files added{s.removed ? `, ${num(s.removed)} removed` : ""}{s.moved ? `, ${num(s.moved)} moved` : ""}</p>
      {!last && s.alive !== null && s.added > 0 && <p className="mt-1 text-[13px] text-faint">{s.alive >= s.added ? "All of its new files are still in the project today" : `${s.alive ? num(s.alive) : "None"} of its ${count(s.added, "new file")} ${s.alive === 1 ? "is" : "are"} still here today, not counting any that were both moved and rewritten`}</p>}
      <div className="mt-4 grid gap-x-8 gap-y-5 md:grid-cols-2">
        {rows.length > 0 && (
          <dl className="space-y-3 text-sm">{rows.map(([k, v]) => <div key={k}><dt className="text-[13px] text-faint">{k}</dt><dd className="mt-1">{v}</dd></div>)}</dl>
        )}
        {head.length > 0 && (
          <div>
            <p className="mb-2 text-[13px] text-faint">What the commits say</p>
            {commits(head)}
            {rest.length > 0 && <details className="mt-2"><summary className="cursor-pointer text-[13px] text-faint hover:text-muted">Show {rest.length} more</summary><div className="mt-2">{commits(rest)}</div></details>}
          </div>
        )}
      </div>
    </li>
  );
}
