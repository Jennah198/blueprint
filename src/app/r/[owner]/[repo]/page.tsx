import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Explorer } from "@/components/Explorer";
import { validName } from "@/lib/github";
import { repoCard } from "@/lib/server/card";

type Params = { owner: string; repo: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { owner, repo } = await params;
  if (!validName(owner, repo)) return { title: "Not found" };
  // Only an already-saved summary is used here (never a fetch), so opening a page stays fast.
  const card = await repoCard(owner, repo);
  const stack = card?.stack.slice(0, 4).join(", ");
  const description = `How ${owner}/${repo} is built${stack ? ` with ${stack}` : ""}: architecture, data model, security and design decisions${card?.description ? `. ${card.description}` : "."}`.slice(0, 300);
  const title = `${owner}/${repo}`;
  return { title, description, alternates: { canonical: `/r/${owner}/${repo}` }, openGraph: { title: `How ${title} is built`, description, url: `/r/${owner}/${repo}` }, twitter: { card: "summary_large_image", title: `How ${title} is built`, description } };
}

export default async function RepoPage({ params }: { params: Promise<Params> }) {
  const { owner, repo } = await params;
  if (!validName(owner, repo)) notFound();
  return <Explorer owner={owner} repo={repo} />;
}
