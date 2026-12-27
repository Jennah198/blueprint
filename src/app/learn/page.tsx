import type { Metadata } from "next";
import Link from "next/link";
import { Inline } from "@/components/ui";

export const metadata: Metadata = {
  title: "How to read a codebase",
  description: "A practical method for understanding any software project, plus the security habits every builder should have.",
};

const STEPS = [
  { t: "Start with the problem, not the code", d: "Read the README and ask: what does this do, for whom, and what would break if it didn't exist? Every design decision serves that problem. If you can't say it in one sentence, you'll get lost in the files." },
  { t: "Find the manifests", d: "package.json, requirements.txt, pyproject.toml, go.mod, Cargo.toml, pubspec.yaml. They list the building blocks. Dependencies tell you the architecture before you open a single source file: Express means a Node server, Prisma means a SQL database accessed through models, Celery means background jobs." },
  { t: "Locate the entry points", d: "Where does execution start? main.py, index.js, server.ts, app/page.tsx, cmd/, manage.py. Also look at the scripts section (\"dev\", \"start\") and the Dockerfile's CMD: that's literally how the app is launched." },
  { t: "Draw the boxes and arrows", d: "Before reading deeply, sketch the parts: client, server, database, outside services (payments, email, AI, storage). Then draw who calls whom. This map is what interviewers mean by \"walk me through the architecture\"." },
  { t: "Follow one request end to end", d: "Pick the most important user action (sign up, buy a ticket, send a message) and trace it: the button, the request, the route, the handler, the database query, the response. One full trace teaches you more than skimming fifty files." },
  { t: "Read the data model", d: "Schemas and models are the skeleton of most apps. Entities and their relationships (one-to-many, many-to-many) tell you what the business actually is. Ask why each relation exists and what would happen if it were different." },
  { t: "Ask \"why\" about each choice", d: "Why this database and not another? Why a separate worker? Why server-side rendering? For each choice, name an alternative and what was traded away. That's the difference between knowing a project and being able to defend it." },
  { t: "Check how it can fail", d: "What happens on bad input, a slow external API, or a crashed process? Look for validation, error handling, retries and timeouts. Mature code is mostly about the unhappy paths." },
  { t: "Re-derive it", d: "Close the code and try to explain the design from memory, or answer questions about it. The gaps you find are exactly what to reread. Blueprint's re-derive mode does this with you, one question at a time." },
];

const SECURITY = [
  { t: "Secrets never go in code", d: "API keys, database passwords and tokens belong in environment variables or a secret manager. Commit a .env.example with empty values and put .env in .gitignore. If a secret is ever pushed, rotate it: git history keeps it even after you delete the line." },
  { t: "Fail loudly on missing configuration", d: "`process.env.JWT_SECRET || \"dev-secret\"` means a misconfigured server quietly runs with a secret everyone can read on GitHub. Stop at startup with a clear error instead." },
  { t: "Never trust input", d: "Everything from the outside (form fields, URL parameters, headers, uploaded files, webhooks, even text an AI produced) can be crafted by an attacker. Validate shape and size at the boundary (zod, pydantic, serializers) and reject what you don't expect." },
  { t: "Keep data and code separate", d: "SQL injection, command injection, XSS and prompt injection are one bug in different clothes: untrusted text is treated as instructions. Use parameterised queries, avoid eval and shell strings, let your framework escape HTML, and fence untrusted text off from an AI's instructions." },
  { t: "Authentication is not authorisation", d: "Knowing who someone is (login) is different from deciding what they may do. Check permission on every request, on the server, for the specific record: \"is this user allowed to edit this order?\". Hiding a button is not access control." },
  { t: "Store passwords with a slow hash", d: "bcrypt, scrypt or argon2, never MD5, SHA-1 or plain SHA-256. Slow hashes make stolen password databases expensive to crack." },
  { t: "Least privilege", d: "Give each key, token, database user and service only the access it needs. A read-only token that leaks is an incident; an admin token that leaks is a disaster." },
  { t: "Limit what one visitor can do", d: "Rate limits, request size caps and timeouts protect your server, your bill and other users. Anything that costs money per call (AI, SMS, email) needs a limit." },
  { t: "Don't let the server fetch arbitrary URLs", d: "If users can make your server request a URL, they can aim it at internal addresses (SSRF). Allow-list the hosts you call. Blueprint, for example, only ever talks to GitHub's API and raw-file hosts." },
  { t: "Defence in depth", d: "Assume one layer will fail. Security headers (Content-Security-Policy, X-Frame-Options), HTTPS everywhere, dependency updates (Dependabot) and lockfiles each catch what another layer misses." },
];

export default function LearnPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 pb-24 pt-12">
      <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">How to read a codebase</h1>
      <p className="mt-4 text-lg leading-relaxed text-muted">
        Whether you&apos;re joining a team, studying an open-source project, or explaining something you built with AI, the method is
        the same. Blueprint automates the first steps so you can spend your time on the ones that build understanding.
      </p>

      <ol className="mt-10 space-y-6">
        {STEPS.map((s, i) => (
          <li key={s.t} className="flex gap-4">
            <span className="mt-1 font-mono text-sm tabular-nums text-faint">{String(i + 1).padStart(2, "0")}</span>
            <div><h2 className="font-medium">{s.t}</h2><p className="mt-1 text-sm leading-relaxed text-muted">{s.d}</p></div>
          </li>
        ))}
      </ol>

      <h2 id="security" className="mt-16 text-2xl font-medium tracking-tight">The security mindset</h2>
      <p className="mt-3 leading-relaxed text-muted">
        Security isn&apos;t a feature you add at the end; it&apos;s a way of reading code. For every part of a system, ask: what
        does this trust, and what if that trust is wrong? These ten habits cover most real-world incidents in student and
        startup projects.
      </p>
      <dl className="mt-8 grid gap-x-8 sm:grid-cols-2">
        {SECURITY.map((s) => (
          <div key={s.t} className="border-t border-line py-5">
            <dt className="text-[15px] font-medium text-chalk">{s.t}</dt>
            <dd className="mt-2 text-sm leading-6 text-muted"><Inline text={s.d} /></dd>
          </div>
        ))}
      </dl>

      <h2 className="mt-16 text-2xl font-medium tracking-tight">Talking about a project in an interview</h2>
      <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted">
        <li><strong className="text-chalk">Open with the problem</strong> and who it&apos;s for, in two sentences, before any technology.</li>
        <li><strong className="text-chalk">Draw the architecture</strong> and trace one request through it.</li>
        <li><strong className="text-chalk">Explain two or three decisions</strong> with the alternative you rejected and why.</li>
        <li><strong className="text-chalk">Name a weakness</strong> and how you&apos;d fix it with more time (scaling, testing, security). It shows judgement, not failure.</li>
        <li><strong className="text-chalk">Be honest about AI help.</strong> Interviewers care that you understand every line you ship; re-deriving the design is how you get there.</li>
      </ul>

      <div className="mt-14 rounded-xl border border-cyan/40 bg-cyan/5 p-6">
        <p className="font-medium">Try it on a real project</p>
        <p className="mt-1 text-sm text-muted">Paste any public repository, including your own, and work through the tabs in order.</p>
        <Link href="/" className="mt-4 inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-chalk px-4 text-sm font-medium text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.4)] transition-[background-color,transform] duration-150 hover:opacity-90 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40">Analyse a repo</Link>
      </div>
    </div>
  );
}
