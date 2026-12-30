"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";

type Auth = { configured: boolean; user: { login: string; admin?: boolean } | null; loading: boolean; signOut: () => Promise<void> };
const AuthContext = createContext<Auth>({ configured: false, user: null, loading: true, signOut: async () => {} });
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<Omit<Auth, "signOut">>({ configured: false, user: null, loading: true });
  useEffect(() => {
    fetch("/api/auth/me").then((r) => r.json())
      .then((d: { configured: boolean; user: { login: string; admin?: boolean } | null }) => setState({ configured: !!d.configured, user: d.user ?? null, loading: false }))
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
    return <a href={signInHref()} className="inline-flex h-8 items-center whitespace-nowrap rounded-md px-2 text-[13px] text-muted transition-colors duration-150 hover:text-chalk">Sign in</a>;
  }
  return (
    <span className="flex items-center gap-2 whitespace-nowrap text-[13px] text-muted">
      {user.admin && <a href="/stats" className="hidden h-8 items-center rounded-md px-2 transition-colors duration-150 hover:text-chalk sm:inline-flex">Usage</a>}
      <span className="hidden font-mono lg:inline">@{user.login}</span>
      <button onClick={signOut} className="inline-flex h-8 items-center rounded-md px-2 transition-colors duration-150 hover:text-chalk">Sign out</button>
    </span>
  );
}
