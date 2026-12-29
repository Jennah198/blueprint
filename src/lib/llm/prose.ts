import type { Facts } from "../analyze";
import { CATALOG } from "../analyze/catalog";
import { evolutionDigest, type Evolution } from "../analyze/evolution";
import { routeKey } from "./route-key";

/**
 * Checks what an AI answer says in ordinary sentences.
 *
 * Lists (routes, tables, risks) are matched item by item in verify.ts, but a made-up claim is just as harmful in
 * the middle of a paragraph: "sessions are kept in Redis" in a project without Redis. So each sentence is
 * searched for things that can be looked up: technologies, code names, routes, counts, and "there is no X".
 * A sentence with one that isn't true of this repository is taken out, and the reader is told.
 *
 * What this can't judge is an explanation that names only real things but reasons about them wrongly.
 * That's why answers stay labelled as AI-written and link to the files.
 */

/** Technology names people write, and other spellings that prove one is really there. */
const EXTRA: [string, string[]][] = [
  ["Kubernetes", ["k8s", "helm"]], ["Elasticsearch", ["elastic", "opensearch"]], ["MariaDB", []], ["Memcached", ["memcache", "dalli"]], ["DynamoDB", ["dynamo"]],
  ["Cassandra", []], ["Terraform", ["tf"]], ["Nginx", []], ["Traefik", []], ["Celery", []], ["Sidekiq", []], ["BullMQ", ["bull"]], ["Vercel", []], ["Heroku", ["procfile"]], ["Netlify", []],
  ["AWS", ["amazon", "amazonaws", "s3"]], ["Azure", []], ["Google Cloud", ["gcloud", "gcp", "googleapis"]], ["Cloudflare", ["wrangler"]], ["Auth0", []], ["Okta", []], ["Webpack", []], ["Babel", []],
  ["Docker", ["dockerfile", "compose"]], ["Jenkins", ["jenkinsfile"]], ["jQuery", []], ["MobX", []], ["Vuex", []], ["Pinia", []], ["ClickHouse", []], ["Snowflake", []], ["BigQuery", []], ["PlanetScale", []], ["Neon", ["neondatabase"]],
  ["JWT", ["jsonwebtoken", "jose", "pyjwt", "jwts"]], ["OAuth", ["oauth2", "nextauth", "omniauth"]], ["WebSockets", ["websocket", "ws", "socket", "actioncable"]], ["PayPal", []], ["SendGrid", []], ["Mailgun", []], ["LaunchDarkly", []], ["Datadog", []], ["Prometheus", []], ["Grafana", []],
];
const SPELLINGS: Record<string, string[]> = {
  "PostgreSQL": ["postgres", "pg", "psql", "psycopg", "postgrex"], "MongoDB": ["mongo", "mongoose"], "Next.js": ["next"], "Tailwind CSS": ["tailwind", "tailwindcss"], "Auth.js": ["nextauth", "next-auth"], "NextAuth": ["next-auth", "authjs"],
  "Ruby on Rails": ["rails"], "Spring Boot": ["springframework", "springboot"], "ASP.NET Core": ["aspnetcore", "aspnet"], "Entity Framework Core": ["entityframeworkcore"], "SQLite": ["sqlite3"], "Socket.IO": ["socketio", "socket"], "MySQL": ["mysql2", "mysqli", "mariadb"],
  "Django REST Framework": ["rest_framework", "djangorestframework"], "React Router": ["react-router"], "GraphQL": ["gql", "apollo", "absinthe"], "RabbitMQ": ["amqp", "amqplib"], "S3": ["aws"], "Radix UI": ["radix"], "TanStack Query": ["react-query", "tanstack"], "Drizzle ORM": ["drizzle"], "OpenAI API": ["openai"], "Groq API": ["groq"], "Playwright Test": ["playwright"], "SvelteKit": ["svelte"], "Redux": ["reduxjs"], "Hibernate": ["jpa"],
};
/** Catalog entries that are descriptions or everyday words, not names to look up. */
const NOT_NAMES = /^(Provider|Bloc|Motion|Emotion|Echo|Fiber|Chi|Bootstrap|Keras|NumPy|.*(library|limiting|hashing|middleware|database|queue|sending|bot|client|automation|scraping).*)$/;

