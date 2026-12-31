# Blueprint

Made by [nezira.work](https://nezira.work).

**See how any GitHub project is actually built.** Paste a public repository and Blueprint breaks it down into its building
blocks: the stack, architecture, backend, frontend, schema, security and design decisions. It draws diagrams of how the parts
relate, answers questions about the code, and helps you prepare to talk about a project in an interview.

Built for curious people who want to understand a codebase, and for anyone who has to explain a project they built
(including with AI) and wants to really own it.

## What it does

| Tab | From the code (instant, free) | With AI (on demand) |
|---|---|---|
| Overview | Stack grouped by category, each with a plain explanation · languages · key files | What it is, the problem, how it works, why this stack, concepts, where to start reading |
| Architecture | System diagram · module map (which folders import which, from JS/TS, Python and Go imports) · folder map · Docker Compose services | Architectural style, components, a request traced as a sequence diagram, trade-offs |
| Backend | Every detected route/endpoint (Next.js, Express and friends, NestJS, FastAPI, Flask, Django, Go, Spring, ASP.NET Core, Rails, Laravel, Phoenix) · environment variables (secrets flagged) | Layers, what endpoints do, important logic, error handling, how to extend |
| Frontend | Page routes (Next.js, React Router, Vue Router, Angular, SvelteKit, Nuxt, Remix, TanStack Router) | Screens, components, state, data fetching, styling |
| Data | Entity-relationship diagram from Prisma, SQL, Django, SQLAlchemy/SQLModel, Mongoose, TypeORM, Drizzle, Sequelize, GORM, JPA, Entity Framework, Ecto, Rails schema.rb or Laravel migrations | What each entity is for, record lifecycle, migrations |
| Security | Checks for leaked secrets (masked), committed `.env` files, wildcard CORS, debug mode, string-built SQL, `eval`, hard-coded secret fallbacks, weak hashing… each with a short lesson | A security review with ranked risks, fixes and lessons |
| Evolution | Commit history, plus the whole file tree, dependency files and schemas at up to 8 points in it: stages, the exact commit that brought each technology and table, the system diagram at each stage, how much of each stage is left today | The story of the build: what each stage was about, why in that order, what to copy |
| Decisions | Commit history | Key decisions as lightweight ADRs: why, alternatives, trade-off, evidence |
| Ask & re-derive | | Ask anything (answers cite files) · re-derive the design by answering a tutor's questions |
| Interview prep | | 30-second pitch, likely questions with model answers, and a mock interviewer who scores you |

Everything is labelled either **from the code** (computed, never invented) or **AI explanation** (check the linked files).
There's also a guide at `/learn` on how to read a codebase and the security mindset.

**Your library** (`/library`) lists every public repo you've opened, and Blueprint remembers the AI explanations and
conversations for them in your browser (localStorage), so they survive a refresh, closing the tab or signing out. Nothing
there is sent to the server, and private repos are never stored. **Explore** (`/explore`, visible only to `STATS_ADMINS`) lists public repos recently
analysed on the site: only the repo is recorded, never who looked, and only repos with at least `EXPLORE_MIN_STARS` stars
(default 5) so it can't be used to advertise spam. Without Upstash Redis the list lives in one server instance's memory, so
on Vercel it's partial and resets; with Redis it's shared.

**Look:** a drafting table. Themes are Drafting (warm paper with drafting-blue linework and one red-orange markup colour,
the default), Night shift (warm graphite), Cyanotype (the classic white-on-blue blueprint) and System. Type is IBM Plex
Sans and IBM Plex Mono. The theme choice is a cookie, so the server renders the right colours on the first paint with no flash and no inline script.

**Usage stats** (`/stats`) show the owner how many analyses have run, unique public repos, signed-in users, approximate
daily, weekly and monthly visitors, AI answers written, a 30-day chart and the most analysed repos. Only GitHub logins in
`STATS_ADMINS` can open it (everyone else is sent to the home page, and never sees a link to it). It stores no names, emails or IPs: users are a keyed hash of their
GitHub ID, visitors a HyperLogLog of a keyed hash of IP + day. It needs Upstash Redis to be permanent; without it the page
says the numbers are per instance and reset.

**Opting out.** A repository owner can ask, through a GitHub issue, to have a public repo left out (the About page
says how). Add it to `BLOCKED_REPOS` (`owner/repo`, or `owner` for a whole account): Blueprint then refuses to analyse,
explain or chat about it, and its saved card and Explore entry are no longer shown. Private repos are left out simply
by uninstalling the GitHub App.

**Alerts.** With `ALERT_TELEGRAM_BOT_TOKEN` and `ALERT_TELEGRAM_CHAT_ID` set, every failure that reaches the error log
also sends a Telegram message, at most one an hour per kind of failure. Only the cleaned log entry is sent.

## How it works

```
Browser ──► Next.js (App Router) ──► GitHub API + raw.githubusercontent.com   (only these hosts)
               │
               ├─ static analysis (src/lib/analyze): manifests → stack, routes, schema, env, security, architecture graph
               ├─ diagrams (src/lib/diagrams.ts): Mermaid generated from that data, labels sanitised
               └─ AI (src/lib/llm): one section at a time, facts + relevant files only
                     ├─ free allowance: Groq (gpt-oss-120b, then gpt-oss-20b) with the site's key
                     └─ bring your own key: Groq, Google Gemini, OpenAI or Anthropic (Claude)
```

* **Facts first, AI second.** The analysis is deterministic, so it's fast, free and unlimited. AI only explains.
* **Budget-aware.** Groq's free tier gives each model 200,000 tokens a day and 8,000 a minute (one explanation uses about
  7,000), so each section runs only when asked, sees a focused context (around 14k characters), and the result is cached per
  commit SHA for 14 days. Popular repos cost nothing after the first visitor. When the main model runs out, the free allowance
  moves to the second one, and a used-up day is remembered until Groq says it comes back. OpenAI and Gemini keys get 60k
  characters of context, Anthropic keys 160k.
