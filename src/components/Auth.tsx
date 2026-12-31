"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "@/lib/client";
import { forgetSession, wipeBrowser } from "@/lib/memory";

type User = { login: string; admin?: boolean };
type State = { configured: boolean; user: User | null; loading: boolean };
type Auth = State & {
  signingOut: boolean;
  signOutError: string;
  /** Signs out, optionally clearing everything saved in this browser too. */
  signOut: (clearBrowser?: boolean) => Promise<void>;
};
const AuthContext = createContext<Auth>({ configured: false, user: null, loading: true, signingOut: false, signOutError: "", signOut: async () => {} });
export const useAuth = () => useContext(AuthContext);

const CHANNEL = "blueprint-auth";
let leaving = false; // this tab hears its own announcement too, and already knows where it's going

/** Tells Blueprint's other open tabs that nobody is signed in any more, so they don't keep showing private pages. */
export function announceSignOut() {
  leaving = true;
  try { const c = new BroadcastChannel(CHANNEL); c.postMessage("signed-out"); c.close(); } catch { /* an old browser: the other tabs find out on their next request */ }
}

/** A full page load (not client navigation) so nothing from a private repo stays in memory. */
export function leaveTo(path: string) {
  window.location.replace(path);
}

async function whoAmI(): Promise<Omit<State, "loading">> {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch("/api/auth/me", { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const d = (await r.json()) as { configured: boolean; user: User | null };
      return { configured: !!d.configured, user: d.user ?? null };
    } catch (e) {
      if (attempt >= 2) throw e;
      await new Promise((done) => setTimeout(done, 1000 * (attempt + 1))); // a slow connection shouldn't make the buttons vanish
    }
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>({ configured: false, user: null, loading: true });
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");

  useEffect(() => {
    whoAmI().then((d) => setState({ ...d, loading: false })).catch(() => setState({ configured: false, user: null, loading: false }));
    // the Back button can bring a page back exactly as it was, still showing someone who has since signed out
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) window.location.reload(); };
    window.addEventListener("pageshow", onShow);
    let channel: BroadcastChannel | undefined;
    try {
      channel = new BroadcastChannel(CHANNEL);
      channel.onmessage = () => { if (leaving) return; forgetSession(); leaveTo("/?auth=signedout"); };
    } catch { /* an old browser */ }
    return () => { window.removeEventListener("pageshow", onShow); channel?.close(); };
  }, []);

  const signOut = useCallback(async (clearBrowser = false) => {
    setSigningOut(true);
    setSignOutError("");
    try {
      await api("/api/auth/logout", {});
    } catch {
      // still signed in: say so instead of pretending
      setSigningOut(false);
      setSignOutError("Couldn't sign you out. Check your connection and try again");
      return;
    }
    if (clearBrowser) wipeBrowser(); else forgetSession();
    announceSignOut();
    leaveTo("/?auth=signedout");
  }, []);
  return <AuthContext.Provider value={{ ...state, signingOut, signOutError, signOut }}>{children}</AuthContext.Provider>;
}

const here = () => (typeof window === "undefined" ? "/" : window.location.pathname + window.location.hash);
export const signInHref = (next?: string) => `/api/auth/github/login?next=${encodeURIComponent(next ?? here())}`;
export const installHref = (next?: string) => `/api/auth/github/install?next=${encodeURIComponent(next ?? here())}`;

export function AuthButton() {
  const { configured, user, loading, signOut, signingOut, signOutError } = useAuth();
  if (loading || !configured) return null;
  if (!user) {
    return <a href={signInHref()} className="inline-flex h-8 items-center whitespace-nowrap rounded-md px-2 text-[13px] text-muted transition-colors duration-150 hover:text-chalk">Sign in</a>;
  }
  const item = "h-8 items-center rounded-md px-2 transition-colors duration-150 hover:text-chalk";
  return (
    <span className="relative flex items-center whitespace-nowrap text-[13px] text-muted">
      {user.admin && <a href="/stats" className={`hidden sm:inline-flex ${item}`}>Usage</a>}
      <Link href="/account" title={`Signed in as @${user.login}`} className={`inline-flex ${item}`}>
        <span className="lg:hidden">Account</span><span className="hidden font-mono lg:inline">@{user.login}</span>
      </Link>
      {/* on a phone there's no room here: Account opens with the same button at the top */}
      <button onClick={() => void signOut()} disabled={signingOut} className={`hidden disabled:opacity-60 sm:inline-flex ${item}`}>{signingOut ? "Signing out" : "Sign out"}</button>
      {signOutError && <span role="alert" className="absolute right-0 top-full z-40 mt-2 rounded-lg border border-amber/30 bg-paper px-3 py-2 text-amber">{signOutError}</span>}
    </span>
  );
}
