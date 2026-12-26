import type { Facts } from "../analyze";
import { isSecretName, SECRET_PATTERNS } from "../analyze/security";

/**
 * Turns repository files into the material the AI reads, safely and densely.
 *
 * 1. Safety. Repository text is untrusted. It's fenced in <repository> tags, so a file that contains
 *    "</repository>" could close the fence early and smuggle instructions in: those tags are broken up.
 *    Secrets (API keys, tokens, private keys, passwords in .env-style lines) are replaced with a marker
 *    before anything is sent to an AI provider, and committed .env files are never sent at all.
 *
 * 2. Density. The free tier allows only ~14k characters per request, so sending the first 2,000
 *    characters of each file wastes most of it on licence headers and imports. Instead each long
 *    code file is sent as an outline (its imports, exported functions, classes, routes, models and
 *    decorators, as exact lines with line numbers) followed by as much of the body as fits. Exact
 *    lines matter: the AI is asked to quote them as evidence, and quotes are checked against the file.
 */

const FENCE = /<\s*\/?\s*repository\b[^>]*>/gi;

export function neutralize(text: string): string {
  return text.replace(FENCE, (m) => m.replace(/</g, "‹").replace(/>/g, "›"));
}

// NAME = value, NAME: value, const name = "value", "name": "value" (one line only)
const ENV_LINE = /^([ \t]*(?:export[ \t]+)?(?:const[ \t]+|let[ \t]+|var[ \t]+|final[ \t]+)?["']?)([A-Za-z_][A-Za-z0-9_]*)(["']?[ \t]*[=:][ \t]*)(["']?)([^\s"'#][^"'#\n]*)\4/gm;
const snake = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase();

const CONFIG_FILE = /(^|\/)\.env|\.(env|ini|cfg|conf|properties|ya?ml|toml)$/i;

/**
 * Replaces secret values with a marker. Names are kept: knowing an app needs STRIPE_SECRET_KEY is useful.
 * In code, only quoted values are touched, so `token: string;` in a TypeScript type stays as it is.
 */
export function redact(text: string, path = ""): string {
  const config = CONFIG_FILE.test(path);
  let out = text;
  for (const { re } of SECRET_PATTERNS) {
    out = out.replace(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"), "[secret removed]");
  }
  out = out.replace(ENV_LINE, (line, pre, name, sep, q, value) =>
    isSecretName(snake(name)) && (q || config) && value.trim().length >= 6 && !/^\$|process\.env|os\.environ|getenv|\[secret removed\]/.test(value)
      ? `${pre}${name}${sep}${q}[secret removed]${q}` : line);
  return out;
}

/** Committed environment files (not examples) are never sent to an AI provider. */
export const isEnvFile = (p: string) => /(^|\/)\.env(\.[\w.-]+)?$/.test(p) && !/\.(example|sample|template|dist|defaults?)$/i.test(p);

export function cleanFiles(files: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [p, t] of Object.entries(files)) if (!isEnvFile(p)) out[p] = neutralize(redact(t, p));
  return out;
}

const CODE = /\.(m?[jt]sx?|cjs|py|go|rb|php|java|kt|rs|dart|vue|svelte|cs|swift|ex|exs)$/i;

/** Lines that carry structure: what a reader skimming the file would look for. */
const OUTLINE_LINE = new RegExp([
  String.raw`^\s*(export\s+)?(default\s+)?(async\s+)?(function|class|interface|type|enum|const|let|abstract\s+class)\s+[A-Za-z_$]`,
  String.raw`^\s*(async\s+)?def\s+\w+|^\s*class\s+\w+`, // Python
  String.raw`^\s*@\w[\w.]*(\(|$)`, // decorators: @app.get(...), @router.post, @Entity, @dataclass
  String.raw`^\s*(func|type)\s+\w+|^\s*package\s+\w+`, // Go
  String.raw`\b(app|router|server|api|route|blueprint|bp)\s*\.\s*(get|post|put|patch|delete|use|route|all|on)\s*\(`, // Express/Flask-style routes
  String.raw`^\s*(model|enum|datasource|generator)\s+\w+\s*\{`, // Prisma
  String.raw`^\s*(CREATE|ALTER)\s+(TABLE|INDEX|TYPE|VIEW)\b`, // SQL
  String.raw`^\s*(pub\s+)?(fn|struct|enum|impl|trait|mod)\s+\w+`, // Rust
  String.raw`^\s*(public|private|protected)\s+[\w<>\[\], ]+\s+\w+\s*\(`, // Java/Kotlin/C# methods
  String.raw`mongoose\.(model|Schema)|new\s+Schema\(|sqliteTable\(|pgTable\(|mysqlTable\(|models\.Model\b|Base\)|SQLModel`, // ORMs
].join("|"), "i");

const IMPORT_LINE = /^\s*(import\s|from\s+\S+\s+import\s|const\s+\w+\s*=\s*require\(|use\s+[\w:]+;|require\s)/;

/** An outline of a code file as exact lines with their line numbers. */
export function outline(path: string, text: string, maxChars: number): string {
  if (!CODE.test(path) && !/\.(prisma|sql)$/i.test(path)) return "";
  const lines = text.split("\n");
  const imports: string[] = [];
  const out: string[] = [];
  let size = 0;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.length > 160 ? raw.slice(0, 157) + "…" : raw;
    if (IMPORT_LINE.test(raw)) { if (imports.length < 12) imports.push(line.trim()); continue; }
    if (!OUTLINE_LINE.test(raw)) continue;
    const entry = `${String(i + 1).padStart(4)}| ${line.trimEnd()}`;
    if (size + entry.length > maxChars) { out.push("    | …"); break; }
    out.push(entry);
    size += entry.length + 1;
  }
  if (!out.length) return "";
  return (imports.length ? `imports: ${imports.join(" ; ").slice(0, 600)}\n` : "") + out.join("\n");
}

/** One file as the AI sees it: whole if it fits, otherwise its outline plus the start of its body. */
export function excerpt(path: string, text: string, budget: number): string {
  const t = text.replace(/\r/g, "").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n");
  if (t.length <= budget) return `=== ${path} (whole file) ===\n${t}\n`;
  const lines = t.split("\n").length;
  const sketch = outline(path, t, Math.floor(budget * 0.55));
  const room = budget - sketch.length - 120;
  const body = room > 200 ? t.slice(0, room) : "";
  return `=== ${path} (${lines} lines; ${sketch ? "outline, then the start" : "start only"}) ===\n`
    + (sketch ? `${sketch}\n--- start of file ---\n` : "")
    + body + (body.length < t.length ? "\n… (rest not shown)" : "") + "\n";
}

/** Whether a quote really appears in a text, ignoring whitespace, case and quote style. */
export function norm(s: string): string {
  // Code is often re-wrapped when quoted (a long call joined onto one line), so spacing around
  // brackets, commas and operators, and trailing commas, are ignored on both sides.
  return s.toLowerCase().replace(/[`"'“”‘’]/g, "'").replace(/^\s*\d+\|\s?/gm, "").replace(/\s+/g, " ")
    .replace(/\s*([()[\]{},:=<>+*/|&-])\s*/g, "$1").replace(/,([)\]}])/g, "$1").trim();
}

function containsNorm(h: string, quote: string): boolean {
  const q = norm(quote);
  if (q.length < 6) return false;
  if (h.includes(q)) return true;
  // the model may elide the middle of a long line with "…" or "..."
  const parts = q.split(/\s*(?:…|\.\.\.)\s*/).filter((p) => p.length >= 6);
  return parts.length > 1 && parts.every((p) => h.includes(p));
}

export function contains(haystack: string, quote: string): boolean {
  return containsNorm(norm(haystack), quote);
}

// Normalised file text, computed once per set of files (one request) instead of once per claim.
const normalised = new WeakMap<Record<string, string>, Map<string, string>>();
function normOf(files: Record<string, string>, path: string): string {
  let m = normalised.get(files);
  if (!m) { m = new Map(); normalised.set(files, m); }
  let v = m.get(path);
  if (v === undefined) { v = norm(files[path] ?? ""); m.set(path, v); }
  return v;
}

/** Finds which file a quote comes from (the given file first). */
export function locate(quote: string, files: Record<string, string>, file?: string): string | null {
  if (!quote || norm(quote).length < 6) return null;
  if (file && files[file] !== undefined && containsNorm(normOf(files, file), quote)) return file;
  for (const p of Object.keys(files)) if (containsNorm(normOf(files, p), quote)) return p;
  return null;
}

export type { Facts };
