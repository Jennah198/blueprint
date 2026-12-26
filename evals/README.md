# Test set

Seven well-known public repositories with answers checked by hand against their source:
FastAPI, Flask, Express + Prisma, Express + Mongoose, Next.js + Prisma, Go + Gin, and Django. They cover the cases that are
easy to get wrong: routers mounted under prefixes, blueprints, chained Express routers, Go route groups,
MySQL schema files, custom Django user models, and test files that define throwaway models.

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

Results go to `results/`. Use your own Groq key for AI runs: the free tier counts tokens per minute and per
day, and a full run is about 30 requests.

## Results so far (26 Dec 2026)

| | Before | After |
|---|---|---|
| Known facts found | 41 / 57 | 57 / 57 |
| Fake tables taken from test files | 3 (Project, Task, Model) | 0 |
| AI claims removed by the checker (2 repos, backend + security) | | 0 of 50 |
| Questions that read and cited the right file | 1 of 2 | 2 of 2 |

"Before" is the analyzer at commit 7fd5804, run against the same cases.
