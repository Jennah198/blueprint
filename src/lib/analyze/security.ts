/**
 * Automatic security checks and configuration discovery.
 *
 * These are pattern checks, not a full audit: each finding says what to look at and why it matters,
 * and is phrased as "worth checking" unless the evidence is unambiguous (a committed .env file, a
 * live-looking API key). Secret values are NEVER returned, only a masked prefix and a location.
 */

export type Severity = "high" | "medium" | "low" | "info";
export type Finding = { severity: Severity; title: string; detail: string; file?: string; line?: number; learn: string };
export type Good = { title: string; detail: string; file?: string };
export type EnvVar = { name: string; files: string[]; secret: boolean };

export const SECRET_PATTERNS: { name: string; re: RegExp }[] = [
  { name: "AWS access key", re: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: "GitHub token", re: /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{60,}\b/ },
  { name: "Anthropic API key", re: /\bsk-ant-[A-Za-z0-9_-]{30,}\b/ },
  { name: "OpenAI API key", re: /\bsk-(proj-)?[A-Za-z0-9_-]{32,}\b/ },
  { name: "Groq API key", re: /\bgsk_[A-Za-z0-9]{40,}\b/ },
  { name: "Stripe live secret key", re: /\b(sk|rk)_live_[A-Za-z0-9]{20,}\b/ },
  { name: "Google API key", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: "Google AI Studio key", re: /\bAQ\.[A-Za-z0-9_-]{40,}/ },
  { name: "Slack token", re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: "Telegram bot token", re: /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/ },
  { name: "private key", re: /-----BEGIN (RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/ },
  { name: "database URL with a password", re: /\b(postgres(ql)?|mysql|mongodb(\+srv)?|redis):\/\/[^\s:@/'"]+:[^\s@/'"]{3,}@[^\s'"]+/ },
];

const PLACEHOLDER = /(x{4,}|\*{3,}|<[^>]+>|your[_-]?|example|changeme|placeholder|dummy|test|fake|sample|\.\.\.)/i;

/** Database URLs that point at this machine or a Docker Compose service are local development defaults. */
const LOCAL_DB = /@(localhost|127\.0\.0\.1|0\.0\.0\.0|host\.docker\.internal|db|database|postgres|postgresql|mysql|mariadb|mongo|mongodb|redis)(:\d+)?([/?]|$)/i;
const DEV_VALUE = /^(changethis|change[_-]?me|secret|password|pass|admin|root|dev|development|local|none|null|true|false|\d{1,6})$/i;

/** postgres://${USER}:${PASSWORD}@host: the password comes from a variable, so nothing is written in the code. */
const filledIn = (url: string) => /^\w+(\+\w+)?:\/\/[^@]*:(\$|%[sv(]|\{|<)[^@]*@/.test(url);

/** Names of secret-looking variables in a .env file whose values look real. Values are never returned. */
export function envSecrets(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split("\n")) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m || !isSecretName(m[1])) continue;
    const v = m[2].replace(/\s+#.*$/, "").trim().replace(/^["']|["']$/g, "");
    if (!v || v.length < 6 || DEV_VALUE.test(v) || PLACEHOLDER.test(v) || /^\$\{?\w+\}?$/.test(v) || LOCAL_DB.test(v) || /^https?:\/\/(localhost|127\.)/.test(v)) continue;
    out.push(m[1]);
  }
  return out;
}

function lineOf(text: string, index: number) {
  return text.slice(0, index).split("\n").length;
}

function mask(value: string) {
  return value.slice(0, 4) + "…" + `(${value.length} chars, hidden)`;
}

const isTest = (p: string) => /(^|\/)(tests?|__tests__|spec|fixtures?|examples?|docs?)\/|\.(test|spec)\./i.test(p);
const isCode = (p: string) => /\.(js|jsx|ts|tsx|mjs|cjs|py|go|rb|php|java|kt|rs|dart|vue|svelte|ex|exs)$/.test(p);

/** True when a variable name suggests it holds a secret (judged by whole words, so TOKENIZER_DIR is not one). */
export function isSecretName(name: string): boolean {
  if (/^(NEXT_PUBLIC|VITE|PUBLIC|EXPO_PUBLIC|REACT_APP)_/.test(name)) return false;
  const words = name.split("_");
  const SECRET_WORDS = new Set(["KEY", "SECRET", "TOKEN", "PASSWORD", "PASS", "PASSWD", "PWD", "PRIVATE", "DSN", "CREDENTIALS", "CREDENTIAL", "HASH", "APIKEY", "AUTH"]);
  return words.some((w) => SECRET_WORDS.has(w)) || /^(DATABASE_URL|MONGO(DB)?_URI|MONGO(DB)?_URL|REDIS_URL|POSTGRES_URL)$/.test(name);
}

export function findEnvVars(files: Record<string, string>): EnvVar[] {
  const map = new Map<string, Set<string>>();
  const add = (name: string, file: string) => {
    if (!/^[A-Z][A-Z0-9_]{1,60}$/.test(name)) return;
    if (!map.has(name)) map.set(name, new Set());
    map.get(name)!.add(file);
  };
  for (const [file, text] of Object.entries(files)) {
    if (/(^|\/)\.env\.(example|sample|template)$|(^|\/)env\.example$/.test(file)) {
      for (const m of text.matchAll(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=/gm)) add(m[1], file);
      continue;
    }
    if (!isCode(file)) continue;
    const res = [
      /process\.env\.([A-Z][A-Z0-9_]*)/g, /process\.env\[\s*["']([A-Z][A-Z0-9_]*)["']\s*\]/g,
      /import\.meta\.env\.([A-Z][A-Z0-9_]*)/g, /os\.environ\[\s*["']([A-Z][A-Z0-9_]*)["']\s*\]/g,
      /os\.(?:environ\.get|getenv)\(\s*["']([A-Z][A-Z0-9_]*)["']/g, /\benv\(\s*["']([A-Z][A-Z0-9_]*)["']/g,
      /Deno\.env\.get\(\s*["']([A-Z][A-Z0-9_]*)["']/g, /os\.Getenv\(\s*"([A-Z][A-Z0-9_]*)"/g,
      /System\.(?:get_env|fetch_env!?)\(\s*"([A-Z][A-Z0-9_]*)"/g,
    ];
    for (const re of res) for (const m of text.matchAll(re)) add(m[1], file);
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(0, 150).map(([name, set]) => ({
    name, files: [...set].slice(0, 6),
    secret: isSecretName(name),
  }));
}

export function securityScan(tree: string[], files: Record<string, string>, deps: Set<string>): { findings: Finding[]; good: Good[] } {
  const findings: Finding[] = [];
  const good: Good[] = [];
  const push = (f: Finding) => { if (findings.length < 80) findings.push(f); };

  // 1. committed environment files: how bad it is depends on what is inside
  for (const p of tree) {
    if (!/(^|\/)\.env(\.[\w.-]+)?$/.test(p) || /\.(example|sample|template|dist|defaults?)$/i.test(p)) continue;
    const text = files[p];
    const learn = "Keep real secrets out of git: add .env to .gitignore, commit a .env.example with empty values instead, and rotate (replace) any key that was ever committed. Some frameworks (Vite, Create React App) deliberately commit .env.development / .env.production for public settings only; anything in them ends up in the browser, so they must never hold secrets.";
    if (text === undefined) {
      push({ severity: "medium", title: "Environment file committed to the repository", file: p,
        detail: `${p} is in the repo but wasn't read. Check that it holds no passwords or API keys: anything committed stays in git history even after deletion.`, learn });
      continue;
    }
    const real = envSecrets(text);
    if (real.length) {
      const forTests = /\.env\.(.*[._-])?(dev|development|test|testing|ci|e2e)([._-]|$)/i.test(p); // by its name, not production's
      push({ severity: forTests ? "medium" : "high", title: "Environment file with secrets committed", file: p,
        detail: `${forTests ? "By its name this file is for development or tests, so check that none of these are used anywhere real. " : ""}${p} is in the repo and sets ${real.slice(0, 4).join(", ")}${real.length > 4 ? ` and ${real.length - 4} more` : ""} to values that look real (not shown). Anything committed stays in git history even after deletion.`, learn });
    } else {
      push({ severity: "low", title: "Environment file committed (only defaults spotted)", file: p,
        detail: `${p} is in the repo. Its secret-looking settings are empty, placeholders or local development defaults, so this is probably deliberate, but make sure real values are only ever set on the server.`, learn });
    }
  }

  // 2. hard-coded secrets
  for (const [file, text] of Object.entries(files)) {
    for (const { name, re } of SECRET_PATTERNS) {
      // the first match that isn't a placeholder: a template on line 3 must not hide a real key on line 40
      const m = [...text.matchAll(new RegExp(re.source, "g"))].find((x) => {
        const window = text.slice(Math.max(0, x.index - 40), x.index + x[0].length + 10);
        return !(PLACEHOLDER.test(x[0]) || (name.includes("database") && (PLACEHOLDER.test(window) || LOCAL_DB.test(x[0]) || filledIn(x[0]))));
      });
      if (!m) continue;
      const lineText = text.slice(text.lastIndexOf("\n", m.index) + 1, text.indexOf("\n", m.index) >>> 0 || undefined);
      if (name === "Google API key" && (/firebase/i.test(text.slice(Math.max(0, m.index - 300), m.index + 300)) || /\b(VITE_|NEXT_PUBLIC_|REACT_APP_|EXPO_PUBLIC_|PUBLIC_)\w*/.test(lineText))) {
        push({ severity: "low", title: "Browser-side Google/Firebase API key", file, line: lineOf(text, m.index),
          detail: `A Google API key (${mask(m[0])}) is shipped to the browser. Firebase and Maps web keys are public by design, so this is normal if the key is restricted.`,
          learn: "Some keys are identifiers, not passwords: Firebase web config and browser Maps keys always end up in the page. Their safety comes from restrictions (allowed websites, allowed APIs) set in the Google Cloud console, and from Firebase Security Rules that decide who may read or write data. A key like this without restrictions can be abused on someone else's site and billed to you." });
        continue;
      }
      push({ severity: isTest(file) ? "medium" : "high", title: `Possible ${name} in the code`, file, line: lineOf(text, m.index),
        detail: `Something that looks like a real ${name} (${mask(m[0])}) is written directly in ${file}.`,
        learn: "Secrets belong in environment variables or a secret manager, never in source code. If this is a real key, revoke it with the provider and issue a new one: removing it from the code is not enough because git history keeps it." });
    }
  }

  // 3. risky configuration and code patterns
  const rules: { test: (file: string) => boolean; re: RegExp; f: Omit<Finding, "file" | "line"> }[] = [
    { test: (p) => /\.(js|ts|mjs|cjs)$/.test(p), re: /\borigin\s*:\s*["'`]\*["'`]|\bcors\(\s*\)/, f: { severity: "medium", title: "CORS allows every website",
      detail: "The API accepts browser requests from any origin.", learn: "CORS decides which other websites may call your API from a user's browser. `*` is fine for a fully public, read-only API; for anything with logins or cookies, list your own frontend's domain instead." } },
    { test: (p) => p.endsWith(".py"), re: /allow_origins\s*=\s*\[\s*["']\*["']\s*\]|CORS_ALLOW_ALL_ORIGINS\s*=\s*True|CORS_ORIGIN_ALLOW_ALL\s*=\s*True/, f: { severity: "medium", title: "CORS allows every website",
      detail: "The API accepts browser requests from any origin.", learn: "CORS decides which other websites may call your API from a user's browser. Wildcards are fine for public read-only data; restrict it to your own frontend when users log in." } },
    { test: (p) => /settings(\/\w+)?\.py$/.test(p), re: /^\s*DEBUG\s*=\s*True/m, f: { severity: "medium", title: "Django DEBUG is switched on in settings",
      detail: "DEBUG = True shows detailed error pages, including settings and code, to anyone who triggers an error.", learn: "Read DEBUG from an environment variable and make sure it is False in production." } },
    { test: (p) => /settings(\/\w+)?\.py$/.test(p), re: /^\s*SECRET_KEY\s*=\s*["'][^"']{10,}["']/m, f: { severity: "high", title: "Django SECRET_KEY is written in the code",
      detail: "The key that signs sessions and password-reset links is hard-coded.", learn: "Anyone with the SECRET_KEY can forge sessions. Load it from an environment variable and generate a new one for production." } },
    { test: (p) => p.endsWith(".py"), re: /\.run\([^)]*debug\s*=\s*True/, f: { severity: "medium", title: "Flask debug mode in code",
      detail: "app.run(debug=True) enables the interactive debugger, which can run code if exposed.", learn: "Only use debug mode on your own machine; control it with an environment variable." } },
    { test: (p) => p.endsWith(".py"), re: /\.(execute|executemany|raw)\(\s*f["']|\.(execute|raw)\(\s*["'][^"']*["']\s*(%|\+|\.format)/, f: { severity: "medium", title: "SQL built from strings: check for SQL injection",
      detail: "A query seems to be assembled with f-strings, + or % formatting.", learn: "If any part comes from a user, they can change the query (SQL injection). Pass values as parameters (`execute(sql, (value,))`) or use the ORM's query builder." } },
    { test: (p) => /\.(js|ts|mjs|cjs)$/.test(p), re: /\.(query|execute|raw|\$queryRawUnsafe|\$executeRawUnsafe)\(\s*`[^`]*\$\{|\$queryRawUnsafe|\$executeRawUnsafe/, f: { severity: "medium", title: "SQL built from template strings: check for SQL injection",
      detail: "A query seems to include values with ${...} directly in the SQL text.", learn: "Use parameterised queries (placeholders like $1 or ?) or the ORM's safe tagged templates so user input can never change the SQL itself." } },
    { test: (p) => /\.(jsx|tsx|js|ts)$/.test(p), re: /dangerouslySetInnerHTML|\.innerHTML\s*=/, f: { severity: "low", title: "Raw HTML is inserted into the page",
      detail: "dangerouslySetInnerHTML / innerHTML puts HTML into the page without escaping it.", learn: "If that HTML can contain user input, an attacker can run scripts in other users' browsers (XSS). Sanitise it (e.g. DOMPurify) or render plain text." } },
    { test: (p) => /\.(js|ts|py)$/.test(p), re: /(^|[^.\w])(eval|exec)\(|\bnew Function\(/m, f: { severity: "low", title: "Dynamic code execution (eval/exec)",
      detail: "eval/exec runs a string as code.", learn: "Never pass user-controlled text to eval/exec; there is almost always a safer way (a lookup table, JSON.parse, a parser)." } },
    { test: (p) => p.endsWith(".py"), re: /verify\s*=\s*False/, f: { severity: "medium", title: "TLS certificate checks turned off",
      detail: "verify=False makes HTTPS requests accept any certificate.", learn: "Without certificate checks, anyone on the network path can read or change the traffic. Remove verify=False and fix the certificate problem instead." } },
    { test: (p) => /\.(js|ts)$/.test(p), re: /jwt\.sign\([^)]*,\s*["'`][^"'`]{1,40}["'`]/, f: { severity: "high", title: "JWT signing secret written in the code",
      detail: "Tokens are signed with a literal string.", learn: "Anyone who reads the code can create valid login tokens. Load the signing secret from the environment and make it long and random." } },
    { test: (p) => /\.(js|ts|mjs|cjs|jsx|tsx)$/.test(p), re: /process\.env\.\w*(SECRET|KEY|TOKEN|PASSWORD)\w*\s*(\|\||\?\?)\s*["'`][^"'`]{3,}["'`]/, f: { severity: "high", title: "A secret has a hard-coded fallback value",
      detail: "If the environment variable is missing, the code quietly uses a fixed value that anyone reading the repository knows.", learn: "Fail loudly instead: if a required secret is missing, stop the app at startup with a clear error. A silent fallback means a misconfigured server runs with a public secret (for a JWT secret, anyone could forge login tokens)." } },
    { test: (p) => p.endsWith(".py"), re: /os\.(?:getenv|environ\.get)\(\s*["']\w*(SECRET|KEY|TOKEN|PASSWORD)\w*["']\s*,\s*["'][^"']{3,}["']/, f: { severity: "high", title: "A secret has a hard-coded fallback value",
      detail: "If the environment variable is missing, the code quietly uses a fixed value that anyone reading the repository knows.", learn: "Fail loudly instead: if a required secret is missing, stop the app at startup with a clear error rather than running with a public default." } },
    { test: (p) => /\.(js|ts|py)$/.test(p), re: /(md5|sha1)\s*\(.*pass|hashlib\.(md5|sha1)\(.*pass/i, f: { severity: "high", title: "Passwords hashed with a fast hash (MD5/SHA-1)",
      detail: "MD5 and SHA-1 can be brute-forced quickly.", learn: "Use a slow password hash designed for the job: bcrypt, scrypt or argon2." } },
  ];
  for (const [file, text] of Object.entries(files)) {
    if (isTest(file)) continue;
    for (const r of rules) {
      if (!r.test(file)) continue;
      const m = r.re.exec(text);
      if (m) push({ ...r.f, file, line: lineOf(text, m.index) });
    }
  }

  // 4. hygiene
  const has = (re: RegExp) => tree.some((p) => re.test(p));
  const gitignore = Object.entries(files).filter(([p]) => /(^|\/)\.gitignore$/.test(p)).map(([, t]) => t).join("\n") || undefined;
  if (!has(/(^|\/)\.gitignore$/)) {
    push({ severity: "low", title: "No .gitignore file", detail: "There is no .gitignore file in the repository.", learn: "A .gitignore stops build output, dependencies and secret files (.env) from being committed by accident." });
  } else if (gitignore !== undefined && !/\.env/.test(gitignore) && tree.some((p) => /\.env/.test(p) || /dotenv/.test(p))) {
    push({ severity: "low", title: ".gitignore does not mention .env", file: ".gitignore", detail: "The project uses environment files but .gitignore doesn't exclude them.", learn: "Add `.env` (and `.env.*` except the example) to .gitignore." });
  }
  if (has(/(^|\/)package\.json$/) && !has(/(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$/)) {
    push({ severity: "low", title: "No lockfile for npm dependencies", detail: "package.json exists without a lockfile.", learn: "A lockfile pins the exact version of every dependency, so installs are reproducible and a compromised new release isn't pulled in silently." });
  }
  if (!has(/(^|\/)\.github\/(dependabot\.ya?ml|renovate\.json)$|(^|\/)renovate\.json$/)) {
    push({ severity: "info", title: "No automatic dependency updates", detail: "No Dependabot or Renovate config was found.", learn: "Dependabot (free on GitHub) opens pull requests when a dependency has a security fix, so known vulnerabilities don't linger." });
  }

  // 5. good practices worth pointing out (teaching by example)
  const anyDep = (...names: string[]) => names.some((n) => deps.has(n));
  if (anyDep("bcrypt", "bcryptjs", "argon2", "passlib", "argon2-cffi")) good.push({ title: "Passwords are hashed", detail: "A dedicated password-hashing library is used (bcrypt/argon2)." });
  if (anyDep("zod", "pydantic", "joi", "yup", "class-validator", "marshmallow")) good.push({ title: "Input is validated with a schema library", detail: "Incoming data can be checked against a declared shape before it is used." });
  if (anyDep("helmet")) good.push({ title: "Security headers via Helmet", detail: "Helmet sets protective HTTP headers on every response." });
  if (anyDep("express-rate-limit", "@upstash/ratelimit", "rate-limiter-flexible", "slowapi", "django-ratelimit", "flask-limiter")) good.push({ title: "Rate limiting", detail: "Requests per client are capped, which slows down brute-force and abuse." });
  if (has(/(^|\/)\.env\.(example|sample|template)$/)) good.push({ title: "Example env file instead of real secrets", detail: "An .env example documents configuration without exposing values." });
  if (has(/(^|\/)\.github\/workflows\//)) good.push({ title: "Continuous integration", detail: "GitHub Actions workflows run automatically on changes." });
  if (has(/(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.\w+$/)) good.push({ title: "Automated tests", detail: "The repo contains tests." });

  const order: Record<Severity, number> = { high: 0, medium: 1, low: 2, info: 3 };
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  return { findings, good };
}
