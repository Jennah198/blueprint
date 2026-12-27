import type { Metadata, Viewport } from "next";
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
            <div className="mx-auto flex h-14 max-w-6xl items-center gap-8 px-6">
              <Link href="/" className="flex items-center gap-2 text-[15px] font-medium">
                <Logo /> Blueprint
              </Link>
              <nav className="flex gap-6 text-sm text-muted">
                {admin && <Link href="/explore" className="transition-colors duration-150 hover:text-chalk">Explore</Link>}
                <Link href="/library" className="transition-colors duration-150 hover:text-chalk">Library</Link>
                <Link href="/learn" className="hidden transition-colors duration-150 hover:text-chalk sm:inline">Reading a codebase</Link>
                <Link href="/about" className="hidden transition-colors duration-150 hover:text-chalk md:inline">Privacy</Link>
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

function Logo() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden className="text-cyan">
      <rect x="2.5" y="2.5" width="19" height="19" rx="3" stroke="currentColor" strokeWidth="1.5" />
      <path d="M2.5 9h19M9 9v12.5M14 13.5h4.5M14 17h3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
