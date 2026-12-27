# Test set

Nineteen well-known public repositories with answers checked by hand against their source:
FastAPI, Flask, Express + Prisma, Express + Mongoose, Express + Sequelize, Next.js + Prisma, Next.js + Drizzle, Go + Gin
(twice), Django, and the NestJS, Spring Boot, Rails, Laravel, ASP.NET Core, React, Angular, Vue and SvelteKit versions of
the RealWorld app. They cover the cases that are easy to get wrong: routers mounted
under prefixes, blueprints, chained Express routers, Go route groups, MySQL schema files, custom Django user models,
test files that define throwaway models, Spring class-level mappings, Rails nested resources and Devise, Laravel route
groups and resources, and ASP.NET controllers without a base class.

```bash
GITHUB_TOKEN=$(gh auth token) npm run eval                      # facts only: free, about a minute
GROQ_API_KEY=... GITHUB_TOKEN=... npm run eval:ai               # facts + AI answers (spends Groq requests)
EVAL_REPOS=miguelgrinberg/microblog EVAL_SECTIONS=backend npm run eval:ai   # a smaller AI run
```

**Facts** (`cases.json`: `stack`, `routes`, `entities`) must all be found; the run fails otherwise, and also
lists any extra tables found, which usually means test data was mistaken for the app's.

**AI** checks, per repo: how many claims the answer checker confirmed or removed, whether any section
names a technology the project doesn't use (`mustNotSay`), and whether a question about the repo read and
cited the file that holds the answer (`askSource`).

Results go to `results/`. A full AI run is about 30 requests. Groq counts its free limits per account, not per
key, so a run on the site's Groq account uses up the live site's free AI for the day. Run AI tests on another
service instead:

```bash
EVAL_PROVIDER=gemini EVAL_KEY=... GITHUB_TOKEN=... npm run eval:ai    # or openai / anthropic; EVAL_MODEL to pick a model
```

Without `EVAL_MODEL`, the model the site recommends for that key is used. The service and model are saved in the summary.

## Results so far (26 Dec 2026)

| | Before | After |
|---|---|---|
| Known facts found | 41 / 57 | 57 / 57 |
| Known facts found in the Spring, Rails, Laravel and ASP.NET repos (27 Dec) | 11 / 59 (no routes, and tables only from Spring's SQL) | 59 / 59 |
| All 19 repos, after NestJS, ORMs, frontend routers and Go groups (27 Dec) | | 189 / 189 |
| Fake tables taken from test files | 3 (Project, Task, Model) | 0 |
| AI claims removed by the checker (2 repos, backend + security) | | 0 of 50 |
| Questions that read and cited the right file | 1 of 2 | 2 of 2 |

"Before" is the analyzer at commit 7fd5804, run against the same cases.