type Tech = { name: string; re: RegExp; proofs: string[][] };
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const TECH: Tech[] = [...new Map([
  ...CATALOG.flatMap((c) => c.name.replace(/\s*\([^)]*\)/g, "").split(" / ").map((n): [string, string[]] => [n.trim(), [...(SPELLINGS[n.trim()] ?? []), ...Object.values(c.match).flat().filter((x): x is string => !!x)]])),
  ...EXTRA,
].filter(([n]) => !NOT_NAMES.test(n))).entries()].map(([name, also]) => ({
  name, re: new RegExp(`(?<![\\w@/.-])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\.js$/, "(?:\\.js)?")}(?![\\w-]|\\.\\w)`),
  proofs: [words(name.replace(/\.js$/, "")), [name.toLowerCase().replace(/[^a-z0-9]/g, "")], ...also.map(words)].filter((p) => p.length),
}));

/** Words that turn a sentence into advice, comparison or a "what if": naming something absent is fine there. */
const HYPOTHETICAL = /\b(could|would|might|should|may want|if (you|the|this|it|we|traffic|they)|consider|instead of|rather than|unlike|compared (to|with)|versus|vs|alternatives?|alternatively|e\.g|for example|for instance|such as|as opposed to|similar to|in the future|later on|at scale|to scale|next step|trade-?offs?|popular|commonly|typically|usually|often|in general)\b/i;
/** Close before a name, these say it's absent or compared: "no Redis", "simpler than Redux". */
const BEFORE = /(?:n't|\b(?:no|not|without|never|lacks?|lacking|missing|absent|than|over|like|other|adding|introducing|replac\w+|drop\w*|remov\w+|avoid\w*|skip\w*|neither|nor|from|away))\b[^.;:]{0,45}$/i;
const COMMON = new Set(("iphone ipad ios ebay macos localhost github gitlab javascript typescript html css json yaml http https url uri api sdk sql crud null true false undefined none nil void async await boolean bool string number int float date object array promise "
  + "get post put patch delete head options authorization bearer cookie origin host content-type application/json text/html npm npx pnpm yarn bun pip git node python bash curl main master head readme license env id ids uuid utf-8 stdout stdin main() e2e i18n a11y k8s ci/cd").split(" "));
const COMMANDS = /^(npm|npx|pnpm|yarn|bun|git|docker|pip|python3?|node|go|cargo|make|curl|cd|mix|bundle|rails|php|composer|mvn|gradle|dotnet|uv|poetry|alembic|prisma)\b/;
const NUMBER_WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, twenty: 20 };

