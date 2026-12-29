"use client";

import { Check } from "lucide-react";

import type { Facts } from "@/lib/analyze";
import { AiBlock } from "../AiBlock";
import { Markdown } from "../Markdown";
import { Badge, Empty, Evidence, FileLink, Inline, Panel, SourceTag } from "../ui";

const sevTone = (s: string) => (s === "high" ? "high" : s === "medium" ? "medium" : s === "low" ? "low" : "info");

export function SecurityTab({ facts }: { facts: Facts }) {
  const { findings, good } = facts.security;
  const counts = { high: 0, medium: 0, low: 0, info: 0 };
  for (const f of findings) counts[f.severity]++;
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-line bg-paper/80 p-5">
        <p className="text-[13px] text-faint">Why this tab exists</p>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Every finding comes with a short lesson on the idea behind it, so you learn the habit, not just the fix.
          These are automatic checks for common mistakes. A clean result doesn&apos;t prove a project is secure, and any secret
          that looks real is shown masked. If one is yours, <strong className="text-chalk">rotate it now</strong>: deleting it
          from the code doesn&apos;t remove it from git history.
        </p>
      </div>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-medium">Automatic checks</h2>
          <div className="flex items-center gap-2">
            {(["high", "medium", "low", "info"] as const).map((s) => counts[s] > 0 && <Badge key={s} tone={s}>{counts[s]} {s}</Badge>)}
            <SourceTag kind="code" />
          </div>
        </div>
        {findings.length ? (
          <ul className="space-y-3">
            {findings.map((f, i) => (
              <li key={i} className="rounded-xl border border-line bg-paper/80 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={sevTone(f.severity)}>{f.severity}</Badge>
                  <h3 className="text-sm font-medium"><Inline text={f.title} /></h3>
                </div>
                <p className="mt-2 text-sm text-muted"><Inline text={f.detail} /></p>
                {f.file && <p className="mt-1"><FileLink path={f.file} />{f.line ? <span className="font-mono text-[0.75rem] text-faint"> line {f.line}</span> : null}</p>}
                <details className="mt-3 group">
                  <summary className="cursor-pointer text-xs text-muted transition-colors hover:text-chalk">Learn: why this matters</summary>
                  <p className="mt-2 border-l-2 border-cyan/40 pl-3 text-sm leading-relaxed"><Inline text={f.learn} /></p>
                </details>
              </li>
            ))}
          </ul>
        ) : <Empty>No common problems were found by the automatic checks. That&apos;s a good sign, but the review below looks deeper.</Empty>}
      </section>

      {good.length > 0 && (
        <Panel kicker="Good practices spotted" right={<SourceTag kind="code" />}>
          <ul className="space-y-2">
            {good.map((g, i) => (
              <li key={i} className="flex gap-2 text-sm"><Check size={14} strokeWidth={1.5} className="mt-0.5 shrink-0 text-mint" aria-hidden /><span><strong><Inline text={g.title} /></strong> <span className="text-muted">— <Inline text={g.detail} /></span> {g.file && <FileLink path={g.file} />}</span></li>
            ))}
          </ul>
        </Panel>
      )}

      <AiBlock section="security" intro="A security review of how this project handles login, permissions, secrets and user input, with the risks ranked and a lesson for each concept.">
        {(d) => (
          <div className="space-y-5">
            <Panel kicker="Overall picture"><Markdown text={d.summary} /></Panel>
            <div className="grid gap-5 md:grid-cols-3">
              {d.auth && <Panel kicker="Who can do what"><Markdown text={d.auth} className="text-sm" /></Panel>}
              {d.secrets && <Panel kicker="Secrets"><Markdown text={d.secrets} className="text-sm" /></Panel>}
              {d.validation && <Panel kicker="Input checking"><Markdown text={d.validation} className="text-sm" /></Panel>}
            </div>
            {d.risks.length > 0 && (
              <Panel kicker="Risks">
                <ul className="divide-y divide-line">
                  {d.risks.map((r, i) => (
                    <li key={i} className="py-3 first:pt-0 last:pb-0">
                      <p className="flex flex-wrap items-center gap-2 text-sm"><Badge tone={sevTone(r.severity)}>{r.severity || "?"}</Badge><strong><Inline text={r.title} /></strong></p>
                      {r.where && <p className="mt-1"><FileLink path={r.where} className="text-[0.75rem]" /></p>}
                      <p className="mt-1 text-sm text-muted"><Inline text={r.why} /></p>
                      {r.evidence && <Evidence quote={r.evidence} />}
                      {r.fix && <p className="mt-1 text-sm"><span className="text-mint">Fix:</span> <Inline text={r.fix} /></p>}
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
            {d.strengths.length > 0 && (
              <Panel kicker="Done well"><ul className="space-y-1 text-sm">{d.strengths.map((s, i) => <li key={i} className="flex gap-2"><Check size={14} strokeWidth={1.5} className="mt-0.5 shrink-0 text-mint" aria-hidden /><span><Inline text={s} /></span></li>)}</ul></Panel>
            )}
            {d.lessons.length > 0 && (
              <Panel kicker="Security lessons from this code">
                <dl className="grid gap-4 sm:grid-cols-2">{d.lessons.map((l, i) => (
                  <div key={i} className="rounded-lg border border-line bg-ink/40 p-3"><dt className="text-sm font-medium text-chalk"><Inline text={l.concept} /></dt><dd className="mt-1 text-sm text-muted"><Inline text={l.explanation} /></dd></div>
                ))}</dl>
              </Panel>
            )}
          </div>
        )}
      </AiBlock>
    </div>
  );
}

export function DecisionsTab({ facts }: { facts: Facts }) {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-line bg-paper/80 p-5 text-sm leading-relaxed text-muted">
        <p className="text-[13px] text-faint">Architectural decisions</p>
        <p className="mt-2">Every project is a set of choices: this framework over that one, this database, this way of handling login.
          Understanding why is what lets you defend a project in an interview or make the next choice well. Decisions marked
          <Badge tone="good">stated</Badge> are written down in the repository; <Badge>inferred</Badge> ones are educated guesses from the code.</p>
      </div>
      <AiBlock section="decisions" intro="List the key decisions behind this project: what was chosen, why, what the alternatives were, and what was given up.">
        {(d) => d.decisions.length ? (
          <ol className="space-y-4">
            {d.decisions.map((x, i) => (
              <li key={i} className="rounded-xl border border-line bg-paper/80 p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="font-medium"><span className="mr-2 font-mono text-xs text-faint">ADR {String(i + 1).padStart(2, "0")}</span><Inline text={x.decision} /></h3>
                  {x.confidence && <Badge tone={x.confidence === "stated" ? "good" : "plain"}>{x.confidence === "stated" ? "stated in the docs" : "inferred"}</Badge>}
                </div>
                <dl className="mt-3 grid gap-3 text-sm md:grid-cols-2">
                  <div><dt className="text-faint">Why</dt><dd className="mt-1"><Inline text={x.why} /></dd></div>
                  {x.tradeoff && <div><dt className="text-faint">What it costs</dt><dd className="mt-1"><Inline text={x.tradeoff} /></dd></div>}
                  {x.alternatives.length > 0 && <div><dt className="text-faint">Alternatives</dt><dd className="mt-1"><Inline text={x.alternatives.join(" · ")} /></dd></div>}
                </dl>
                {x.evidence ? <Evidence quote={x.evidence} file={x.file} /> : <p className="mt-3 text-xs text-faint">No line in the code states this directly: it&apos;s the AI&apos;s reasoning from the overall setup</p>}
              </li>
            ))}
          </ol>
        ) : <Empty>The AI couldn&apos;t identify clear decisions from the material it saw.</Empty>}
      </AiBlock>
      {facts.commits.length > 0 && (
        <Panel kicker="Clues from the commit history" right={<SourceTag kind="code" />}>
          <ul className="space-y-1 text-sm">
            {facts.commits.slice(0, 12).map((c) => <li key={c.sha} className="truncate"><span className="font-mono text-[0.7rem] text-faint">{c.date.slice(0, 10)}</span> {c.message.split("\n")[0]}</li>)}
          </ul>
        </Panel>
      )}
    </div>
  );
}
