import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { Explorer } from "@/components/Explorer";
import { validName } from "@/lib/github";
import { repoCard } from "@/lib/server/card";
import { OPTED_OUT_MESSAGE, optedOut } from "@/lib/server/optout";

type Params = { owner: string; repo: string };

// metadata and the page both need the saved summary: read it once per request
const savedCard = cache((owner: string, repo: string) => repoCard(owner, repo));

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { owner, repo } = await params;
  if (!validName(owner, repo)) return { title: "Not found" };
  if (optedOut(owner, repo)) return { title: `${owner}/${repo}`, description: OPTED_OUT_MESSAGE, robots: { index: false, follow: false } };
  // Only an already-saved summary is used here (never a fetch), so opening a page stays fast.
  const card = await savedCard(owner, repo);
  const stack = card?.stack.slice(0, 4).join(", ");
  const description = `How ${owner}/${repo} is built${stack ? ` with ${stack}` : ""}: architecture, data model, security and design decisions${card?.description ? `. ${card.description}` : "."}`.slice(0, 300);
  const title = `${owner}/${repo}`;
  return { title, description, alternates: { canonical: `/r/${owner}/${repo}` }, openGraph: { title: `How ${title} is built`, description, url: `/r/${owner}/${repo}` }, twitter: { card: "summary_large_image", title: `How ${title} is built`, description } };
}

export default async function RepoPage({ params }: { params: Promise<Params> }) {
  const { owner, repo } = await params;
  if (!validName(owner, repo)) notFound();
  // The saved summary (never a fresh download) is drawn on the server while the full analysis loads,
  // so search engines and slow phones see real content about the repo straight away.
  const card = await savedCard(owner, repo);
  return <Explorer owner={owner} repo={repo} preview={card} />;
}