/** A file named without its folder: "compose.yml", "main.py". Paths with folders are handled in verify.ts. */
const FILE_NAME = /(?<![\w/.@*<>{}[\]-])([\w-][\w.-]*\.(?:py|tsx?|jsx?|mjs|cjs|go|rb|php|java|kt|rs|vue|svelte|prisma|sql|ya?ml|toml|json|md|html|s?css|sh))(?![\w/(-]|\.\w)/g;
/** "request.json" and "db.sql" are code, not files. */
const OBJECT = /^(req|res|request|response|resp|reply|ctx|context|c|r|db|self|this|data|body|event|app|router|z)\./;
const fileNames = (text: string) => [...text.matchAll(FILE_NAME)].map((m) => m[1]).filter((n) => !OBJECT.test(n));

export type Known = { /** File names that exist or are mentioned in the code; null when that can't be known. */ fileNames: Set<string> | null; has: (word: string) => boolean; pieces: Set<string>; techs: Set<string>; facts: Facts; routes: Set<string>; partial: boolean };

/** Everything that is really in the repository, as words that can be looked up. */
export function known(facts: Facts, files: Record<string, string>, evolution?: Evolution, extra = ""): Known {
  const whole = new Set<string>(), pieces = new Set<string>();
  const add = (text: string) => {
    for (const [w] of text.matchAll(/[A-Za-z_$][\w$]*(?:-[\w$]+)*|\d\w+/g)) {
      const low = w.toLowerCase();
      if (whole.has(low)) continue;
      whole.add(low);
      for (const p of w.split(/[-_$]+|(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/)) if (p.length > 1) pieces.add(p.toLowerCase());
      for (const p of low.split("-")) whole.add(p);
    }
  };
  for (const text of Object.values(files)) add(text);
  const r = facts.repo;
  add([facts.tree.join("\n"), r.fullName, r.description ?? "", r.topics.join(" "), extra, evolution ? evolutionDigest(evolution) : "",
    ...facts.manifests.flatMap((m) => [m.name ?? "", ...m.deps, ...m.devDeps, ...Object.keys(m.scripts)]), ...facts.env.map((e) => e.name),
    ...facts.compose.flatMap((c) => [c.name, c.image ?? ""]), ...facts.commits.map((c) => c.message), ...facts.routes.map((x) => x.path),
    ...facts.languages.map((l) => l.name), ...facts.dataModel.entities.flatMap((e) => [e.name, e.table ?? "", ...e.fields.flatMap((x) => [x.name, x.type])])].join("\n"));
  // a history may rightly name files that are long gone, and a cut-off tree can't prove a file is missing
  const named = evolution || facts.totals.truncated ? null : new Set([...facts.tree.map((p) => p.slice(p.lastIndexOf("/") + 1)),
    ...[...Object.values(files), extra, facts.readme, ...facts.commits.map((c) => c.message), ...facts.manifests.flatMap((m) => Object.values(m.scripts))].flatMap(fileNames)].map((n) => n.toLowerCase()));
  const techs = new Set(facts.stack.flatMap((s) => s.name.replace(/\s*\([^)]*\)/g, "").split(" / ").map((x) => x.trim())));
  const routes = new Set(facts.routes.flatMap((x) => [routeKey(x.method, x.path), ...(x.declared ? [routeKey(x.method, x.declared)] : [])]));
  return { fileNames: named, has: (w) => whole.has(w.toLowerCase()), pieces, techs, facts, routes, partial: facts.totals.readFiles < facts.totals.files };
}

const techThere = (t: Tech, k: Known) => k.techs.has(t.name) || t.proofs.some((p) => p.every((w) => k.has(w) || k.pieces.has(w)));

/** What the sentence claims that isn't true of the repository, or null. `claims` counts what was looked up. */
export function falseClaim(sentence: string, k: Known, opts: { newNames?: boolean; notYet?: Set<string> } = {}): { claims: number; problem: string | null } {
  let claims = 0;
  const loose = HYPOTHETICAL.test(sentence) || /\?\s*$/.test(sentence);
  if (sentence.includes("(not found in the repo)")) return { claims: 1, problem: "points to a file that doesn't exist" };
  const plain = sentence.replace(/https?:\/\/\S+/g, " ");

  for (const t of TECH) {
    const m = t.re.exec(plain);
    if (!m) continue;
    claims++;
    if (loose || BEFORE.test(plain.slice(0, m.index))) continue;
    if (!techThere(t, k)) return { claims, problem: `names ${t.name}, which isn't in this project` };
    if (opts.notYet?.has(t.name)) return { claims, problem: `puts ${t.name} in a stage before it was added` };
  }

  if (!opts.newNames && !loose) {
    const names = new Set<string>();
    for (const [, code] of plain.matchAll(/`([^`\n]+)`/g)) if (!COMMANDS.test(code) && code.length < 80 && !/[…*]|\.\.\./.test(code)) names.add(code);
    // code names written without backticks: camelCase, snake_case and calls()
    for (const [w] of plain.replace(/`[^`\n]+`/g, " ").matchAll(/(?<![\w./@-])(?:[a-z]+(?:[A-Z][a-z0-9]+)+|[A-Za-z]+_\w+|[A-Za-z]\w{2,}(?=\(\)))(?![\w/-])/g)) names.add(w);
    for (const name of names) {
      const parts = (name.match(/[A-Za-z_$][\w$]*/g) ?? []).filter((p) => p.length > 2 && !COMMON.has(p.toLowerCase()));
      if (!parts.length || COMMON.has(name.toLowerCase())) continue;
      claims++;
      const bad = parts.find((p) => !k.has(p) && !k.pieces.has(p.toLowerCase()));
      const at = plain.indexOf(name);
      if (bad && !BEFORE.test(plain.slice(0, at).replace(/`$/, ""))) return { claims, problem: `names "${name}", which isn't in the code Blueprint read` };
    }
  }

  if (k.fileNames && !opts.newNames && !loose) for (const m of plain.matchAll(FILE_NAME)) {
    const name = m[1], stem = name.replace(/\.js$/, "");
    if (OBJECT.test(name) || (stem !== name && (/^[A-Z]/.test(stem) || k.has(stem)))) continue; // "Chart.js" is a library
    claims++;
    if (!k.fileNames.has(name.toLowerCase()) && !BEFORE.test(plain.slice(0, m.index).replace(/`$/, ""))) return { claims, problem: `names the file ${name}, which isn't in the repository` };
  }

  if (k.routes.size && !loose) for (const [, method, path] of plain.matchAll(/\b(GET|POST|PUT|PATCH|DELETE) `?(\/[\w/:{}[\]<>.-]*)/g)) {
    claims++;
    const want = routeKey(method, path.replace(/[.,]+$/, "")), wanted = want.slice(want.indexOf(" ") + 1);
    const real = [...k.routes].some((r) => {
      const [m, p] = [r.slice(0, r.indexOf(" ")), r.slice(r.indexOf(" ") + 1)];
      return (m === method || !/^(GET|POST|PUT|PATCH|DELETE)$/.test(m)) && (p === wanted || (p !== "/" && wanted.endsWith(p)) || (wanted !== "/" && p.endsWith(wanted)));
    });
    // in a big repo not every route file was read; the path's own words must at least be in the code
    if (!real && !(k.partial && words(path).every((w) => k.has(w) || k.pieces.has(w)))) return { claims, problem: `names the route ${method} ${path}, which wasn't found` };
  }

  const f = k.facts;
  if (!k.partial) for (const [, n, what] of plain.matchAll(/\b(\d+|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty) (?:[\w-]+ )?(tables|entities|endpoints|API routes)\b/gi)) {
    const total = /tables|entities/i.test(what) ? f.dataModel.entities.length : f.routes.filter((r) => r.kind === "api").length;
    const said = NUMBER_WORDS[n.toLowerCase()] ?? Number(n);
    if (!total) continue;
    claims++;
    if (said > total) return { claims, problem: `says ${n} ${what}, but there are ${total}` };
  }

  // "there are no tests" when there are
  const absent = /\b(?:there (?:is|are) no|has no|have no|lacks(?: any)?|does(?:n't| not) (?:have|include)(?: any)?|no) ((?:automated |unit |user )?(?:tests?|test suite|authentication|CI|continuous integration|Docker(?:file)?|migrations))\b(?! (?:for|that|which|cover|around|of|on|in|is|are|to|between|against|check|at)\b)/i.exec(plain);
  if (absent) {
    claims++;
    const what = absent[1].toLowerCase();
    const proof = /test/.test(what) ? f.tree.find((p) => /[._-](test|spec)\.\w+$|_test\.go$|(^|\/)test_\w+\.py$|(^|\/)(__tests__|spec)\/.+\.\w+$/.test(p))
      : /auth/.test(what) ? f.stack.find((s) => ["nextauth", "clerk", "jwt", "passport", "spring-security"].includes(s.id))?.name
      : /ci|cont/.test(what) ? f.tree.find((p) => /^\.github\/workflows\/|^\.gitlab-ci\.yml$|^\.circleci\//.test(p))
      : /docker/.test(what) ? f.tree.find((p) => /(^|\/)Dockerfile$/.test(p))
      : f.tree.find((p) => /(^|\/)(migrations?|migrate|alembic)\/.+\.\w+$/.test(p));
    if (proof) return { claims, problem: `says there's no ${what}, but there is (${proof})` };
  }
  return { claims, problem: null };
}

/** Splits a line of prose into sentences, leaving "e.g. x" and "main.py is" alone. */
export const sentences = (line: string) => line.split(/(?<=[.!?]["')*]*)(?<!\b(?:e\.g|i\.e|etc|vs|approx)\.)\s+(?=[A-Z`"'*[(\d])/);

export type Tally = { checked: number; removed: number; notes: string[] };

/** Takes the false sentences out of a text. Code blocks are left alone (they're checked on their own). */
export function cleanProse(text: string, k: Known, tally: Tally, opts: Parameters<typeof falseClaim>[2] = {}): string {
  const out: string[] = [];
  let fence = false;
  for (const line of text.split("\n")) {
    if (/^\s*```/.test(line)) { fence = !fence; out.push(line); continue; }
    if (fence || !line.trim()) { out.push(line); continue; }
    const kept = sentences(line).filter((s) => {
      const { claims, problem } = falseClaim(s, k, opts);
      if (claims) tally.checked++;
      if (problem) { tally.removed++; tally.notes.push(`A sentence was removed: it ${problem}`); }
      return !problem;
    });
    const joined = kept.join(" ");
    if (joined && !/^\s*(?:[-*]|\d+\.)?\s*$/.test(joined)) out.push(joined);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Checked elsewhere, or not a claim about the project (alternatives, questions). */
const SKIP = new Set(["file", "files", "where", "evidence", "id", "sha", "method", "path", "route", "from", "to", "kind", "confidence", "severity", "topic", "level", "alternatives", "question", "followUp", "cardinality", "label", "participants", "fields", "stage", "tech", "sources"]);
/** Advice: it may name things to add. */
const ADVICE = new Set(["extend", "fix", "tradeoff", "tradeoffs", "lessons"]);
const HEADS = ["title", "name", "decision", "term", "concept"];
const BODIES = ["answer", "explanation", "responsibility", "purpose", "what", "message", "role"];

/** Checks every sentence in an answer. An item whose heading or whole explanation was false goes too. Mutates. */
export function cleanAnswer(value: Record<string, unknown>, k: Known, tally: Tally, notYet?: (stage: number) => Set<string>): void {
  const walk = (o: Record<string, unknown>, opts: Parameters<typeof falseClaim>[2]) => {
    let hollow = false;
    for (const [name, v] of Object.entries(o)) {
      if (SKIP.has(name)) continue;
      const mine = ADVICE.has(name) ? { ...opts, newNames: true } : opts;
      if (typeof v === "string") {
        if (name === "extend" || name === "fix") continue;
        o[name] = v && cleanProse(v, k, tally, mine);
        if (v && !o[name] && (HEADS.includes(name) || BODIES.includes(name))) hollow = true;
      } else if (Array.isArray(v)) {
        o[name] = v.map((x) => typeof x === "string" ? cleanProse(x, k, tally, mine) : x)
          .filter((x) => typeof x === "string" ? !!x : !x || typeof x !== "object" || !walk(x as Record<string, unknown>, notYet && name === "phases" ? { ...mine, notYet: notYet(Number((x as { stage?: number }).stage)) } : mine));
      } else if (v && typeof v === "object") walk(v as Record<string, unknown>, mine);
    }
    return hollow;
  };
  walk(value, {});
}
