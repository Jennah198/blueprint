import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy & security", description: "What Blueprint sends where, how API keys are handled, and how the site protects itself." };

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 pb-24 pt-12">
      <h1 className="text-3xl font-medium tracking-tight">What happens to your data</h1>
      <div className="mt-8 space-y-8 text-sm leading-relaxed text-muted">
        <section>
          <h2 className="text-base font-medium text-chalk">Repositories</h2>
          <p className="mt-2">Blueprint reads public GitHub repositories through GitHub&apos;s official API and raw-file host. It reads at most about 150 of the most informative files (manifests, schemas, routes, entry points, spread across the parts of a big repo), never runs any of the code, and keeps results of public repos in a shared cache for a short time so repeat visits are fast. The Evolution tab also reads the commit messages and compares the code at up to 8 points in its history; that result is kept for two weeks.</p>
        </section>
        <section>
          <h2 className="text-base font-medium text-chalk">Private repositories</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>Only with the owner&apos;s permission: they install the Blueprint GitHub App and pick which repos it may read. The access is read-only (code and basic repo details, nothing else), and they can remove it anytime in their GitHub settings.</li>
            <li>Only for people allowed to see the repo: you sign in with GitHub, and Blueprint reads the repo with your sign-in. GitHub only lets that sign-in reach repos you can access and the owner has approved. Everyone else gets &ldquo;not found&rdquo;.</li>
            <li>Nothing is shared or kept: a private repo&apos;s breakdown is never put in the shared cache, never shown to other visitors, and is held in server memory for at most 10 minutes for you alone. It isn&apos;t added to your library or to Explore, and its explanations and conversations aren&apos;t saved in your browser.</li>
            <li>AI is off until you turn it on for that repo, because AI explanations send excerpts of the code to the AI provider. Private answers aren&apos;t saved.</li>
            <li>Your sign-in lives in an encrypted, HttpOnly cookie for at most 8 hours. Signing out revokes it at GitHub, not just in your browser.</li>
            <li>You can delete your account on the <a href="/account" className="text-chalk underline decoration-line-strong underline-offset-4">account page</a>. It removes the entry that counts you, any private repo still in memory, Blueprint&apos;s permission to sign you in, and what&apos;s saved in that browser. You uninstall the app from your repositories on GitHub; the page links to it. The counter for the free daily AI allowance (your GitHub ID number and a count) expires on its own in about a day.</li>
          </ul>
        </section>
        <section>
          <h2 className="text-base font-medium text-chalk">AI explanations</h2>
          <p className="mt-2">When you ask for an explanation, a selection of the repository&apos;s files and the computed facts are sent to the AI provider: Groq for the free allowance, or the service whose key you added (Groq, Google Gemini, OpenAI or Anthropic). On Google&apos;s free Gemini tier, Google may use what you send to improve its products, so use a paid key or another service for private code. Explanations of a public repository are saved per commit and shown to later visitors, so nothing personal should go in them; your chat questions are not saved.</p>
          <p className="mt-2">Repository text is treated as untrusted data: the AI is told never to follow instructions found inside it, it has no tools and can&apos;t browse, and any file it cites that doesn&apos;t exist is removed before you see the answer. Secret values found in files are replaced before they are sent, and committed .env files are never sent at all.</p>
          <h2 className="mt-6 text-base font-medium text-chalk">How answers are checked</h2>
          <p className="mt-2">AI text is useful but not trusted. Before an explanation is shown, Blueprint checks each claim it can, sentence by sentence, against what it read from the repository: endpoints against the routes it found, technologies against the detected stack, tables against the parsed schema, and quoted lines against the files themselves. Claims that don&apos;t match are removed, and decisions without findable evidence are marked as inferred. Each answer says how many claims were checked and what was removed. Code samples in chat answers that aren&apos;t copied from the repository are labelled.</p>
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
            <li>GitHub sign-in uses a random state value and PKCE, so a sign-in can&apos;t be started or finished by another site.</li>
            <li>Secrets found in a repository are shown masked, never in full.</li>
          </ul>
        </section>
        <section>
          <h2 className="text-base font-medium text-chalk">What is counted and stored</h2>
          <p className="mt-2">No ads, no third-party scripts and no analytics service. Your IP address is used to enforce daily limits; those counters expire automatically.</p>
          <p className="mt-2">
            To know how many people use the site, Blueprint keeps a few counts, visible only to its owner: how many analyses have run,
            which public repositories were analysed (public names only; private repositories are counted, never named), how many AI
            answers were written, and how many people signed in. Signed-in people are counted by a keyed hash of their GitHub ID,
            never their name or email. Visitors are counted approximately, once per day, from a keyed hash that can&apos;t be turned
            back into an IP address and can&apos;t link one day to the next. When something fails on the server (the AI provider, a timeout, a crash), a short note of where and why is kept for the
            owner to fix it (and, if she has turned alerts on, sent to her on Telegram): no IP address, no account, no private
            repository names, and secrets are removed from the message.
          </p>
          <p className="mt-2">Your colour theme is kept in a small cookie so the page loads in the right colours.</p>
          <p className="mt-2">
            Your library lives in your own browser storage (localStorage): the public repositories you opened, the AI explanations
            you got and your conversations about them, so they survive a refresh, closing the tab or signing out. None of it is sent
            to Blueprint. It stays until you clear it on the <a href="/library" className="text-chalk underline decoration-line-strong underline-offset-4">library page</a> or
            in your browser settings. Anyone using the same browser profile can see it.
          </p>
          <p className="mt-2">
            Blueprint also keeps a list of public repositories recently analysed (name, description, stack, stars, never who looked). Like the counts above, it is visible only to the site owner.
          </p>
        </section>
        <section>
          <h2 className="text-base font-medium text-chalk">If you own a repository</h2>
          <p className="mt-2">
            Blueprint reads only what GitHub already shows everyone: public repositories, and private ones whose owner installed
            Blueprint&apos;s GitHub App. To stop Blueprint reading a private repository, uninstall the app or remove that repository
            from it in your GitHub settings; it takes effect at once.
          </p>
          <p className="mt-2">
            To have a public repository left out, <a href="https://github.com/Jennah198/blueprint/issues/new?title=Please%20leave%20out%20my%20repository" target="_blank" rel="noopener noreferrer" className="text-chalk underline decoration-line-strong underline-offset-4">open an issue on GitHub</a> from
            the account that owns it, naming the repository (or the whole account). Once it&apos;s on the list, Blueprint refuses to
            analyse, explain or answer questions about it, and its saved summary and share card are no longer shown. Saved data
            about it expires on its own. Removal is done by hand, so it can take a few days.
          </p>
        </section>
        <section>
          <h2 className="text-base font-medium text-chalk">Limits of the automatic checks</h2>
          <p className="mt-2">The security checks look for common mistakes with patterns. They can miss problems and occasionally flag something harmless. A clean result is not a security audit.</p>
        </section>
        <section>
          <h2 className="text-base font-medium text-chalk">Who made this</h2>
          <p className="mt-2">
            Blueprint is made by Nezira Worku. More of her work is at{" "}
            <a href="https://nezira.work" target="_blank" rel="noopener" className="text-chalk underline decoration-line-strong underline-offset-4">nezira.work</a>.
            The code is open source on{" "}
            <a href="https://github.com/Jennah198/blueprint" target="_blank" rel="noopener noreferrer" className="text-chalk underline decoration-line-strong underline-offset-4">GitHub</a>.
          </p>
        </section>
      </div>
    </div>
  );
}
