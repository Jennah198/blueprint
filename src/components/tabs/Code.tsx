"use client";

import { useMemo, useState } from "react";
import { MAX_ROUTES } from "@/lib/analyze/limits";
import type { Facts } from "@/lib/analyze";
import { ER_MAX, erDiagram } from "@/lib/diagrams";
import { AiBlock } from "../AiBlock";
import { Markdown } from "../Markdown";
import { Mermaid } from "../Mermaid";
import { Badge, Empty, Evidence, FileLink, Inline, Panel, SourceTag } from "../ui";

const BACKEND_CATS = new Set(["Backend framework", "API style", "Auth & security", "Validation", "Messaging & queues", "Payments", "Cloud & storage", "AI / ML", "Realtime", "Bots & messaging APIs", "Scraping & automation", "Observability"]);
const FRONTEND_CATS = new Set(["Frontend framework", "Mobile / desktop", "UI & styling", "State & data fetching"]);

function StackStrip({ facts, cats }: { facts: Facts; cats: Set<string> }) {
  const items = facts.stack.filter((s) => cats.has(s.category));
  if (!items.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((s) => <span key={s.id} title={s.what} className="rounded-md border border-line bg-paper px-2 py-1 text-xs">{s.name}</span>)}
    </div>
  );
}

const METHOD_TONE = (m: string) => m === "GET" ? "low" : m === "DELETE" ? "high" : m === "BOT" ? "good" : "medium";

const SHOWN = 150;

/**
 * A long list stays usable: a filter box (by path, method or file) once there are more than 20 entries,
 * the first 150 matches, and a button for the rest.
 */
function useFiltered(routes: Facts["routes"]) {
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? routes.filter((r) => `${r.method} ${r.path} ${r.file}`.toLowerCase().includes(t)) : routes;
  }, [routes, q]);
  const shown = all ? matches : matches.slice(0, SHOWN);
  const controls = routes.length > 20 && (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by path, method or file"
        aria-label="Filter the list" className="h-9 w-full rounded-md border border-line-strong bg-ink px-3 font-mono text-[0.8rem] text-chalk placeholder:text-faint sm:w-80" />
      <span className="text-xs tabular-nums text-faint" aria-live="polite">{q ? `${matches.length} of ${routes.length} match` : routes.length >= MAX_ROUTES ? `the first ${MAX_ROUTES} found` : ""}</span>
    </div>
  );
  const more = matches.length > shown.length && (
    <button type="button" onClick={() => setAll(true)} className="mt-4 rounded-md border border-line-strong px-3 py-1.5 text-sm text-chalk transition-colors hover:bg-paper-2">
      Show all {matches.length}
    </button>
  );
  return { shown, controls, more, none: q && !matches.length ? <p className="text-sm text-muted">Nothing matches “{q}”.</p> : null };
}

