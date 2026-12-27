import { tileDataUri } from "./brand";
import type { RepoCard } from "./server/card";

/** Link-preview drawings (1200×630), rendered by next/og. Inline styles only; every box is flex. */
export const OG_SIZE = { width: 1200, height: 630 };

// Drafting paper, so a shared link looks like the site
const C = { ink: "#f3efe6", paper: "#fbf9f4", line: "rgba(48,40,26,0.16)", chalk: "#1d1b17", muted: "#514b42", faint: "#6b6458", cyan: "#1e4f8c" };
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", background: C.ink, padding: 28, fontFamily: "sans-serif" }}>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", border: `1px solid ${C.line}`, borderRadius: 16, padding: "40px 48px", position: "relative",
        backgroundImage: `linear-gradient(${C.line} 1px, transparent 1px), linear-gradient(90deg, ${C.line} 1px, transparent 1px)`, backgroundSize: "48px 48px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: C.muted, fontSize: 24 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, color: C.chalk }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={tileDataUri(34, 9)} width={34} height={34} alt="" />
            Blueprint
          </div>
          <div style={{ display: "flex", fontSize: 20, color: C.faint }}>made by nezira.work</div>
        </div>
        {children}
      </div>
    </div>
  );
}

function Flow({ labels }: { labels: string[] }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
      {labels.flatMap((l, i) => [
        ...(i ? [<div key={`a${i}`} style={{ display: "flex", color: C.cyan, fontSize: 26 }}>→</div>] : []),
        <div key={l + i} style={{ display: "flex", border: `2px solid ${C.cyan}`, borderRadius: 10, padding: "10px 16px", color: C.chalk, fontSize: 21, background: C.paper }}>{cut(l, 20)}</div>,
      ])}
    </div>
  );
}

function TitleBlock({ rows }: { rows: [string, string][] }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", border: `1px solid ${C.line}`, borderRadius: 8, background: C.paper }}>
      {rows.map(([k, v], i) => (
        <div key={k} style={{ display: "flex", borderTop: i ? `1px solid ${C.line}` : "none", fontSize: 18 }}>
          <div style={{ display: "flex", width: 84, padding: "6px 12px", color: C.faint, borderRight: `1px solid ${C.line}` }}>{k}</div>
          <div style={{ display: "flex", width: 104, padding: "6px 12px", color: C.chalk }}>{v}</div>
        </div>
      ))}
    </div>
  );
}

export function RepoOg({ owner, repo, card }: { owner: string; repo: string; card: RepoCard | null }) {
  // keep the drawing to what fits beside the title block
  const flow = card ? (card.flow.slice(0, 4).join("").length > 44 ? card.flow.slice(0, 3) : card.flow.slice(0, 4)) : [];
  return (
    <Frame>
      <div style={{ display: "flex", flexDirection: "column", marginTop: 36 }}>
        <div style={{ display: "flex", color: C.faint, fontSize: 28 }}>{cut(owner, 40)} /</div>
        <div style={{ display: "flex", color: C.chalk, fontSize: repo.length > 24 ? 58 : 68, fontWeight: 500, letterSpacing: -1 }}>{cut(repo, 34)}</div>
        <div style={{ display: "flex", color: C.muted, fontSize: 25, marginTop: 10, maxWidth: 900, lineHeight: 1.35 }}>
          {card?.description ? cut(card.description, 105) : "How it's built: stack, architecture, data model, security and design decisions."}
        </div>
      </div>
      {card && card.stack.length > 0 && (
        <div style={{ display: "flex", gap: 10, marginTop: 22 }}>
          {card.stack.slice(0, 5).map((s) => <div key={s} style={{ display: "flex", border: `1px solid ${C.line}`, borderRadius: 8, padding: "5px 13px", color: C.muted, fontSize: 19 }}>{cut(s, 20)}</div>)}
        </div>
      )}
      <div style={{ display: "flex", marginTop: "auto", alignItems: "flex-end", justifyContent: "space-between" }}>
        {flow.length > 1 ? <Flow labels={flow} /> : <div style={{ display: "flex" }} />}
        {card && <TitleBlock rows={[["Stars", card.stars.toLocaleString("en-US")], ["Routes", String(card.routes)], ["Rev", card.sha.slice(0, 7)]]} />}
      </div>
    </Frame>
  );
}

export function HomeOg() {
  return (
    <Frame>
      <div style={{ display: "flex", flexDirection: "column", marginTop: 70 }}>
        <div style={{ display: "flex", color: C.chalk, fontSize: 62, fontWeight: 500, letterSpacing: -1, maxWidth: 1040, lineHeight: 1.1 }}>See how any GitHub project is built</div>
        <div style={{ display: "flex", color: C.muted, fontSize: 28, marginTop: 20, maxWidth: 820, lineHeight: 1.35 }}>
          Stack, architecture, schema, security and design decisions, read from the code and checked against it.
        </div>
      </div>
      <div style={{ display: "flex", marginTop: "auto" }}><Flow labels={["User", "React app", "FastAPI", "PostgreSQL"]} /></div>
    </Frame>
  );
}
