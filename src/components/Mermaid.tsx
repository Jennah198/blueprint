"use client";

import { type CSSProperties, useContext, useEffect, useId, useState } from "react";
import { Check, Code2, Copy, Maximize2, Minimize2, Workflow } from "lucide-react";
import { useTheme } from "./Theme";
import { btnQuiet, RepoContext, TitleBlock } from "./ui";

/**
 * Renders Mermaid code. The code always comes from src/lib/diagrams.ts (cleaned labels), and Mermaid
 * runs in "strict" security mode, which sanitises the SVG and disables click handlers.
 */
let ready: Promise<typeof import("mermaid").default> | null = null;
const loadMermaid = () => (ready ??= import("mermaid").then((m) => m.default));

/** The current theme's colours, read from the CSS variables (all plain hex, which Mermaid can mix). */
function palette() {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(`--color-${name}`).trim();
  return {
    ink: v("ink"), deep: v("ink-deep"), paper: v("paper"), raised: v("paper-2"), chalk: v("chalk"), muted: v("muted"),
    faint: v("faint"), cyan: v("cyan"), mint: v("mint"), amber: v("amber"), violet: v("violet"), rose: v("rose"), mark: v("mark"),
  };
}

/**
 * The diagram code (src/lib/diagrams.ts) is written with the Ink colours, which is also what people copy.
 * For other themes, swap those known colours for the theme's own before drawing.
 */
function recolour(code: string, p: ReturnType<typeof palette>) {
  const map: Record<string, string> = {
    "#11141c": p.paper, "#eef0f5": p.chalk, "#a3a9b8": p.muted, "#62b6ff": p.cyan,
    "#a99bff": p.violet, "#4cc38a": p.mint, "#e8a64a": p.amber, "#d989c5": p.rose, "#ff7a1a": p.mark,
  };
  return code.replace(/#[0-9a-f]{6}\b/gi, (hex) => map[hex.toLowerCase()] ?? hex);
}

async function draw(id: string, code: string) {
  const m = await loadMermaid();
  const p = palette();
  m.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: "base",
    fontFamily: "var(--font-plex-sans), ui-sans-serif, system-ui, sans-serif",
    themeVariables: {
      background: p.deep, primaryColor: p.paper, primaryTextColor: p.chalk, primaryBorderColor: p.faint,
      lineColor: p.cyan, secondaryColor: p.paper, tertiaryColor: p.deep, textColor: p.chalk,
      edgeLabelBackground: p.deep, fontSize: "14px", actorBkg: p.paper, actorBorder: p.cyan, actorTextColor: p.chalk,
      signalColor: p.muted, signalTextColor: p.chalk, noteBkgColor: p.raised, noteTextColor: p.chalk,
      attributeBackgroundColorOdd: p.ink, attributeBackgroundColorEven: p.paper,
    },
    flowchart: { curve: "basis", padding: 12 },
    er: { layoutDirection: "LR" },
    sequence: { mirrorActors: false },
  });
  return m.render(id, recolour(code, p));
}

export function Mermaid({ code, title, source = "code", rev }: { code: string; title: string; source?: "code" | "ai"; /** the commit it shows, when that isn't the current one */ rev?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const { owner, repo, sha } = useContext(RepoContext);
  const { resolved } = useTheme(); // redraw when the theme changes
  const [svg, setSvg] = useState("");
  const [error, setError] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [chosen, setChosen] = useState<boolean | null>(null);
  // a wide diagram (a big schema) is shrunk to fit; offer it at its real size, scrolled sideways
  const width = Number(svg.match(/viewBox="[\d.-]+ [\d.-]+ ([\d.]+)/)?.[1] ?? 0);
  const phone = width > 0 && window.innerWidth < 640; // only known once a diagram is drawn, in the browser
  const wide = width > (phone ? 480 : 1150);
  const actual = wide && (chosen ?? phone); // shrunk to a phone's width the labels can't be read

  useEffect(() => {
    let alive = true;
    draw(`m${id}${Math.random().toString(36).slice(2, 7)}`, code)
      .then(({ svg }) => { if (alive) { setSvg(svg); setError(false); } })
      .catch(() => alive && setError(true));
    return () => { alive = false; };
  }, [code, id, resolved]);

  return (
    <figure className="overflow-hidden rounded-xl border border-line bg-paper">
      <figcaption className="flex items-center justify-between gap-2 border-b border-line px-4 py-2">
        <span className="text-[13px] text-muted">{title}</span>
        <span className="flex gap-1">
          {wide && !showCode && !error && (
            <button onClick={() => setChosen(!actual)} className={btnQuiet} aria-pressed={actual} title={actual ? "Fit the diagram to the page" : "Show the diagram at its real size and scroll sideways"}>
              {actual ? <Minimize2 size={14} strokeWidth={1.5} aria-hidden /> : <Maximize2 size={14} strokeWidth={1.5} aria-hidden />}
              {actual ? "Fit" : "Actual size"}
            </button>
          )}
          <button onClick={() => setShowCode((v) => !v)} className={btnQuiet}>
            {showCode ? <Workflow size={14} strokeWidth={1.5} aria-hidden /> : <Code2 size={14} strokeWidth={1.5} aria-hidden />}
            {showCode ? "Diagram" : "Mermaid"}
          </button>
          <button onClick={() => navigator.clipboard.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })} className={btnQuiet}>
            {copied ? <Check size={14} strokeWidth={1.5} aria-hidden /> : <Copy size={14} strokeWidth={1.5} aria-hidden />}
            {copied ? "Copied" : "Copy"}
          </button>
        </span>
      </figcaption>
      <div className="sheet-grid m-2 flex flex-col rounded-lg border border-line bg-ink-deep">
        {showCode || error ? (
          <div>
            {error && <p className="px-4 pt-3 text-xs text-amber">This diagram couldn&apos;t be drawn, so here is its code instead</p>}
            <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-muted">{code}</pre>
          </div>
        ) : svg ? (
          // The SVG was produced by Mermaid in strict mode (DOMPurify-sanitised) from cleaned labels.
          <div className={`diagram overflow-x-auto px-4 pb-4 pt-6${actual ? " diagram-actual" : ""}`} style={actual ? { "--diagram-w": `${width}px` } as CSSProperties : undefined} role="img" aria-label={title} dangerouslySetInnerHTML={{ __html: svg }} />
        ) : (
          <div className="h-48 p-4 text-xs text-faint">Drawing</div>
        )}
        {!showCode && !error && owner && (
          <TitleBlock className="mx-3 mb-3 ml-auto w-fit max-w-full" rows={[
            ["Sheet", title.split(/[(·]/)[0].trim()],
            ["Of", `${owner}/${repo}`],
            ["Rev", (rev ?? sha).slice(0, 7)],
            ["Source", source === "code" ? "the code" : "AI, check the files"],
          ]} />
        )}
      </div>
    </figure>
  );
}
