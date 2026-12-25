import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy & security", description: "What Blueprint sends where, how API keys are handled, and how the site protects itself." };

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-14">
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-cyan">Privacy & security</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">What happens to your data</h1>
      <div className="mt-8 space-y-8 text-sm leading-relaxed text-muted">
        <section>
          <h2 className="text-base font-medium text-chalk">Repositories</h2>
          <p className="mt-2">Blueprint reads <strong className="text-chalk">public</strong> GitHub repositories only, through GitHub&apos;s official API and raw-file host. It refuses private repositories even if its own token could see them. It reads at most about 120 of the most informative files (manifests, schemas, routes, entry points), never runs any of the code, and keeps results in a cache for a short time so repeat visits are fast.</p>
        </section>
        <section>
          <h2 className="text-base font-medium text-chalk">AI explanations</h2>
          <p className="mt-2">When you ask for an explanation, a selection of the repository&apos;s files and the computed facts are sent to the AI provider: Groq for the free allowance or your Groq key, Anthropic for your Anthropic key. Explanations of a public repository are saved per commit and shown to later visitors, so nothing personal should go in them; your chat questions are not saved.</p>
          <p className="mt-2">Repository text is treated as untrusted data: the AI is told never to follow instructions found inside it, it has no tools and can&apos;t browse, and any file it cites that doesn&apos;t exist is removed before you see the answer.</p>
        </section>
        <section>
          <h2 className="text-base font-medium text-chalk">Your API key</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>Stored only in your browser: for this tab by default, or on this device if you tick “remember”.</li>
            <li>Sent over HTTPS with each AI request to Blueprint&apos;s server, which passes it to the provider for that single request.</li>
            <li>Never written to a database, cache or log, and removed from any error message.</li>
            <li>Good practice: create a key just for Blueprint, with a spending limit, and delete it when you&apos;re done.</li>
          </ul>
        </section>
        <section>
          <h2 className="text-base font-medium text-chalk">How the site protects itself and you</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>A strict Content-Security-Policy with a fresh random value for each page view, so only the site&apos;s own scripts can run.</li>
            <li>AI-written text is rendered as Markdown without raw HTML; links only work if they are normal web links.</li>
            <li>Diagrams are generated from analysed data, not written by the AI, and every label is cleaned before drawing.</li>
            <li>The API accepts only same-origin requests, caps request size, and limits how much one visitor and the whole site can use per day.</li>
            <li>Only GitHub hosts are ever fetched, so the server can&apos;t be used to reach other addresses.</li>
            <li>Secrets found in a repository are shown masked, never in full.</li>
          </ul>
        </section>
        <section>
          <h2 className="text-base font-medium text-chalk">No tracking</h2>
          <p className="mt-2">No analytics, ads or third-party scripts. Your recent repositories and settings live in your own browser storage. Your IP address is used only to count daily limits; the counters expire automatically.</p>
        </section>
        <section>
          <h2 className="text-base font-medium text-chalk">Limits of the automatic checks</h2>
          <p className="mt-2">The security checks look for common mistakes with patterns. They can miss problems and occasionally flag something harmless. A clean result is not a security audit.</p>
        </section>
      </div>
    </div>
  );
}
