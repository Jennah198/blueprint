"use client";

import { btnPrimary, btnSecondary } from "./ui";
import { installHref, signInHref, useAuth } from "./Auth";

export function PrivateRepoButtons() {
  const { configured, user, loading } = useAuth();
  if (loading) return <div className="h-10 w-48" />;
  if (!configured) return <p className="text-sm text-faint">Not enabled on this server</p>;
  return (
    <div className="flex flex-wrap items-center gap-3">
      {!user && <a href={signInHref("/")} className={btnPrimary}>Sign in with GitHub</a>}
      <a href={installHref("/")} className={btnSecondary}>Choose repos Blueprint can read</a>
      {user && <p className="text-[13px] text-faint">Signed in as <span className="font-mono">@{user.login}</span>. Paste a private repo link above</p>}
    </div>
  );
}
