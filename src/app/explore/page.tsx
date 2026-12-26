import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { viewerIsAdmin } from "@/lib/server/stats";
import { RepoCard } from "@/components/RepoCard";
import { listExplored } from "@/lib/server/explore";

export const metadata: Metadata = { title: "Explore", robots: { index: false, follow: false } };

function ago(ts: number) {
  const m = Math.max(1, Math.round((Date.now() - ts) / 60000));
  return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
}

export default async function ExplorePage() {
  if (!(await viewerIsAdmin())) redirect("/"); // activity data: site owner only; others just land on the home page
  const items = await listExplored(60);
  return (
    <div className="mx-auto max-w-6xl px-6 pb-24 pt-12">
      <h1 className="text-3xl font-medium tracking-tight">Explore</h1>
      <p className="mt-2 max-w-2xl text-muted">
        Public repositories people recently broke down on Blueprint. Only you can see this page. It lists public repos with a few stars, never who looked at them.
      </p>
      {items.length ? (
        <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((i) => (
            <RepoCard key={i.fullName} {...i} meta={<><span>{i.stars.toLocaleString("en-US")} stars</span><span>{ago(i.at)}</span></>} />
          ))}
        </ul>
      ) : (
        <div className="mt-12 rounded-xl border border-dashed border-line-strong p-10 text-center">
          <p className="text-chalk">Nothing explored yet</p>
          <p className="mt-1 text-sm text-muted">Analyse a public repository and it will show up here for others.</p>
          <Link href="/" className="mt-5 inline-flex h-10 items-center rounded-lg border border-line-strong bg-paper-2 px-4 text-sm">Analyse a repository</Link>
        </div>
      )}
    </div>
  );
}
