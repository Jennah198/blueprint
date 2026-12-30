"use client";

import { useMemo, useState } from "react";
import type { Facts } from "@/lib/analyze";
import { flowchart, sequence } from "@/lib/diagrams";
import { AiBlock } from "../AiBlock";
import { Markdown } from "../Markdown";
import { Mermaid } from "../Mermaid";
import { Badge, Empty, FileLink, Inline, Panel, SourceTag } from "../ui";

export function OverviewTab({ facts }: { facts: Facts }) {
  const groups = useMemo(() => {
    const m = new Map<string, Facts["stack"]>();
    for (const s of facts.stack) m.set(s.category, [...(m.get(s.category) ?? []), s]);
    return [...m.entries()];
  }, [facts.stack]);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-6">
        <AtAGlance facts={facts} />
        <AiBlock section="overview" auto intro="A plain-English explanation of what this project is, how it works and where to start reading.">
          {(d) => (
            <div className="space-y-5">
              <Panel kicker="In a nutshell">
                <p className="text-lg leading-relaxed"><Inline text={d.summary} /></p>
                {(d.problem || d.audience) && (
                  <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
                    {d.problem && <div><dt className="text-faint">Problem it solves</dt><dd className="mt-1"><Inline text={d.problem} /></dd></div>}
                    {d.audience && <div><dt className="text-faint">Who it&apos;s for</dt><dd className="mt-1"><Inline text={d.audience} /></dd></div>}
                  </dl>
                )}
              </Panel>
              {d.howItWorks.length > 0 && (
                <Panel kicker="How it works">
                  <ol className="space-y-2">
                    {d.howItWorks.map((step, i) => (
                      <li key={i} className="flex gap-3 text-sm leading-relaxed">
                        <span className="mt-0.5 font-mono text-xs tabular-nums text-faint">{String(i + 1).padStart(2, "0")}</span><span><Inline text={step} /></span>
                      </li>
                    ))}
                  </ol>
                </Panel>
              )}
              {d.stackReasons.length > 0 && (
                <Panel kicker="Why this stack">
                  <ul className="divide-y divide-line">
                    {d.stackReasons.map((s, i) => (
                      <li key={i} className="py-3 first:pt-0 last:pb-0">
                        <p className="text-sm"><strong>{s.tech}</strong> <span className="text-muted">— <Inline text={s.role} /></span></p>
                        <p className="mt-1 text-sm text-muted"><Inline text={s.why} /></p>
                      </li>
                    ))}
                  </ul>
                </Panel>
              )}
              {d.keyConcepts.length > 0 && (
                <Panel kicker="Concepts to know">
                  <dl className="grid gap-4 sm:grid-cols-2">
                    {d.keyConcepts.map((c, i) => (
                      <div key={i}><dt className="text-sm font-medium text-chalk"><Inline text={c.term} /></dt><dd className="mt-1 text-sm text-muted"><Inline text={c.explanation} /></dd></div>
                    ))}
                  </dl>
                </Panel>
              )}
              {d.startHere.filter((s) => s.file).length > 0 && (
                <Panel kicker="Start reading here">
                  <ol className="space-y-2">
                    {d.startHere.filter((s) => s.file).map((s, i) => (
                      <li key={i} className="text-sm"><FileLink path={s.file} /> <span className="text-muted">— <Inline text={s.why} /></span></li>
                    ))}
                  </ol>
                </Panel>
              )}
            </div>
          )}
        </AiBlock>

        <Panel title="Technology stack" right={<SourceTag kind="code" />}>
          {groups.length ? (
            <div className="divide-y divide-line">
              {groups.map(([cat, items]) => (
                <div key={cat} className="grid gap-x-6 gap-y-2 py-4 first:pt-0 last:pb-0 sm:grid-cols-[136px_minmax(0,1fr)]">
                  <h4 className="pt-px text-[13px] text-faint">{cat}</h4>
                  <ul className="space-y-3">
                    {items.map((s) => (
                      <li key={s.id} className="text-sm leading-6">
                        <span className="block font-medium text-chalk">{s.name}</span>
                        <span className="block text-muted"><Inline text={s.what} /></span>
                        {s.evidence[0] && <span className="block text-xs leading-5 text-faint [overflow-wrap:anywhere]" title={s.evidence.join(", ")}>found in {s.evidence[0]}{s.evidence.length > 1 ? ` and ${s.evidence.length - 1} more` : ""}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : <Empty>No dependency manifests were found, so the stack couldn&apos;t be detected automatically. The AI explanation reads the code directly.</Empty>}
        </Panel>
      </div>

      <aside className="space-y-6">
        <Panel kicker="Languages" right={<SourceTag kind="code" />}>
          <div className="flex h-2 overflow-hidden rounded-full bg-line">
            {facts.languages.slice(0, 6).map((l, i) => (
              <span key={l.name} style={{ width: `${l.pct}%`, background: LANG_COLORS[Math.min(i, LANG_COLORS.length - 1)] }} />
            ))}
          </div>
          <ul className="mt-3 space-y-1 text-sm">
            {facts.languages.slice(0, 6).map((l, i) => (
              <li key={l.name} className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full" style={{ background: LANG_COLORS[Math.min(i, LANG_COLORS.length - 1)] }} />
                {l.name}<span className="ml-auto font-mono text-xs text-muted">{l.pct}%</span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel kicker="Key files" right={<SourceTag kind="code" />}>
          <ul className="space-y-2">
            {facts.keyFiles.slice(0, 12).map((k) => (
              <li key={k.path}><FileLink path={k.path} /><p className="text-xs text-faint">{k.why}</p></li>
            ))}
          </ul>
        </Panel>
        {facts.repo.homepage && /^https?:\/\//.test(facts.repo.homepage) && (
          <Panel kicker="Live site">
            <a href={facts.repo.homepage} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-sm text-cyan hover:underline">{facts.repo.homepage}</a>
          </Panel>
        )}
      </aside>
    </div>
  );
}

/**
 * What the code shows at a glance, each count a link to the tab that holds it, so a reader knows where the
 * substance is before choosing a tab. Only counts that exist are shown.
 */
function AtAGlance({ facts }: { facts: Facts }) {
  const api = facts.routes.filter((r) => r.kind === "api").length;
  const pages = facts.routes.filter((r) => r.kind === "page").length;
  const bots = facts.routes.filter((r) => r.kind !== "api" && r.kind !== "page").length;
  const tables = facts.dataModel.entities.length;
  const findings = facts.security.findings.length;
  const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
  const items: [string, string][] = [
    api ? [plural(api, "endpoint"), "backend"] : null,
    bots ? [plural(bots, "bot command"), "backend"] : null,
    pages ? [plural(pages, "page"), "frontend"] : null,
    tables ? [plural(tables, "table"), "data"] : null,
    facts.modules?.nodes.length ? [plural(facts.modules.nodes.length, "module"), "architecture"] : null,
    [findings ? plural(findings, "security note") : "no security flags", "security"],
    [plural(facts.totals.files, "file"), "files"],
  ].filter((x): x is [string, string] => !!x);
  return (
    <nav aria-label="What the code shows" className="flex flex-wrap items-baseline gap-x-4 gap-y-2 text-sm">
      <span className="text-faint">From the code</span>
      {items.map(([label, tab]) => (
        <a key={label} href={`#${tab}`} className="tabular-nums text-chalk underline decoration-line-strong underline-offset-4 transition-colors duration-150 hover:decoration-chalk">{label}</a>
      ))}
    </nav>
  );
}

// Fixed order, never cycled (the rest share the last, muted one); theme colours so they read on every background
const LANG_COLORS = ["var(--color-cyan)", "var(--color-violet)", "var(--color-mint)", "var(--color-amber)", "var(--color-rose)", "var(--color-muted)"];

export function ArchitectureTab({ facts }: { facts: Facts }) {
  const code = useMemo(() => flowchart(facts.architecture.nodes, facts.architecture.edges), [facts.architecture]);
  // a library with no framework, database or service has only "User -> program" to draw: its folders say more
  const mapFirst = facts.architecture.nodes.length <= 2 && !!facts.modules?.edges.length;
  return (
    <div className="space-y-6">
      {mapFirst && <ModuleMapPanel facts={facts} />}
      <div className="space-y-3">
        <div className="flex items-center justify-between"><h2 className="text-lg font-medium">How the parts connect</h2><SourceTag kind="code" /></div>
        {facts.architecture.nodes.length > 1
          ? <Mermaid code={code} title="System overview (from the code)" />
          : <Empty>Not enough was detected to draw the system automatically. Try the AI explanation below.</Empty>}
        <p className="text-xs text-faint">Drawn from the detected stack: frameworks, databases, external services and Docker Compose services.</p>
      </div>

      {!mapFirst && <ModuleMapPanel facts={facts} />}

      {facts.dirs.length > 0 && (
        <Panel title="What each folder is for" right={<SourceTag kind="code" />}>
          <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {facts.dirs.slice(0, 24).map((d) => (
              <li key={d.path} className="flex items-baseline gap-2 text-sm">
                <span className="font-mono text-[0.8rem] text-chalk">{d.path}/</span>
                <span className="truncate text-muted"><Inline text={d.role} /></span>
                <span className="ml-auto shrink-0 font-mono text-[0.7rem] text-faint">{d.files}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {facts.compose.length > 0 && (
        <Panel title="Docker Compose services that run together" right={<SourceTag kind="code" />}>
          <ul className="grid gap-2 sm:grid-cols-2">
            {facts.compose.map((s) => (
              <li key={s.name} className="rounded-lg border border-line bg-ink/40 p-3 text-sm">
                <p className="font-medium">{s.name} {s.image && <span className="font-mono text-xs text-muted">{s.image}</span>}</p>
                {s.ports.length > 0 && <p className="text-xs text-muted">ports {s.ports.join(", ")}</p>}
                {s.dependsOn.length > 0 && <p className="text-xs text-muted">needs {s.dependsOn.join(", ")}</p>}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <AiBlock section="architecture" intro="Name the architectural style, explain each component's job, draw a request flowing through the system, and list the trade-offs.">
        {(d) => {
          const ids = new Set(d.components.map((c) => c.id));
          const graph = flowchart(
            d.components.map((c) => ({ id: c.id, label: c.name, kind: c.kind })),
            d.connections.filter((c) => ids.has(c.from) && ids.has(c.to)),
          );
          const flow = d.flow.steps.length ? sequence(d.flow.participants, d.flow.steps) : "";
          return (
            <div className="space-y-5">
              <Panel kicker={d.style || "Architecture"}><Markdown text={d.explanation} /></Panel>
              {d.components.length > 1 && <Mermaid code={graph} title="Components (AI)" />}
              {flow && <Mermaid code={flow} title={d.flow.title || "A request, step by step"} />}
              {d.components.length > 0 && (
                <Panel kicker="Components">
                  <ul className="divide-y divide-line">
                    {d.components.map((c) => (
                      <li key={c.id} className="py-3 first:pt-0 last:pb-0">
                        <p className="text-sm"><strong>{c.name}</strong> {c.kind && <Badge>{c.kind}</Badge>}</p>
                        <p className="mt-1 text-sm text-muted"><Inline text={c.responsibility} /></p>
                        {c.files.length > 0 && <p className="mt-1 flex flex-wrap gap-x-3">{c.files.map((f) => <FileLink key={f} path={f} />)}</p>}
                      </li>
                    ))}
                  </ul>
                </Panel>
              )}
              {d.tradeoffs.length > 0 && (
                <Panel kicker="Trade-offs"><ul className="list-disc space-y-1 pl-5 text-sm">{d.tradeoffs.map((t, i) => <li key={i}><Inline text={t} /></li>)}</ul></Panel>
              )}
            </div>
          );
        }}
      </AiBlock>
    </div>
  );
}

export function FilesTab({ facts }: { facts: Facts }) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (needle ? facts.tree.filter((p) => p.toLowerCase().includes(needle)) : facts.tree).slice(0, 400);
  }, [q, facts.tree]);
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Panel title={`${facts.totals.files.toLocaleString()} files${facts.totals.truncated ? " (GitHub truncated the list)" : ""}`}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter files…" aria-label="Filter files"
          className="mb-3 w-full rounded-md border border-line bg-ink px-3 py-2 text-sm outline-none focus:border-cyan" />
        <ul className="max-h-[60vh] space-y-0.5 overflow-y-auto">
          {shown.map((p) => <li key={p}><FileLink path={p} /></li>)}
        </ul>
        {shown.length === 400 && <p className="mt-2 text-xs text-faint">Showing the first 400 matches.</p>}
      </Panel>
      <div className="space-y-6">
        {facts.manifests.length > 0 && (
          <Panel kicker="Manifests" right={<SourceTag kind="code" />}>
            <ul className="space-y-3">
              {facts.manifests.map((m) => (
                <li key={m.path} className="text-sm">
                  <FileLink path={m.path} />
                  <p className="text-xs text-muted">{m.deps.length} dependencies{m.devDeps.length ? `, ${m.devDeps.length} dev` : ""}</p>
                  {Object.keys(m.scripts).length > 0 && (
                    <ul className="mt-1 space-y-0.5">
                      {Object.entries(m.scripts).slice(0, 8).map(([k, v]) => (
                        <li key={k} className="truncate font-mono text-[0.7rem] text-faint" title={v}><span className="text-chalk">{k}</span>: {v}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </Panel>
        )}
        {facts.commits.length > 0 && (
          <Panel kicker="Recent history">
            <ul className="space-y-2">
              {facts.commits.slice(0, 15).map((c) => (
                <li key={c.sha} className="text-sm">
                  <p className="line-clamp-2">{c.message}</p>
                  <p className="font-mono text-[0.7rem] text-faint">{c.sha.slice(0, 7)} · {c.date.slice(0, 10)}</p>
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>
    </div>
  );
}

/** A module's name as written: a folder ends in "/", a Java package (io.spring.api) doesn't. */
const modName = (id: string) => id === "(root)" ? "top-level files" : /^[\w-]+(\.[\w-]+)+$/.test(id) ? id : `${id}/`;

const MODULE_KIND: Record<string, string> = { client: "client", server: "server", data: "storage", worker: "worker", program: "program" };

/** Which folders import which, drawn from the import statements, with two-way imports pointed out. */
function ModuleMapPanel({ facts }: { facts: Facts }) {
  const mm = facts.modules;
  const code = useMemo(() => mm && mm.edges.length ? flowchart(
    mm.nodes.map((n) => ({ id: n.id, label: `${modName(n.id)} · ${n.files} ${n.files === 1 ? "file" : "files"}`, kind: MODULE_KIND[n.kind] })),
    mm.edges.map((e) => ({ from: e.from, to: e.to, label: String(e.imports) })),
    "TD",
  ) : "", [mm]);
  if (!mm || !mm.edges.length) return null;
  const twoWay = mm.edges.filter((e) => e.from < e.to && mm.edges.some((x) => x.from === e.to && x.to === e.from));
  return (
    <Panel title="Which parts of the code use which" right={<SourceTag kind="code" />}>
      <Mermaid code={code} title="Module map: which folders import which (from the code)" />
      <p className="mt-3 text-sm leading-6 text-muted">
        An arrow means the first folder imports code from the second; the number is how many imports. In a well-layered
        project the arrows mostly run one way: in a web app, pages and routes use the business logic, which uses the data layer;
        in a library, the features use the shared code, never the other way round.
      </p>
      {twoWay.length > 0 && (
        <p className="mt-2 text-sm leading-6 text-muted">
          <span className="text-chalk">Two-way imports:</span>{" "}
          {twoWay.slice(0, 4).map((e, i) => (
            <span key={e.from + e.to}>{i > 0 && ", "}<span className="font-mono text-[0.8rem] text-chalk">{modName(e.from)}</span> and <span className="font-mono text-[0.8rem] text-chalk">{modName(e.to)}</span></span>
          ))}{" "}
          import each other. That&apos;s often fine in small projects, but it means neither can be understood or changed alone; it&apos;s where
          layers start to blur.
        </p>
      )}
      <p className="mt-2 text-xs text-faint">
        Drawn from {mm.imports} imports in the {facts.totals.readFiles} files that were read{facts.totals.truncated ? " (the repo has more, so the real counts are higher)" : ""}; file counts are for the whole repo. Imports are
        followed in JavaScript, TypeScript, Python, Go, Java, Kotlin, PHP, C#, C, C++ and Rust, and between the packages of a monorepo. Ruby on Rails
        loads classes by name instead of importing them, so there a file counts as using another when it names a class only that file
        defines. In C and C++, a header kept in include/ counts as part of the folder that holds its code. Packages from outside the repo aren&apos;t shown.
      </p>
    </Panel>
  );
}
