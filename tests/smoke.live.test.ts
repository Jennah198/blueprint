import { test } from "vitest";
import { fetchSnapshot } from "@/lib/github";
import { buildFacts } from "@/lib/analyze";
import { flowchart, erDiagram } from "@/lib/diagrams";

const repos = (process.env.REPOS ?? "EricJujianZou/rederive").split(",");
for (const r of repos) {
  test(`analyze ${r}`, async () => {
    const [o, n] = r.split("/");
    const t = Date.now();
    const s = await fetchSnapshot(o, n);
    const f = buildFacts(s);
    console.log(JSON.stringify({
      repo: r, ms: Date.now() - t, files: f.totals, langs: f.languages,
      stack: f.stack.map((x) => `${x.name} [${x.category}]`),
      routes: f.routes.slice(0, 15).map((x) => `${x.method} ${x.path} (${x.file})`),
      entities: f.dataModel.entities.map((e) => `${e.name}(${e.fields.length})`), relations: f.dataModel.relations.length,
      env: f.env.map((e) => e.name + (e.secret ? "*" : "")),
      security: f.security.findings.map((x) => `${x.severity}: ${x.title} ${x.file ?? ""}`), good: f.security.good.map((g) => g.title),
      arch: f.architecture, dirs: f.dirs.slice(0, 8), keyFiles: f.keyFiles.slice(0, 8),
    }, null, 1));
    console.log(flowchart(f.architecture.nodes, f.architecture.edges));
    if (f.dataModel.entities.length) console.log(erDiagram(f.dataModel.entities, f.dataModel.relations).slice(0, 800));
  });
}