/** Endpoints grouped under the file that declares them, so a path reads once per file instead of once per row. */
function RouteTable({ routes }: { routes: Facts["routes"] }) {
  const { shown, controls, more, none } = useFiltered(routes);
  const byFile = useMemo(() => {
    const m = new Map<string, Facts["routes"]>();
    for (const r of shown) m.set(r.file, [...(m.get(r.file) ?? []), r]);
    return [...m.entries()];
  }, [shown]);
  return (
    <div>
    {controls}{none}
    <div className="space-y-6">
      {byFile.map(([file, rs]) => (
        <section key={file}>
          <h4 className="flex items-baseline gap-2 border-b border-line pb-2">
            <FileLink path={file} /><span className="font-mono text-[11px] tabular-nums text-faint">{rs.length}</span>
          </h4>
          <ul className="divide-y divide-line">
            {rs.map((r, i) => (
              <li key={i} className="grid grid-cols-[64px_minmax(0,1fr)] items-baseline gap-3 py-2">
                <span><Badge tone={METHOD_TONE(r.method)}>{r.method}</Badge></span>
                <span className="font-mono text-[0.8rem] [overflow-wrap:anywhere]">{r.path}
                  {r.declared && <span className="block text-[0.7rem] text-faint sm:ml-3 sm:inline" title="The router this handler belongs to is mounted under a prefix">written as {r.declared}</span>}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
    {more}
    </div>
  );
}

/** Pages: one file each, so a plain two-column list. */
function PageTable({ routes }: { routes: Facts["routes"] }) {
  const { shown, controls, more, none } = useFiltered(routes);
  return (
    <div>
    {controls}{none}
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-faint"><th className="py-2 pr-4 font-normal">Address</th><th className="py-2 font-normal">File</th></tr></thead>
        <tbody className="divide-y divide-line">
          {shown.map((r, i) => (
            <tr key={i}>
              <td className="py-2 pr-4 font-mono text-[0.8rem] [overflow-wrap:anywhere]">{r.path}</td>
              <td className="py-2"><FileLink path={r.file} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    {more}
    </div>
  );
}

export function BackendTab({ facts }: { facts: Facts }) {
  const api = facts.routes.filter((r) => r.kind === "api");
  return (
    <div className="space-y-6">
      <StackStrip facts={facts} cats={BACKEND_CATS} />
      <Panel title={api.length ? `${api.length}${facts.routes.length >= MAX_ROUTES ? "+" : ""} ${api.length === 1 ? "endpoint" : "endpoints"} found in the code` : "Endpoints"} right={<SourceTag kind="code" />}>
        {api.length ? <RouteTable routes={api} /> : <Empty>No server routes were detected automatically. Blueprint reads Next.js, Express, Fastify, Hono, NestJS, FastAPI, Flask, Django, Go, Spring, ASP.NET Core, Rails, Laravel, Phoenix and Telegram bot commands. The AI explanation reads the code directly.</Empty>}
      </Panel>
      {facts.env.length > 0 && (
        <Panel title="Environment variables" right={<SourceTag kind="code" />}>
          <p className="mb-3 text-sm text-muted">Settings the app reads from its environment. Ones that look like secrets are marked; their values belong in the host&apos;s secret settings, never in the repository.</p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {facts.env.slice(0, 60).map((e) => (
              <li key={e.name} className="flex items-center gap-2 text-sm">
                <code className="font-mono text-[0.8rem]">{e.name}</code>
                {e.secret && <Badge tone="medium">secret</Badge>}
                <span className="ml-auto truncate text-[0.7rem] text-faint" title={e.files.join(", ")}>{e.files[0]}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <AiBlock section="backend" intro="Explain how the backend is layered, what the important endpoints and business logic do, how errors are handled, and how you would add a feature.">
        {(d) => (
          <div className="space-y-5">
            <Panel kicker="How the backend is organised"><Markdown text={d.explanation} /></Panel>
            {d.layers.length > 0 && (
              <Panel kicker="Layers">
                <ol className="space-y-3">
                  {d.layers.map((l, i) => (
                    <li key={i} className="flex gap-3">
                      <span className="font-mono text-xs tabular-nums text-faint">{String(i + 1).padStart(2, "0")}</span>
                      <div><p className="text-sm font-medium">{l.name}</p><p className="text-sm text-muted"><Inline text={l.responsibility} /></p>
                      {l.files.length > 0 && <p className="mt-1 flex flex-wrap gap-x-3">{l.files.map((f) => <FileLink key={f} path={f} />)}</p>}</div>
                    </li>
                  ))}
                </ol>
              </Panel>
            )}
            {d.endpoints.length > 0 && (
              <Panel kicker="What the endpoints do">
                <ul className="divide-y divide-line">
                  {d.endpoints.map((e, i) => (
                    <li key={i} className="py-2 text-sm first:pt-0">
                      <span className="mr-2 font-mono text-xs text-muted">{e.method}</span><span className="font-mono text-[0.8rem]">{e.path}</span>
                      <p className="text-muted"><Inline text={e.purpose} /> {e.file && <FileLink path={e.file} className="ml-1" />}</p>
                      {e.evidence && <Evidence quote={e.evidence} />}
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
            {d.logic.length > 0 && (
              <Panel kicker="Important logic">
                <div className="space-y-4">
                  {d.logic.map((l, i) => (
                    <div key={i}><h4 className="text-sm font-medium"><Inline text={l.title} /></h4><Markdown text={l.explanation} className="text-sm text-muted" />
                      {l.evidence && <Evidence quote={l.evidence} file={l.files[0]} />}
                      {l.files.length > 0 && <p className="mt-1 flex flex-wrap gap-x-3">{l.files.map((f) => <FileLink key={f} path={f} />)}</p>}</div>
                  ))}
                </div>
              </Panel>
            )}
            <div className="grid gap-5 md:grid-cols-2">
              {d.errors && <Panel kicker="Errors & validation"><Markdown text={d.errors} className="text-sm" /></Panel>}
              {d.extend && <Panel kicker="Adding a feature"><Markdown text={d.extend} className="text-sm" /></Panel>}
            </div>
          </div>
        )}
      </AiBlock>
    </div>
  );
}

export function FrontendTab({ facts }: { facts: Facts }) {
  const pages = facts.routes.filter((r) => r.kind === "page");
  const hasFrontend = pages.length > 0 || facts.stack.some((s) => FRONTEND_CATS.has(s.category));
  return (
    <div className="space-y-6">
      <StackStrip facts={facts} cats={FRONTEND_CATS} />
      <Panel title={pages.length ? `${pages.length} ${pages.length === 1 ? "page" : "pages"} found in the code` : "Pages"} right={<SourceTag kind="code" />}>
        {pages.length ? <PageTable routes={pages} />
          : <Empty>{hasFrontend ? "No pages were detected. Blueprint reads Next.js, React Router, Vue Router, Angular, SvelteKit, Nuxt, Remix and TanStack Router; mobile apps and hand-made routing aren't covered. The AI explanation reads the components directly." : "This project doesn't appear to have a web frontend."}</Empty>}
      </Panel>
      <AiBlock section="frontend" intro="Explain how the UI is organised: screens, key components, state, how data is fetched, and how it's styled.">
        {(d) => (
          <div className="space-y-5">
            <Panel kicker="How the UI is organised"><Markdown text={d.explanation} /></Panel>
            {d.screens.length > 0 && (
              <Panel kicker="Screens">
                <ul className="divide-y divide-line">{d.screens.map((s, i) => (
                  <li key={i} className="py-2 text-sm first:pt-0"><span className="font-mono text-[0.8rem] text-chalk">{s.route}</span> <span className="text-muted">— <Inline text={s.purpose} /></span> {s.file && <FileLink path={s.file} className="ml-1" />}</li>
                ))}</ul>
              </Panel>
            )}
            {d.components.length > 0 && (
              <Panel kicker="Key components">
                <ul className="grid gap-3 sm:grid-cols-2">{d.components.map((c, i) => (
                  <li key={i} className="rounded-lg border border-line bg-ink/40 p-3 text-sm"><p className="font-medium">{c.name}</p><p className="text-muted"><Inline text={c.purpose} /></p>{c.file && <FileLink path={c.file} />}</li>
                ))}</ul>
              </Panel>
            )}
            <div className="grid gap-5 md:grid-cols-3">
              {d.state && <Panel kicker="State"><Markdown text={d.state} className="text-sm" /></Panel>}
              {d.dataFetching && <Panel kicker="Getting data"><Markdown text={d.dataFetching} className="text-sm" /></Panel>}
              {d.styling && <Panel kicker="Styling"><Markdown text={d.styling} className="text-sm" /></Panel>}
            </div>
          </div>
        )}
      </AiBlock>
    </div>
  );
}

const EMPTY_SCHEMA = "No schema files were recognised (supported: Prisma, SQL, Rails schema.rb, Django, SQLAlchemy/SQLModel, Mongoose, TypeORM, Drizzle, Sequelize, GORM, JPA, Entity Framework, Ecto, Laravel migrations). The AI explanation can still describe the data from the code.";

/** Every table with its fields; a filter by table or field name once there are more than 12. */
function EntityList({ entities }: { entities: Facts["dataModel"]["entities"] }) {
  const [q, setQ] = useState("");
  const t = q.trim().toLowerCase();
  const shown = t ? entities.filter((e) => e.name.toLowerCase().includes(t) || e.fields.some((f) => f.name.toLowerCase().includes(t))) : entities;
  return (
    <div className="mt-4">
      {entities.length > 12 && (
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by table or field" aria-label="Filter tables"
          className="mb-4 h-9 w-full rounded-md border border-line-strong bg-ink px-3 font-mono text-[0.8rem] text-chalk placeholder:text-faint sm:w-80" />
      )}
      {t && !shown.length && <p className="text-sm text-muted">Nothing matches “{q}”.</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {shown.map((e) => (
          <div key={e.name} className="min-w-0 rounded-lg border border-line bg-ink/40 p-3">
            <p className="break-words font-medium">{e.name}</p>
            <ul className="mt-2 space-y-0.5 font-mono text-[0.75rem]">
              {e.fields.map((f) => (
                <li key={f.name} className="flex flex-wrap gap-x-2 [overflow-wrap:anywhere]"><span className={f.pk ? "text-amber" : f.fk ? "text-cyan" : ""}>{f.name}</span><span className="min-w-0 text-faint">{f.type}{f.pk ? " · PK" : ""}{f.fk ? ` → ${f.fk}` : ""}{f.unique ? " · unique" : ""}</span></li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

export function DataTab({ facts }: { facts: Facts }) {
  const dm = facts.dataModel;
  const code = useMemo(() => erDiagram(dm.entities, dm.relations), [dm]);
  const dbs = facts.stack.filter((s) => s.category === "Database" || s.category === "ORM / database access");
  return (
    <div className="space-y-6">
      {dbs.length > 0 && <div className="flex flex-wrap gap-2">{dbs.map((s) => <span key={s.id} title={s.what} className="rounded-md border border-line bg-paper px-2 py-1 text-xs">{s.name}</span>)}</div>}
      <div className="space-y-3">
        <div className="flex items-center justify-between"><h2 className="text-lg font-medium">Schema</h2><SourceTag kind="code" /></div>
        {dm.entities.length ? (
          <>
            <Mermaid code={code} title={dm.entities.length > ER_MAX ? `Entity relationships · the ${ER_MAX} most connected of ${dm.entities.length} tables` : `Entity relationships · ${dm.entities.length} entities`} />
            <p className="text-xs text-faint">Read from {dm.sources.map((s, i) => <span key={s}>{i > 0 && ", "}<FileLink path={s} /></span>)}</p>
            <details className="rounded-xl border border-line bg-paper/70 p-4">
              <summary className="cursor-pointer text-sm text-muted">Every field, entity by entity ({dm.entities.length})</summary>
              <EntityList entities={dm.entities} />
            </details>
          </>
        ) : <Empty>{EMPTY_SCHEMA}</Empty>}
      </div>
      <AiBlock section="data" intro="Explain what data the app keeps and why, how it's stored, how a record moves through its life, and how schema changes are handled.">
        {(d) => {
          const aiDiagram = !dm.entities.length && d.entities.length ? erDiagram(d.entities, d.relations) : "";
          return (
            <div className="space-y-5">
              <Panel kicker="The data"><Markdown text={d.explanation} /></Panel>
              {d.storage && <Panel kicker="Storage"><Markdown text={d.storage} className="text-sm" /></Panel>}
              {aiDiagram && <Mermaid code={aiDiagram} title="Entities (AI, inferred from code)" />}
              {d.entities.length > 0 && (
                <Panel kicker="What each entity is for">
                  <dl className="grid gap-3 sm:grid-cols-2">{d.entities.map((e, i) => (
                    <div key={i}><dt className="text-sm font-medium text-chalk">{e.name}</dt><dd className="text-sm text-muted"><Inline text={e.purpose} /></dd></div>
                  ))}</dl>
                </Panel>
              )}
              <div className="grid gap-5 md:grid-cols-2">
                {d.lifecycle && <Panel kicker="Life of a record"><Markdown text={d.lifecycle} className="text-sm" /></Panel>}
                {d.migrations && <Panel kicker="Schema changes"><Markdown text={d.migrations} className="text-sm" /></Panel>}
              </div>
            </div>
          );
        }}
      </AiBlock>
    </div>
  );
}
