import { TitleBlock } from "./ui";

/**
 * The home page's one visual: what Blueprint actually produces, drawn as a sheet. It shows the real
 * architecture of the first example repo (fastapi/full-stack-fastapi-template), not made-up boxes.
 */
const NODE = { w: 148, h: 52 };
type N = { id: string; x: number; y: number; title: string; sub: string; tone: string };
const NODES: N[] = [
  { id: "user", x: 268, y: 16, title: "Browser", sub: "the visitor", tone: "var(--color-muted)" },
  { id: "proxy", x: 268, y: 116, title: "Traefik", sub: "reverse proxy", tone: "var(--color-amber)" },
  { id: "web", x: 24, y: 216, title: "React + Vite", sub: "frontend/", tone: "var(--color-cyan)" },
  { id: "api", x: 268, y: 216, title: "FastAPI", sub: "backend/app/api", tone: "var(--color-cyan)" },
  { id: "mail", x: 512, y: 216, title: "SMTP", sub: "password emails", tone: "var(--color-amber)" },
  { id: "db", x: 268, y: 316, title: "PostgreSQL", sub: "SQLModel tables", tone: "var(--color-mint)" },
];
const EDGES: [string, string, string][] = [
  ["user", "proxy", "HTTPS"], ["proxy", "web", "/"], ["proxy", "api", "/api"], ["web", "api", "JSON + JWT"], ["api", "db", "SQL"], ["api", "mail", ""],
];

function centre(n: N) { return { x: n.x + NODE.w / 2, y: n.y + NODE.h / 2 }; }
function edgePath(a: N, b: N) {
  const A = centre(a), B = centre(b);
  if (a.y === b.y) { const [l, r] = A.x < B.x ? [a, b] : [b, a]; return { d: `M${l.x + NODE.w} ${A.y} H${r.x}`, mx: (l.x + NODE.w + r.x) / 2, my: A.y }; }
  if (a.x === b.x) { const [t, u] = A.y < B.y ? [a, b] : [b, a]; return { d: `M${A.x} ${t.y + NODE.h} V${u.y}`, mx: A.x, my: (t.y + NODE.h + u.y) / 2 }; }
  // elbow: leave sideways, turn down into the top of the target
  const sx = A.x < B.x ? a.x + NODE.w : a.x;
  return { d: `M${sx} ${A.y} H${B.x} V${b.y}`, mx: (sx + B.x) / 2, my: A.y };
}

export function HeroSheet() {
  const byId = Object.fromEntries(NODES.map((n) => [n.id, n]));
  return (
    <figure className="overflow-hidden rounded-2xl border border-line bg-paper shadow-[0_24px_64px_rgb(0_0_0/0.25)]">
      <figcaption className="flex items-center justify-between border-b border-line px-4 py-2.5 text-[13px]">
        <span className="text-muted">Architecture</span>
        <span className="hidden font-mono text-xs text-faint sm:inline">fastapi/full-stack-fastapi-template</span>
      </figcaption>
      <div className="sheet-grid m-2 flex flex-col rounded-xl border border-line bg-ink-deep">
        <svg viewBox="0 0 684 384" className="block h-auto w-full" role="img" aria-label="Architecture of fastapi/full-stack-fastapi-template: the browser reaches Traefik, which routes to the React frontend and the FastAPI backend; the backend uses PostgreSQL and sends email over SMTP.">
          <defs>
            <marker id="hs-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0 L8 4 L0 8 z" style={{ fill: "var(--color-cyan)" }} />
            </marker>
          </defs>
          {EDGES.map(([f, t, label]) => {
            const p = edgePath(byId[f], byId[t]);
            return (
              <g key={f + t}>
                <path d={p.d} fill="none" style={{ stroke: "var(--color-cyan)" }} strokeOpacity="0.7" strokeWidth="1.25" markerEnd="url(#hs-arrow)" />
                {label && (
                  <g>
                    <rect x={p.mx - label.length * 3.4 - 6} y={p.my - 9} width={label.length * 6.8 + 12} height="18" rx="4" style={{ fill: "var(--color-ink-deep)" }} />
                    <text x={p.mx} y={p.my + 4} textAnchor="middle" fontFamily="var(--font-geist-mono)" fontSize="11" style={{ fill: "var(--color-muted)" }}>{label}</text>
                  </g>
                )}
              </g>
            );
          })}
          {NODES.map((n) => (
            <g key={n.id}>
              <rect x={n.x} y={n.y} width={NODE.w} height={NODE.h} rx="8" strokeWidth="1.5" style={{ fill: "var(--color-paper)", stroke: n.tone }} />
              <text x={n.x + 14} y={n.y + 22} fontFamily="var(--font-geist-sans)" fontSize="14" fontWeight="500" style={{ fill: "var(--color-chalk)" }}>{n.title}</text>
              <text x={n.x + 14} y={n.y + 39} fontFamily="var(--font-geist-mono)" fontSize="11" style={{ fill: "var(--color-faint)" }}>{n.sub}</text>
            </g>
          ))}
        </svg>
        <TitleBlock className="mx-3 mb-3 ml-auto w-fit" rows={[
          ["Sheet", "Architecture"], ["Of", "full-stack-fastapi-template"], ["Source", "the code"],
        ]} />
      </div>
    </figure>
  );
}
