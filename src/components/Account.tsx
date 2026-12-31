"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import { api, ApiError } from "@/lib/client";
import { wipeBrowser } from "@/lib/memory";
import type { Installation } from "@/lib/server/session";
import { announceSignOut, leaveTo, signInHref, useAuth } from "./Auth";
import { btnPrimary, btnQuiet, btnSecondary } from "./ui";

type Deleted = { revoked: boolean; installed: Installation[] | null };
// handed to the fresh page that follows a deletion, and read once
const DONE = "blueprint-deleted";
const INSTALLED = "https://github.com/settings/installations";
const AUTHORIZED = "https://github.com/settings/apps/authorizations";

export function Account() {
  const { configured, user, loading, signOut, signingOut, signOutError } = useAuth();
  const [deleted, setDeleted] = useState<Deleted | null>(null);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(DONE);
      if (!raw) return;
      sessionStorage.removeItem(DONE);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDeleted(JSON.parse(raw) as Deleted);
    } catch { /* nothing to show */ }
  }, []);

  return (
    <div className="mx-auto max-w-3xl px-6 pb-24 pt-12">
      {deleted ? <Goodbye {...deleted} /> : (
        <>
          <h1 className="text-3xl font-medium tracking-tight">Your account</h1>
          {loading ? <p className="mt-4 text-muted">Checking who&apos;s signed in</p> : !user ? (
            <>
              <p className="mt-4 leading-7 text-muted">You&apos;re not signed in on this browser. {configured && "To delete your account, sign in first so Blueprint knows it's yours."}</p>
              {configured && <a href={signInHref("/account")} className={`${btnPrimary} mt-6`}>Sign in with GitHub</a>}
            </>
          ) : (
            <>
              <p className="mt-4 text-muted">Signed in with GitHub as <span className="font-mono text-chalk">@{user.login}</span></p>
              <section className="mt-10">
                <h2 className="text-lg font-medium">Sign out</h2>
                <p className="mt-2 text-sm leading-6 text-muted">
                  Your library, saved explanations and AI key stay in this browser for next time. On a shared computer, clear them too.
                </p>
                <div className="mt-4 flex flex-wrap gap-3">
                  <button className={btnPrimary} disabled={signingOut} onClick={() => void signOut()}>{signingOut ? "Signing out" : "Sign out"}</button>
                  <button className={btnSecondary} disabled={signingOut} onClick={() => void signOut(true)}>Sign out and clear this browser</button>
                </div>
                {signOutError && <p role="alert" className="mt-3 text-sm text-amber">{signOutError}</p>}
              </section>
              <DeleteAccount login={user.login} busy={signingOut} />
            </>
          )}
        </>
      )}
    </div>
  );
}

