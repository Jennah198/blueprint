import Link from "next/link";
import { HeroSheet } from "@/components/HeroSheet";
import { PrivateRepoButtons } from "@/components/PrivateRepoButtons";
import { RepoCard } from "@/components/RepoCard";
import { RepoForm } from "@/components/RepoForm";
import { listExplored } from "@/lib/server/explore";
import { viewerIsAdmin } from "@/lib/server/stats";
import { EXAMPLES } from "@/lib/examples";


const FEATURES = [
  { t: "Building blocks", d: "Every framework, database and service the project uses, each with a line on what it is." },
  { t: "Architecture diagrams", d: "How the parts connect, which folders use which, and one request traced through the system, drawn from the code." },
  { t: "Backend and frontend", d: "Routes and endpoints, pages and components, and how they're layered." },
  { t: "Schema", d: "Entity-relationship diagrams read from Prisma, Drizzle, TypeORM, Sequelize, Mongoose, SQL, Django, SQLAlchemy, GORM, JPA, Entity Framework, Rails or Laravel." },
  { t: "Decisions", d: "Why it was built this way: the choices, the alternatives and what each trade-off costs." },
  { t: "Security, taught", d: "Checks for leaked secrets and risky patterns, each with a short lesson on the principle." },
  { t: "Ask and re-derive", d: "Ask anything about the code, or rebuild the design yourself by answering a tutor's questions." },
  { t: "Interview prep", d: "A 30-second pitch, likely questions with strong answers, and a mock interviewer who scores you." },
];

function ago(ts: number) {
  const m = Math.max(1, Math.round((Date.now() - ts) / 60000));
  return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
}

export default async function Home({ searchParams }: { searchParams: Promise<{ auth?: string }> }) {
  const { auth } = await searchParams;
  // What people analyse is activity data, so only the site owner sees it
  const explored = (await viewerIsAdmin()) ? await listExplored(6) : [];
  return (
    <div className="mx-auto max-w-6xl px-6">
      {(auth === "failed" || auth === "unavailable") && (
        <p role="alert" className="mt-6 rounded-lg border border-amber/30 bg-amber/5 p-3 text-sm text-amber">
          {auth === "failed" ? "GitHub sign-in didn't complete. Please try again" : "Private repositories aren't set up on this server yet"}
        </p>
      )}

      {auth === "signedout" && <p role="status" className="mt-6 rounded-lg border border-line bg-paper p-3 text-sm text-muted">You&apos;re signed out</p>}

      <section className="grid items-center gap-12 pb-20 pt-16 lg:min-h-[calc(100vh-57px)] lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:py-16">
        <div>
          <h1 className="text-[2.5rem] font-medium leading-[1.05] tracking-[-0.03em] sm:text-6xl">
            Read any GitHub project like its architect
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-8 text-muted">
            Paste a repository and get its stack, architecture, schema, backend, frontend and security worked out from the code,
            then the reasons behind it and practice explaining it in an interview.
          </p>
          <div className="mt-8 max-w-xl"><RepoForm autoFocus /></div>
          <div className="mt-6 max-w-xl">
            <p className="text-[13px] text-faint">Or try one of these</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {EXAMPLES.slice(0, 3).map((e) => (
                <li key={e.repo}>
                  <Link href={`/r/${e.repo}`} title={e.note}
                    className="block rounded-md border border-line bg-paper px-2.5 py-1.5 font-mono leading-[18px] text-[12px] text-muted transition-colors duration-150 hover:border-line-strong hover:text-chalk">
                    <span className="text-faint">{e.repo.split("/")[0]}/</span>{e.repo.split("/")[1]}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <HeroSheet />
      </section>

      <section className="border-t border-line py-20">
        <div className="grid gap-12 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
          <div>
            <h2 className="text-2xl font-medium tracking-tight">What a breakdown covers</h2>
            <p className="mt-3 text-muted">Ten tabs per repository. The structure is computed; the explanations are written on request.</p>
          </div>
          <dl className="grid gap-x-10 sm:grid-cols-2">
            {FEATURES.map((f) => (
              <div key={f.t} className="border-t border-line py-5">
                <dt className="font-medium">{f.t}</dt>
                <dd className="mt-1 text-sm leading-6 text-muted">{f.d}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {explored.length > 0 && (
        <section className="border-t border-line py-20">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-medium tracking-tight">Recently explored</h2>
              <p className="mt-2 text-muted">Public repositories people broke down here. Only you can see this</p>
            </div>
            <Link href="/explore" className="text-sm text-muted underline decoration-line-strong underline-offset-4 transition-colors duration-150 hover:text-chalk">See all</Link>
          </div>
          <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {explored.map((i) => (
              <RepoCard key={i.fullName} {...i} meta={<><span>{i.stars.toLocaleString("en-US")} stars</span><span>{ago(i.at)}</span></>} />
            ))}
          </ul>
        </section>
      )}

      <section className="border-t border-line py-20">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
          <h2 className="text-2xl font-medium tracking-tight">Private repos, with the owner&apos;s permission</h2>
          <div>
            <p className="max-w-2xl leading-7 text-muted">
              Sign in with GitHub, then let Blueprint read the repos you choose. Access is read-only, you can remove it anytime in
              your GitHub settings, and a private repo&apos;s breakdown is shown only to people who can open that repo on GitHub.
              Nothing about it is saved or shared, and AI stays off until you turn it on for that repo.
            </p>
            <div className="mt-6"><PrivateRepoButtons /></div>
          </div>
        </div>
      </section>

      <section className="grid gap-12 border-t border-line py-20 md:grid-cols-2">
        <div>
          <h2 className="text-xl font-medium">Facts first, AI second</h2>
          <p className="mt-3 leading-7 text-muted">
            The stack, routes, schema, environment variables, security checks and diagrams are computed from the code: instant,
            free and never invented. AI only explains, and every explanation links to the files it came from. Each block says
            whether it is <span className="whitespace-nowrap text-chalk"><span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-mint align-middle" />from the code</span> or
            an <span className="whitespace-nowrap text-chalk"><span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-violet align-middle" />AI explanation</span>.
          </p>
        </div>
        <div>
          <h2 className="text-xl font-medium">Free to use</h2>
          <p className="mt-3 leading-7 text-muted">
            The automatic analysis is always free. AI explanations use a shared daily allowance and are saved per commit, so
            popular repos cost nothing to read. For more, add your own key in settings: Groq and Gemini keys are free, OpenAI and
            Claude keys are paid. It stays in your browser. <Link href="/about" className="text-chalk underline decoration-line-strong underline-offset-4 hover:decoration-chalk">How keys are handled</Link>
          </p>
        </div>
      </section>
    </div>
  );
}
