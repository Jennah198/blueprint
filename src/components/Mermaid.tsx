"use client";

import { useContext, useEffect, useId, useState } from "react";
import { Check, Code2, Copy, Workflow } from "lucide-react";
import { btnQuiet, RepoContext, TitleBlock } from "./ui";

/**
 * Renders Mermaid code. The code always comes from src/lib/diagrams.ts (cleaned labels), and Mermaid
 * runs in "strict" security mode, which sanitises the SVG and disables click handlers.
 */
let ready: Promise<typeof import("mermaid").default> | null = null;
function loadMermaid() {
  ready ??= import("mermaid").then((m) => {
    m.default.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: "base",
      fontFamily: "ui-sans-serif, system-ui, sans-serif",
      themeVariables: {
        background: "#07080d", primaryColor: "#11141c", primaryTextColor: "#eef0f5", primaryBorderColor: "#3d6c99",
        lineColor: "#62b6ff", secondaryColor: "#11141c", tertiaryColor: "#07080d", textColor: "#eef0f5",
        edgeLabelBackground: "#07080d", fontSize: "14px", actorBkg: "#11141c", actorBorder: "#62b6ff", actorTextColor: "#eef0f5",
        signalColor: "#a3a9b8", signalTextColor: "#eef0f5", noteBkgColor: "#1a1e28", noteTextColor: "#eef0f5",
        attributeBackgroundColorOdd: "#0b0d14", attributeBackgroundColorEven: "#11141c",
      },
      flowchart: { curve: "basis", padding: 12 },
      er: { layoutDirection: "LR" },
      sequence: { mirrorActors: false },
    });
    return m.default;
  });
  return ready;
}

export function Mermaid({ code, title, source = "code" }: { code: string; title: string; source?: "code" | "ai" }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const { owner, repo, sha } = useContext(RepoContext);
  const [svg, setSvg] = useState("");
  const [error, setError] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    loadMermaid()
      .then((m) => m.render(`m${id}${Math.random().toString(36).slice(2, 7)}`, code))
      .then(({ svg }) => { if (alive) { setSvg(svg); setError(false); } })
      .catch(() => alive && setError(true));
    return () => { alive = false; };
  }, [code, id]);

  return (
    <figure className="overflow-hidden rounded-xl border border-line bg-paper">
      <figcaption className="flex items-center justify-between gap-2 border-b border-line px-4 py-2">
        <span className="text-[13px] text-muted">{title}</span>
        <span className="flex gap-1">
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
          <div className="diagram overflow-x-auto px-4 pb-4 pt-6" role="img" aria-label={title} dangerouslySetInnerHTML={{ __html: svg }} />
        ) : (
          <div className="h-48 p-4 text-xs text-faint">Drawing</div>
        )}
        {!showCode && !error && owner && (
          <TitleBlock className="mx-3 mb-3 ml-auto w-fit max-w-full" rows={[
            ["Sheet", title.split(/[(·]/)[0].trim()],
            ["Of", `${owner}/${repo}`],
            ["Rev", sha.slice(0, 7)],
            ["Source", source === "code" ? "the code" : "AI, check the files"],
          ]} />
        )}
      </div>
    </figure>
  );
}
