"use client";

import { useEffect, useId, useState } from "react";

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
        background: "#0b1b30", primaryColor: "#0f2440", primaryTextColor: "#e6f0fb", primaryBorderColor: "#2b5682",
        lineColor: "#5cc8ff", secondaryColor: "#0f2440", tertiaryColor: "#0b1b30", textColor: "#e6f0fb",
        edgeLabelBackground: "#0b1b30", fontSize: "14px", actorBkg: "#0f2440", actorBorder: "#5cc8ff", actorTextColor: "#e6f0fb",
        signalColor: "#93abc6", signalTextColor: "#e6f0fb", noteBkgColor: "#13324d", noteTextColor: "#e6f0fb",
        attributeBackgroundColorOdd: "#0b1b30", attributeBackgroundColorEven: "#0f2440",
      },
      flowchart: { curve: "basis", padding: 12 },
      er: { layoutDirection: "LR" },
      sequence: { mirrorActors: false },
    });
    return m.default;
  });
  return ready;
}

export function Mermaid({ code, title }: { code: string; title: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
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
    <figure className="rounded-xl border border-line bg-paper/70">
      <figcaption className="flex items-center justify-between gap-2 border-b border-line px-4 py-2">
        <span className="font-mono text-xs uppercase tracking-wider text-muted">{title}</span>
        <span className="flex gap-1">
          <button onClick={() => setShowCode((v) => !v)} className="rounded px-2 py-1 text-xs text-muted hover:bg-paper-2 hover:text-chalk">{showCode ? "Diagram" : "Mermaid code"}</button>
          <button onClick={() => navigator.clipboard.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}
            className="rounded px-2 py-1 text-xs text-muted hover:bg-paper-2 hover:text-chalk">{copied ? "Copied" : "Copy"}</button>
        </span>
      </figcaption>
      {showCode || error ? (
        <div>
          {error && <p className="px-4 pt-3 text-xs text-amber">This diagram couldn&apos;t be drawn; here is its code instead.</p>}
          <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-muted">{code}</pre>
        </div>
      ) : svg ? (
        // The SVG was produced by Mermaid in strict mode (DOMPurify-sanitised) from cleaned labels.
        <div className="diagram overflow-x-auto p-4" role="img" aria-label={title} dangerouslySetInnerHTML={{ __html: svg }} />
      ) : (
        <div className="h-40 animate-pulse p-4 text-xs text-faint">Drawing…</div>
      )}
    </figure>
  );
}