* **Any key, no model names to type.** "Check key" asks the service which models the key can use and picks a recommended one,
  so retired model names never break the site. Signed-in visitors get their own free allowance instead of sharing one per
  network.
* **Dense context.** Long code files are sent as an outline (imports, functions, classes, routes, models, decorators, as
  exact lines with line numbers) followed by the start of the body, so a route defined on line 400 still reaches the model.
  Each section picks files by what kind of code they are (a React `routes/` folder isn't the backend) and prefers the files
  where routes or the data model were actually found. Questions follow imports one step, so the helper a route calls comes
  along with the route.
* **Checked, not trusted.** The model returns JSON of a known shape (zod), and then `src/lib/llm/verify.ts` checks every
  claim it can before anyone sees it:
  * endpoints must be detected routes, or come with a quoted line that really is in the code;
  * technologies must be in the detected stack, entities in the parsed schema (names are corrected to the real ones),
    suggested files must exist;
  * security risks need a quoted line or a matching scanner finding, and the scanner's severity wins where they disagree
    (it read values the model never sees);
  * a decision whose evidence can't be found is kept only as "inferred", and "stated" needs a README or doc;
  * every sentence (explanations, interview answers and chat) is searched for technologies, code names, routes, counts and
    "there is no X" (`src/lib/llm/prose.ts`); one that isn't true of the repository is removed;
  * code samples in chat answers are checked against the files, and samples that aren't from the repo are labelled.

  Each answer says how many claims were checked and lists what was removed and why. Quotes are matched ignoring whitespace,
  quote style and line wrapping, but never loosely enough to accept a different identifier.

## Security model

Blueprint takes untrusted input from two directions: visitors and repository contents. Both are treated as hostile.

**Fetching**
* Input is parsed into `owner/repo` and validated against GitHub's naming rules. The server only ever calls
  `api.github.com` and `raw.githubusercontent.com`, so there's no SSRF.
* With the server's token, repositories GitHub marks private are refused, even if that token could read them.

**Private repositories (with the owner's permission)**
* The owner installs the Blueprint GitHub App on the repos they choose. Its only permissions are
  *Contents: read* and *Metadata: read*, and they can uninstall it anytime.
* Visitors sign in with GitHub (OAuth web flow with `state` + PKCE). Private repos are read only with the visitor's own
  user token, which GitHub limits to repos that person can access **and** the owner installed the app on. So
  authorization is enforced by GitHub itself, and Blueprint never uses the app's private key.
* The session is an AES-256-GCM sealed, `HttpOnly`, `Secure`, `SameSite=Lax` cookie (`__Host-` prefix), at most 8 hours.
  Signing out revokes the token at GitHub.
* `/account` lets people sign out, also clear what's saved in the browser, or delete their account: their entry in the user
  count is removed, the app's authorization is revoked on every device, and they get links to uninstall the app on GitHub.
* Private results never touch the shared cache: they're kept in server memory for 10 minutes under the visitor's user
  id. AI is off for a private repo until the visitor opts in, and private AI answers aren't cached.
* Caps: 150 files (plus up to 90 small Entity Framework table classes), 1.5 MB total, 100 KB per file (400 KB for a schema.prisma or db/schema.rb). Code is never executed.

**The API**
* Same-origin only (`Origin` / `Sec-Fetch-Site` checks), request bodies capped, `Cache-Control: no-store`.
* Rate limits per visitor and site-wide (in memory, or in Upstash Redis when configured).
* Errors from unexpected failures are generic; details never leak.

**Visitors' API keys**
* Kept in the browser (sessionStorage by default, localStorage only if the visitor opts in).
* Sent in a header per request and passed straight to the provider. Never stored, cached or logged, and scrubbed from errors.
* Key shape is checked on both sides (`src/lib/keys.ts`) and model names against a safe pattern. Every service address is
  fixed in code (`api.groq.com`, `api.openai.com`, `generativelanguage.googleapis.com`, `api.anthropic.com`), so a key can only
  reach its own service. Key checks are capped per network, so the site can't be used to test stolen keys in bulk.

**AI output and prompt injection**
* Repository text is fenced in `<repository>` tags and the model is told it's data, never instructions. Any
  `<repository>`-like tag inside a file is broken up first, so a file can't close the fence early. The model has no tools, so
  injected text can at worst produce a wrong explanation, and the checks above catch most of those.
* Secrets are removed before anything reaches an AI provider: known key formats (AWS, GitHub, Stripe, Anthropic, OpenAI,
  Groq, Slack, Telegram, private keys, database URLs with passwords) and secret-named assignments. Committed `.env` files are
  never sent at all; only the scanner reads them, and it reports names, never values.
* AI Markdown is rendered without raw HTML (`react-markdown`, `skipHtml`), images are dropped, and only `http(s)` links work.
* Diagrams are never written by the AI as Mermaid code. They are generated from structured data, every label is reduced to a
  safe character set, and Mermaid runs with `securityLevel: "strict"`.
* Secrets found in repositories are masked before they leave the server.

**The browser**
* A per-request nonce Content-Security-Policy (`script-src 'nonce-…' 'strict-dynamic'`, `object-src 'none'`,
  `frame-ancestors 'none'`), plus `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS,
  and `poweredByHeader: false`. API responses get `default-src 'none'`.
* No analytics or third-party scripts.

## Private repos: GitHub App setup

1. GitHub → Settings → Developer settings → GitHub Apps → **New GitHub App**.
2. Callback URL: `https://YOUR-SITE/api/auth/github/callback` (add `http://localhost:3000/api/auth/github/callback` for
   local testing). Check *Expire user authorization tokens* and *Request user authorization (OAuth) during
   installation*. Webhook: inactive.
3. Permissions: Repository → *Contents: Read-only* (Metadata is read-only automatically). Nothing else.
4. Installable by: Any account. Create it, then under **Credentials** generate a client secret.
5. Set `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_SLUG` and `SESSION_SECRET`
   (`openssl rand -base64 32`). No private key is needed.

## Run it locally

```bash
npm install
cp .env.example .env.local   # add GROQ_API_KEY and GITHUB_TOKEN
npm run dev
```

Open http://localhost:3000. Without `GROQ_API_KEY`, the analysis still works and visitors can use their own keys.

### Test set against real repos

`evals/` holds nineteen well-known public repos (FastAPI, Flask, Express with Prisma, Mongoose or Sequelize, Next.js with
Prisma or Drizzle, Go + Gin, Django, NestJS, Spring Boot, Rails, Laravel, ASP.NET Core, and React, Angular, Vue and
SvelteKit frontends) with answers checked by hand. `npm run eval` checks the analyzer against them (189 of 189 known
facts today); `npm run eval:ai` also scores AI answers. See
[evals/README.md](evals/README.md).

### Tests

```bash
npm test                     # unit tests: parsers, security scanner, diagrams, guards, AI plumbing (mocked)
LIVE=1 GITHUB_TOKEN=… REPOS=owner/repo npx vitest run tests/smoke.live.test.ts --disableConsoleIntercept
LIVE=1 GITHUB_TOKEN=… GROQ_API_KEY=… npx vitest run tests/ai.live.test.ts --disableConsoleIntercept
```

Every push and pull request runs types, lint, tests and a build on GitHub Actions (`.github/workflows/ci.yml`, no secrets
needed). To stop Vercel from promoting a deploy whose checks fail, turn on Deployment Checks in the Vercel project settings.

## Deploy to Vercel

1. Import the repository in Vercel (framework: Next.js; no build settings needed).
2. Add environment variables:
   * `GROQ_API_KEY`: from https://console.groq.com/keys
   * `GITHUB_TOKEN`: a **fine-grained** token with *Public repositories (read-only)* access only
   * Optional, recommended for a public site: add an Upstash Redis integration (it sets `KV_REST_API_URL` /
     `KV_REST_API_TOKEN`), so caches and rate limits are shared across instances
3. Deploy. AI routes allow up to 300 seconds (`maxDuration`), which needs Vercel Fluid compute (the default for new projects).

Rate limits use the client IP from `x-forwarded-for`, which Vercel sets. On other hosts, make sure a trusted proxy sets it.

## Project layout

```
src/
  app/            pages (/, /r/[owner]/[repo], /learn, /about) and API routes (analyze, explain, chat, status)
  proxy.ts        per-request CSP nonce
  components/     Explorer, tabs, Mermaid, Markdown, settings
  lib/github.ts   safe GitHub fetching and file selection
  lib/analyze/    catalog, manifests, routes, schema, security, architecture
  lib/diagrams.ts Mermaid generation with sanitised labels
  lib/llm/        providers (Groq, Gemini, OpenAI, Anthropic), model lists, section schemas, context building, chat
  lib/server/     store (memory / Upstash), guards and rate limits, repo cache
tests/            vitest unit and live tests
```

## Limits

* Pattern-based checks can miss issues and occasionally flag harmless code. A clean result isn't an audit.
* Very large repositories are sampled: manifests, schemas and route maps first, then the most informative files of each part, with no folder taking more than about a third of the 150 places and tests, examples and CI kept to a dozen. The report says how much of each part was read.
* AI explanations can still be wrong in ways a checker can't see, such as a fair-sounding but mistaken *reason* for a real
  piece of code. Facts are checked; explanations are labelled as AI and link to their evidence so you can judge them.

## License

MIT
