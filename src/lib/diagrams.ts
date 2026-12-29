/**
 * Turns structured data into Mermaid diagram code.
 *
 * We never ask the AI to write Mermaid itself: it returns plain data (nodes, edges, steps), and this
 * file builds the diagram. That keeps diagrams valid, and it means text from a repository can't
 * smuggle diagram directives or markup into the page: every label passes through clean().
 */

export type DNode = { id: string; label: string; kind?: string };
export type DEdge = { from: string; to: string; label?: string };
export type DEntity = { name: string; fields: { name: string; type: string; pk?: boolean; fk?: string | boolean; unique?: boolean }[] };
export type DRelation = { from: string; to: string; label?: string; cardinality?: string };
export type DStep = { from: string; to: string; message: string };

/** Keep letters (any script), digits, spaces and a few harmless symbols. */
export function clean(text: string, max = 60): string {
  return String(text ?? "")
    .replace(/[^\p{L}\p{N} .,()/+&@'_-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max) || "?";
}

const word = (text: string, max = 40) => {
  const w = String(text ?? "").replace(/[^\p{L}\p{N}_]/gu, "_").replace(/_+$/g, "").slice(0, max) || "x";
  return /^\p{N}/u.test(w) ? "_" + w : w;
};

const KIND_CLASS: Record<string, string> = {
  user: "user", client: "client", server: "server", bot: "server", program: "server", worker: "worker", queue: "worker",
  database: "data", cache: "data", storage: "data", external: "ext", ai: "ai",
};

const CLASS_DEFS = [
  "classDef user fill:#11141c,stroke:#a3a9b8,stroke-width:1.5px,color:#eef0f5",
  "classDef client fill:#11141c,stroke:#62b6ff,stroke-width:1.5px,color:#eef0f5",
  "classDef server fill:#11141c,stroke:#62b6ff,stroke-width:1.5px,color:#eef0f5",
  "classDef worker fill:#11141c,stroke:#a99bff,stroke-width:1.5px,color:#eef0f5",
  "classDef data fill:#11141c,stroke:#4cc38a,stroke-width:1.5px,color:#eef0f5",
  "classDef ext fill:#11141c,stroke:#e8a64a,stroke-width:1.5px,color:#eef0f5",
  "classDef ai fill:#11141c,stroke:#d989c5,stroke-width:1.5px,color:#eef0f5",
];

export function flowchart(nodes: DNode[], edges: DEdge[], direction: "LR" | "TD" = "LR", mark: string[] = []): string {
  const idMap = new Map<string, string>();
  nodes.slice(0, 24).forEach((n, i) => idMap.set(n.id, `n${i}`));
  const lines = [`flowchart ${direction}`];
  for (const n of nodes.slice(0, 24)) {
    const id = idMap.get(n.id)!;
    const shape = n.kind === "database" || n.kind === "cache" ? [`[("`, `")]`] : n.kind === "user" ? [`(["`, `"])`] : [`["`, `"]`];
    lines.push(`  ${id}${shape[0]}${clean(n.label)}${shape[1]}:::${KIND_CLASS[n.kind ?? ""] ?? "server"}`);
  }
  for (const e of edges.slice(0, 40)) {
    const a = idMap.get(e.from), b = idMap.get(e.to);
    if (!a || !b) continue;
    lines.push(e.label ? `  ${a} -->|"${clean(e.label, 40)}"| ${b}` : `  ${a} --> ${b}`);
  }
  const marked = mark.map((id) => idMap.get(id)).filter(Boolean);
  if (marked.length) lines.push(`  class ${marked.join(",")} fresh`);
  return [...lines, ...CLASS_DEFS.map((c) => "  " + c), ...(marked.length ? ["  classDef fresh stroke:#ff7a1a,stroke-width:3px"] : [])].join("\n");
}

const CARD: Record<string, string> = {
  "one-to-one": "||--||", "one-to-many": "||--o{", "many-to-one": "}o--||", "many-to-many": "}o--o{",
};

/** How many tables an ER diagram draws; a bigger schema shows its most connected tables. */
export const ER_MAX = 24;

/** The tables a diagram draws: all of them when they fit, otherwise the ones with the most relations. */
export function erPick(entities: DEntity[], relations: DRelation[]): DEntity[] {
  if (entities.length <= ER_MAX) return entities;
  const deg = new Map<string, number>();
  for (const r of relations) for (const n of [r.from, r.to]) deg.set(n.toLowerCase(), (deg.get(n.toLowerCase()) ?? 0) + 1);
  return entities.map((e, i) => ({ e, i, d: deg.get(e.name.toLowerCase()) ?? 0 }))
    .sort((a, b) => b.d - a.d || a.i - b.i).slice(0, ER_MAX).sort((a, b) => a.i - b.i).map((x) => x.e);
}

export function erDiagram(entities: DEntity[], relations: DRelation[]): string {
  const picked = erPick(entities, relations);
  const names = new Map<string, string>();
  for (const e of picked) names.set(e.name.toLowerCase(), word(e.name));
  const lines = ["erDiagram"];
  for (const e of picked) {
    lines.push(`  ${word(e.name)} {`);
    for (const f of e.fields.slice(0, 14)) {
      const keys = [f.pk ? "PK" : "", f.fk ? "FK" : "", f.unique && !f.pk ? "UK" : ""].filter(Boolean).join(", ");
      lines.push(`    ${word(f.type, 24)} ${word(f.name, 32)}${keys ? " " + keys : ""}`);
    }
    if (e.fields.length > 14) lines.push(`    more ${word(`${e.fields.length - 14}_fields`)}`);
    lines.push("  }");
  }
  // only relations between drawn tables, or a big schema would pull every table back in
  const drawn = entities.length > ER_MAX ? relations.filter((r) => names.has(r.from.toLowerCase()) && names.has(r.to.toLowerCase())) : relations;
  for (const r of drawn.slice(0, 80)) {
    const a = names.get(r.from.toLowerCase()) ?? word(r.from);
    const b = names.get(r.to.toLowerCase()) ?? word(r.to);
    lines.push(`  ${a} ${CARD[r.cardinality ?? ""] ?? "}o--||"} ${b} : "${clean(r.label ?? "relates", 30).replace(/"/g, "'")}"`);
  }
  return lines.join("\n");
}

export function sequence(participants: string[], steps: DStep[]): string {
  const ids = new Map<string, string>();
  const lines = ["sequenceDiagram", "  autonumber"];
  const ensure = (name: string) => {
    const key = name.toLowerCase();
    if (!ids.has(key) && ids.size < 10) {
      ids.set(key, `p${ids.size}`);
      lines.push(`  participant p${ids.size - 1} as ${clean(name, 40)}`);
    }
    return ids.get(key);
  };
  participants.forEach(ensure);
  for (const s of steps.slice(0, 24)) {
    const a = ensure(s.from), b = ensure(s.to);
    if (!a || !b) continue;
    lines.push(`  ${a}->>${b}: ${clean(s.message, 80)}`);
  }
  return lines.join("\n");
}
