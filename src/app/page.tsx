import Link from "next/link";
import { PrivateRepoButtons } from "@/components/PrivateRepoButtons";
import { RepoForm } from "@/components/RepoForm";

const EXAMPLES = [
  { repo: "fastapi/full-stack-fastapi-template", note: "FastAPI + React + PostgreSQL" },
  { repo: "shadcn-ui/taxonomy", note: "Next.js app with Prisma and auth" },
  { repo: "gothinkster/node-express-realworld-example-app", note: "Express REST API" },
  { repo: "excalidraw/excalidraw", note: "Large React frontend" },
];

const FEATURES = [
  { k: "01", t: "Building blocks", d: "Every framework, database and service the project uses, each with a one-line explanation of what it is." },
  { k: "02", t: "Architecture diagrams", d: "How the parts connect, drawn automatically, plus a request traced step by step through the system." },
  { k: "03", t: "Backend & frontend", d: "Routes and endpoints, pages and components, and how they're layered and talk to each other." },
  { k: "04", t: "Schema", d: "Entity-relationship diagrams read straight from Prisma, SQL, Django, SQLAlchemy or Mongoose models." },
  { k: "05", t: "Decisions", d: "Why it was built this way: the choices, the alternatives, and what each trade-off costs." },
  { k: "06", t: "Security, taught", d: "Automatic checks for leaked secrets and risky patterns, each with a short lesson on the principle behind it." },
  { k: "07", t: "Ask & re-derive", d: "Ask anything about the code, or rebuild the design yourself by answering a tutor's questions." },
  { k: "08", t: "Interview prep", d: "A 30-second pitch, likely questions with strong answers, and a mock interviewer who scores you." },
];

export default async function Home({ searchParams }: { searchParams: Promise<{ auth?: string }> }) {
  const { auth } = await searchParams;
  return (
    <div className="mx-auto max-w-6xl px-4">
      {(auth === "failed" || auth === "unavailable") && (
        <p role="alert" className="mt-6 rounded-lg border border-amber/40 bg-amber/10 p-3 text-sm text-amber">
          {auth === "failed" ? "GitHub sign-in didn't complete. Please try again." : "Private repositories aren't set up on this server yet."}
        </p>
      )}
      <section className="pb-14 pt-16 sm:pt-24">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-cyan">For curious builders & interview prep</p>
        <h1 className="mt-4 max-w-3xl text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl">
          See how any GitHub project is <span className="text-cyan">actually built</span>.
        </h1>
        <p className="mt-5 max-w-2xl text-lg leading-relaxed text-muted">
          Paste a public repository. Blueprint maps its stack, architecture, schema, backend, frontend and security from the code
          itself, then explains the <em>why</em> and helps you rehearse talking about it.
        </p>
        <div className="mt-8 max-w-2xl"><RepoForm autoFocus /></div>
        <div className="mt-6 flex flex-wrap gap-2">
          {EXAMPLES.map((e) => (
            <Link key={e.repo} href={`/r/${e.repo}`} className="group rounded-lg border border-line bg-paper/60 px-3 py-2 hover:border-cyan">
              <span className="block font-mono text-xs text-chalk group-hover:text-cyan">{e.repo}</span>
              <span className="block text-[0.7rem] text-faint">{e.note}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="border-t border-line py-14">
        <h2 className="font-mono text-xs uppercase tracking-[0.2em] text-faint">What you get</h2>
        <ul className="mt-6 grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f) => (
            <li key={f.k} className="bg-paper p-5">
              <p className="font-mono text-xs text-cyan">{f.k}</p>
              <h3 className="mt-2 font-medium">{f.t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{f.d}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="border-t border-line py-14">
        <div className="grid gap-6 md:grid-cols-[1fr_auto] md:items-center">
          <div>
            <h2 className="text-xl font-semibold">Private repos too, with the owner&apos;s permission</h2>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">
              Sign in with GitHub, then let Blueprint read the specific repos you choose. Access is read-only, you can remove it
              anytime in your GitHub settings, and a private repo&apos;s breakdown is only shown to people who can open that repo on
              GitHub. Nothing about it is saved or shared, and AI stays off until you turn it on for that repo.
            </p>
          </div>
          <PrivateRepoButtons />
        </div>
      </section>

      <section className="grid gap-8 border-t border-line py-14 md:grid-cols-2">
        <div>
          <h2 className="text-xl font-semibold">Facts first, AI second</h2>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            The stack, routes, schema, environment variables, security checks and diagrams are computed directly from the code:
            instant, free and never invented. AI is used only to <em>explain</em>, and every explanation links to the files it
            came from so you can check it. Each item is labelled <span className="text-mint">from the code</span> or <span className="text-violet">AI explanation</span>.
          </p>
        </div>
        <div>
          <h2 className="text-xl font-semibold">Free to use</h2>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            The automatic analysis is always free. AI explanations use a shared daily allowance, and explanations are saved per
            commit, so popular repos cost nothing to read. For more, add your own free Groq key or an Anthropic key in settings;
            it stays in your browser. <Link href="/about" className="text-cyan underline">How keys are handled</Link>.
          </p>
        </div>
      </section>
    </div>
  );
}
