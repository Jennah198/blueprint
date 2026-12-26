import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, sessionFromCookie } from "@/lib/server/session";
import { readErrors } from "@/lib/server/errors";
import { isStatsAdmin, readStats } from "@/lib/server/stats";

export const metadata: Metadata = { title: "Usage", robots: { index: false, follow: false } };

const n = (x: number) => x.toLocaleString("en-US");

/** Private: only the GitHub accounts in STATS_ADMINS can open it. Everyone else is sent to the home page. */
export default async function StatsPage() {
  const session = sessionFromCookie((await cookies()).get(SESSION_COOKIE)?.value);
  if (!session || !isStatsAdmin(session.login)) redirect("/"); // others just land on the home page
  const [s, errors] = await Promise.all([readStats(30), readErrors(25)]);
  const max = Math.max(1, ...s.days.map((d) => d.analyses));
  const last7 = s.days.slice(-7).reduce((a, d) => a + d.analyses, 0);
  const prev7 = s.days.slice(-14, -7).reduce((a, d) => a + d.analyses, 0);
  const newUsers30 = s.days.reduce((a, d) => a + d.newUsers, 0);

  const W = 720, H = 200, padL = 32, padB = 24, plotH = H - padB - 8;
  const slot = (W - padL) / s.days.length, barW = Math.max(4, slot - 2);
  const ticks = [0, Math.ceil(max / 2), max].filter((v, i, a) => a.indexOf(v) === i);

  return (
    <div className="mx-auto max-w-6xl px-6 pb-24 pt-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-medium tracking-tight">Usage</h1>
          <p className="mt-2 text-muted">Only you can see this page. No names, emails or IP addresses are stored, only counts.</p>
        </div>
        <p className="flex items-center gap-4 text-xs text-faint"><a href="/explore" className="text-muted underline decoration-line-strong underline-offset-4 hover:text-chalk">Recently analysed repos</a><span className="font-mono">Signed in as @{session.login}</span></p>
      </div>

      {!s.shared && (
        <div role="note" className="mt-6 rounded-xl border border-amber/30 bg-amber/5 p-4 text-sm leading-6">
          <p className="font-medium text-amber">These numbers aren&apos;t permanent yet</p>
          <p className="mt-1 text-muted">
            There&apos;s no Upstash Redis database connected, so each server instance counts on its own and starts again from zero
            when it restarts. Add the free Upstash database (UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN in Vercel) and
            counting becomes shared and permanent from that moment.
          </p>
        </div>
      )}

      <dl className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Repositories analysed", value: n(s.analyses), sub: `${n(s.uniqueRepos)} different public repos · ${n(s.privateAnalyses)} private` },
          { label: "Signed-in users", value: n(s.users), sub: `${n(newUsers30)} new in the last 30 days · ${n(s.signIns)} sign-ins` },
          { label: "People this month", value: n(s.people.month), sub: `${n(s.people.week)} this week · ${n(s.people.today)} today` },
          { label: "AI answers written", value: n(s.aiExplanations + s.aiChats), sub: `${n(s.aiExplanations)} explanations · ${n(s.aiChats)} chat replies` },
        ].map((c) => (
          <div key={c.label} className="rounded-xl border border-line bg-paper p-5">
            <dt className="text-[13px] text-muted">{c.label}</dt>
            <dd className="mt-2 text-3xl font-medium tabular-nums">{c.value}</dd>
            <dd className="mt-2 text-xs text-faint">{c.sub}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section className="rounded-xl border border-line bg-paper p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-[15px] font-medium">Analyses per day</h2>
            <p className="text-xs tabular-nums text-faint">
              {n(last7)} in the last 7 days{prev7 || last7 ? `, ${last7 >= prev7 ? "+" : "−"}${n(Math.abs(last7 - prev7))} vs the 7 days before` : ""}
            </p>
          </div>
          <svg viewBox={`0 0 ${W} ${H}`} className="mt-4 block h-auto w-full" role="img" aria-label={`Repositories analysed per day over the last 30 days, ${n(s.days.reduce((a, d) => a + d.analyses, 0))} in total`}>
            {ticks.map((t) => {
              const y = 8 + plotH - (t / max) * plotH;
              return (
                <g key={t}>
                  <line x1={padL} x2={W} y1={y} y2={y} style={{ stroke: "var(--color-line)" }} />
                  <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="11" fontFamily="var(--font-geist-mono)" style={{ fill: "var(--color-faint)" }}>{t}</text>
                </g>
              );
            })}
            {s.days.map((d, i) => {
              const h = (d.analyses / max) * plotH;
              const x = padL + i * slot + 1;
              const isToday = i === s.days.length - 1;
              return (
                <g key={d.day} className="group">
                  <title>{`${d.day}: ${d.analyses} analysed, ${d.signIns} sign-ins, ${d.newUsers} new users`}</title>
                  <rect x={padL + i * slot} y={8} width={slot} height={plotH} fill="transparent" />
                  {d.analyses > 0 && (
                    <path d={`M${x} ${8 + plotH} V${8 + plotH - h + Math.min(4, h)} q0 -${Math.min(4, h)} ${Math.min(4, barW / 2)} -${Math.min(4, h)} H${x + barW - Math.min(4, barW / 2)} q${Math.min(4, barW / 2)} 0 ${Math.min(4, barW / 2)} ${Math.min(4, h)} V${8 + plotH} Z`}
                      className="transition-opacity duration-150 group-hover:opacity-80"
                      style={{ fill: isToday ? "var(--color-cyan)" : "var(--color-faint)" }} />
                  )}
                  {(i === 0 || i === s.days.length - 1 || i === Math.floor(s.days.length / 2)) && (
                    <text x={isToday ? x + barW : i === 0 ? x : x + barW / 2} y={H - 6} textAnchor={isToday ? "end" : i === 0 ? "start" : "middle"} fontSize="11" fontFamily="var(--font-geist-mono)" style={{ fill: "var(--color-faint)" }}>
                      {isToday ? "today" : d.day.slice(5)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-xs text-muted transition-colors hover:text-chalk">Show as a table</summary>
            <table className="mt-3 w-full text-left text-xs tabular-nums">
              <thead><tr className="text-faint"><th className="py-1 font-normal">Day</th><th className="py-1 text-right font-normal">Analysed</th><th className="py-1 text-right font-normal">Sign-ins</th><th className="py-1 text-right font-normal">New users</th></tr></thead>
              <tbody>{[...s.days].reverse().map((d) => (
                <tr key={d.day} className="border-t border-line text-muted"><td className="py-1 font-mono">{d.day}</td><td className="py-1 text-right">{d.analyses}</td><td className="py-1 text-right">{d.signIns}</td><td className="py-1 text-right">{d.newUsers}</td></tr>
              ))}</tbody>
            </table>
          </details>
        </section>

        <section className="rounded-xl border border-line bg-paper p-5">
          <h2 className="text-[15px] font-medium">Most analysed repos</h2>
          {s.topRepos.length ? (
            <ol className="mt-4 space-y-3">
              {s.topRepos.map((r) => (
                <li key={r.member}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <a href={`/r/${r.member}`} className="min-w-0 truncate font-mono text-[13px] text-chalk hover:underline">{r.member}</a>
                    <span className="shrink-0 text-xs tabular-nums text-faint">{n(r.score)}</span>
                  </div>
                  <div className="mt-1 h-1 rounded-full bg-paper-2">
                    <div className="h-1 rounded-full bg-faint" style={{ width: `${Math.max(4, (r.score / s.topRepos[0].score) * 100)}%` }} />
                  </div>
                </li>
              ))}
            </ol>
          ) : <p className="mt-4 text-sm text-muted">Nothing analysed yet</p>}
        </section>
      </div>

      <section className="mt-6 rounded-xl border border-line bg-paper p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[15px] font-medium">Problems on the server</h2>
          <p className="text-xs tabular-nums text-faint">{errors.today ? `${n(errors.today)} today` : "None today"}</p>
        </div>
        <p className="mt-1 text-xs text-faint">AI provider failures, timeouts and crashes. Visitor mistakes, like a misspelt repo, aren&apos;t counted</p>
        {errors.byKind.length > 0 && (
          <ul className="mt-4 flex flex-wrap gap-2">
            {errors.byKind.map((k) => <li key={k.name} className="rounded-md border border-line px-2 py-1 font-mono text-[12px] text-muted">{k.name} <span className="text-faint">{n(k.count)}</span></li>)}
          </ul>
        )}
        {errors.recent.length ? (
          <ol className="mt-4 divide-y divide-line">
            {errors.recent.map((e, i) => (
              <li key={i} className="grid gap-1 py-2 text-sm sm:grid-cols-[8.5rem_13rem_1fr] sm:gap-3">
                <time className="font-mono text-[12px] tabular-nums text-faint" dateTime={e.at}>{e.at.slice(5, 16).replace("T", " ")} UTC</time>
                <span className="font-mono text-[12px] text-muted">{e.where} · {e.code ?? e.status}</span>
                <span className="break-words text-muted">{e.message}</span>
              </li>
            ))}
          </ol>
        ) : <p className="mt-4 text-sm text-muted">Nothing has gone wrong yet</p>}
      </section>

      <p className="mt-6 text-xs leading-5 text-faint">
        People are counted approximately, once per day per connection, from a keyed hash that can&apos;t be turned back into an IP
        address. Signed-in users are counted by a keyed hash of their GitHub ID. Private repositories are counted but never named.
      </p>
    </div>
  );
}
