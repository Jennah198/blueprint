"use client";

import { installHref, signInHref, useAuth } from "./Auth";

export function PrivateRepoButtons() {
  const { configured, user, loading } = useAuth();
  if (loading) return <div className="h-10 w-48" />;
  if (!configured) return <p className="text-xs text-faint">Not enabled on this server.</p>;
  return (
    <div className="flex flex-col gap-2 sm:flex-row md:flex-col">
      {!user && <a href={signInHref("/")} className="rounded-md bg-cyan px-4 py-2 text-center text-sm font-medium text-ink">Sign in with GitHub</a>}
      <a href={installHref("/")} className="rounded-md border border-line-strong px-4 py-2 text-center text-sm hover:border-cyan">Choose repos Blueprint can read</a>
      {user && <p className="text-center text-xs text-faint">Signed in as <span className="font-mono">@{user.login}</span>. Paste a private repo link above.</p>}
    </div>
  );
}