function DeleteAccount({ login, busy }: { login: string; busy: boolean }) {
  const [asking, setAsking] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<{ message: string; expired: boolean } | null>(null);
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (asking) keep.current?.focus(); }, [asking]);

  const remove = async () => {
    setWorking(true);
    setError(null);
    try {
      const done = await api<Deleted>("/api/auth/delete", {});
      wipeBrowser();
      sessionStorage.setItem(DONE, JSON.stringify(done));
      announceSignOut();
      leaveTo("/account");
    } catch (e) {
      setWorking(false);
      setError({ message: e instanceof ApiError ? e.message : "Something went wrong.", expired: e instanceof ApiError && e.code === "expired" });
    }
  };

  return (
    <section className="mt-12 border-t border-line pt-10">
      <h2 className="text-lg font-medium">Delete your account</h2>
      <p className="mt-2 text-sm leading-6 text-muted">This removes:</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-muted">
        <li>Your sign-in on every device, and Blueprint&apos;s permission to sign you in with GitHub</li>
        <li>The entry that counts you as a user, and any private repo still in Blueprint&apos;s memory</li>
        <li>The library, explanations, conversations and AI key saved in this browser</li>
      </ul>
      <p className="mt-3 text-sm leading-6 text-muted">
        Nothing on GitHub is deleted: your repositories stay as they are. If you gave Blueprint access to private repos, you&apos;ll
        get a link to uninstall it there.
      </p>
      {asking ? (
        <div role="group" aria-label="Confirm" className="mt-5 rounded-xl border border-rose/30 bg-rose/5 p-4">
          <p className="text-sm">Delete the Blueprint account of <span className="font-mono">@{login}</span>? This can&apos;t be undone</p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button ref={keep} className={btnSecondary} disabled={working} onClick={() => { setAsking(false); setError(null); }}>Keep my account</button>
            <button disabled={working} onClick={() => void remove()}
              className="inline-flex h-10 items-center rounded-lg border border-rose/40 px-4 text-sm text-rose transition-colors duration-150 hover:bg-rose/10 disabled:pointer-events-none disabled:opacity-40">
              {working ? "Deleting" : "Delete everything"}
            </button>
          </div>
          {error && <p role="alert" className="mt-3 text-sm text-amber">{error.message} {error.expired && <a href={signInHref("/account")} className="underline underline-offset-4">Sign in again</a>}</p>}
        </div>
      ) : (
        <button disabled={busy} onClick={() => setAsking(true)}
          className="mt-5 inline-flex h-10 items-center rounded-lg border border-line-strong px-4 text-sm text-rose transition-colors duration-150 hover:bg-rose/10 disabled:opacity-40">Delete my account</button>
      )}
    </section>
  );
}

function Out({ href, children }: { href: string; children: React.ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className={btnSecondary}>{children} <ExternalLink size={14} strokeWidth={1.5} aria-hidden /></a>;
}

/** After deletion: what's done, and only the steps that are really left. */
function Goodbye({ revoked, installed }: Deleted) {
  const left = !revoked || installed === null || installed.length > 0;
  return (
    <div role="status">
      <h1 className="text-3xl font-medium tracking-tight">Your account is deleted</h1>
      <p className="mt-4 leading-7 text-muted">You&apos;re signed out, and what Blueprint kept about you is removed, in this browser too. Only the counter for your free daily AI allowance is left, and it expires on its own in about a day.</p>
      {!left && <p className="mt-2 leading-7 text-muted">Blueprint isn&apos;t installed on any of your repositories, so there&apos;s nothing left to do.</p>}
      {(installed === null || installed.length > 0) && (
        <section className="mt-8 rounded-xl border border-line bg-paper p-5">
          <h2 className="font-medium">{installed === null ? "Check that the app is uninstalled" : "One step left: uninstall the app"}</h2>
          <p className="mt-2 text-sm leading-6 text-muted">
            {installed === null
              ? "GitHub didn't answer when asked where Blueprint is installed. Open your GitHub settings, and if Blueprint is listed, choose Configure, then Uninstall."
              : "Blueprint is still installed on GitHub, and only you can remove it. Open the page and choose Uninstall at the bottom. For an organisation, one of its owners has to do it."}
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            {installed === null ? <Out href={INSTALLED}>Open GitHub settings</Out> : installed.map((i) => <Out key={i.url} href={i.url}>Uninstall from {i.account}</Out>)}
          </div>
        </section>
      )}
      {!revoked && (
        <section className="mt-6 rounded-xl border border-amber/30 bg-amber/5 p-5">
          <h2 className="font-medium">Remove the sign-in permission by hand</h2>
          <p className="mt-2 text-sm leading-6 text-muted">GitHub didn&apos;t confirm that Blueprint&apos;s permission was removed. On this page, find Blueprint and choose Revoke.</p>
          <div className="mt-4"><Out href={AUTHORIZED}>Open authorized apps</Out></div>
        </section>
      )}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className={`${btnQuiet} mt-8`}>Back to Blueprint</a>
    </div>
  );
}
