"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";

type Auth = { configured: boolean; user: { login: string } | null; loading: boolean; signOut: () => Promise<void> };
const AuthContext = createContext<Auth>({ configured: false, user: null, loading: true, signOut: async () => {} });
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<Omit<Auth, "signOut">>({ configured: false, user: null, loading: true });
  useEffect(() => {
    fetch("/api/auth/me").then((r) => r.json())
      .then((d: { configured: boolean; user: { login: string } | null }) => setState({ configured: !!d.configured, user: d.user ?? null, loading: false }))
      .catch(() => setState({ configured: false, user: null, loading: false }));
  }, []);
  const signOut = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    // A full page load (not client navigation) so nothing from a private repo stays in memory.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/");
  }, []);
  return <AuthContext.Provider value={{ ...state, signOut }}>{children}</AuthContext.Provider>;
}

const here = () => (typeof window === "undefined" ? "/" : window.location.pathname + window.location.hash);
export const signInHref = (next?: string) => `/api/auth/github/login?next=${encodeURIComponent(next ?? here())}`;
export const installHref = (next?: string) => `/api/auth/github/install?next=${encodeURIComponent(next ?? here())}`;

export function AuthButton() {
  const { configured, user, loading, signOut } = useAuth();
  if (loading || !configured) return null;
  if (!user) {
    return <a href={signInHref()} className="rounded-md border border-line px-3 py-1.5 text-xs text-muted hover:border-line-strong hover:text-chalk">Sign in with GitHub</a>;
  }
  return (
    <span className="flex items-center gap-2 text-xs text-muted">
      <span className="hidden font-mono sm:inline">@{user.login}</span>
      <button onClick={signOut} className="rounded-md border border-line px-2 py-1 hover:border-line-strong hover:text-chalk">Sign out</button>
    </span>
  );
}
