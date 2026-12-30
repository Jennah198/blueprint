import type { Metadata, Viewport } from "next";
import { B_PATH } from "@/lib/brand";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import { AuthButton, AuthProvider } from "@/components/Auth";
import { SettingsButton, SettingsProvider } from "@/components/Settings";
import { ThemeButton, ThemeProvider } from "@/components/Theme";
import { THEME_COLOR, THEME_COOKIE, validTheme } from "@/lib/theme";
import { viewerIsAdmin } from "@/lib/server/stats";
import "./globals.css";
import { SITE } from "@/lib/site";

// IBM Plex: an engineering typeface family, the sans for reading and its mono for code, paths and figures
const plexSans = IBM_Plex_Sans({ variable: "--font-plex-sans", subsets: ["latin"], weight: ["400", "500", "600"] });
const plexMono = IBM_Plex_Mono({ variable: "--font-plex-mono", subsets: ["latin"], weight: ["400", "500"] });


export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  openGraph: { type: "website", siteName: "Blueprint" },
  twitter: { card: "summary_large_image" },
  title: { default: "Blueprint: see how any GitHub project is built", template: "%s · Blueprint" },
  description: "Paste a public GitHub repo and get its building blocks, architecture, schema, security and design decisions explained, with diagrams, Q&A and interview practice.",
  robots: { index: true, follow: true },
  authors: [{ name: "Nezira Worku", url: "https://nezira.work" }],
  creator: "Nezira Worku",
};

export async function generateViewport(): Promise<Viewport> {
  const theme = validTheme((await cookies()).get(THEME_COOKIE)?.value);
  return theme === "system"
    ? { themeColor: [{ media: "(prefers-color-scheme: light)", color: THEME_COLOR.paper }, { media: "(prefers-color-scheme: dark)", color: THEME_COLOR.ink }], colorScheme: "dark light" }
    : { themeColor: THEME_COLOR[theme], colorScheme: theme === "paper" ? "light" : "dark" };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Reading the request headers makes every page render per request, so each one gets the fresh
  // CSP nonce set in src/proxy.ts (Next.js adds it to its own scripts automatically).
  await headers();
  const theme = validTheme((await cookies()).get(THEME_COOKIE)?.value);
  const admin = await viewerIsAdmin();
  return (
    <html lang="en" data-theme={theme} className={`${plexSans.variable} ${plexMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <ThemeProvider initial={theme}>
        <AuthProvider>
        <SettingsProvider>
          <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-chalk focus:px-3 focus:py-2 focus:text-ink">Skip to content</a>
          <header className="sticky top-0 z-30 border-b border-line bg-ink/85 backdrop-blur">
            <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4 sm:gap-8 sm:px-6">
              <Link href="/" className="flex items-center gap-2 text-[15px] font-medium">
                <Logo /> Blueprint
              </Link>
              <nav className="flex gap-6 whitespace-nowrap text-sm text-muted">
                {admin && <Link href="/explore" className="hidden transition-colors duration-150 hover:text-chalk sm:inline">Explore</Link>}
                <Link href="/library" className="transition-colors duration-150 hover:text-chalk">Library</Link>
                <Link href="/learn" className="hidden transition-colors duration-150 hover:text-chalk lg:inline">Reading a codebase</Link>
                <Link href="/about" className="hidden transition-colors duration-150 hover:text-chalk lg:inline">Privacy</Link>
              </nav>
              <div className="ml-auto flex items-center gap-1.5"><AuthButton /><ThemeButton /><SettingsButton /></div>
            </div>
          </header>
          <main id="main" className="flex-1">{children}</main>
          <footer className="border-t border-line">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-[13px] text-faint">
              <p className="max-w-xl">Facts marked from the code are computed. AI explanations can be wrong, so check the linked files.</p>
              <p className="flex flex-wrap gap-5">
                <a href="https://nezira.work" target="_blank" rel="noopener" className="text-muted transition-colors duration-150 hover:text-chalk">Made by nezira.work</a>
                {admin && <Link href="/explore" className="transition-colors duration-150 hover:text-chalk sm:hidden">Explore</Link>}
                {admin && <Link href="/stats" className="transition-colors duration-150 hover:text-chalk sm:hidden">Usage</Link>}
                <Link href="/learn" className="transition-colors duration-150 hover:text-chalk lg:hidden">Reading a codebase</Link>
                <Link href="/about" className="transition-colors duration-150 hover:text-chalk">How your data is handled</Link>
                <a href="https://github.com/Jennah198/blueprint" target="_blank" rel="noopener noreferrer" className="transition-colors duration-150 hover:text-chalk">Source</a>
              </p>
            </div>
          </footer>
        </SettingsProvider>
        </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}

/** The mark in the theme's colours: the sheet and B in ink, construction lines faint, the joint in markup red. */
function Logo() {
  return (
    <svg width="22" height="22" viewBox="0 0 64 64" fill="none" aria-hidden className="text-chalk">
      <rect x="3" y="3" width="58" height="58" rx="9" stroke="currentColor" strokeWidth="3.5" />
      <path d="M3 30.5H61M21.5 3V61" stroke="var(--color-line-strong)" strokeWidth="1.5" />
      <path d={B_PATH} stroke="currentColor" strokeWidth="5.5" strokeLinejoin="round" />
      <circle cx="41.5" cy="30.5" r="4" fill="var(--color-mark)" stroke="var(--color-ink)" strokeWidth="1.5" />
    </svg>
  );
}
