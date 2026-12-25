import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Explorer } from "@/components/Explorer";
import { validName } from "@/lib/github";

type Params = { owner: string; repo: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { owner, repo } = await params;
  if (!validName(owner, repo)) return { title: "Not found" };
  return { title: `${owner}/${repo}`, description: `How ${owner}/${repo} is built: stack, architecture, schema, security and design decisions.` };
}

export default async function RepoPage({ params }: { params: Promise<Params> }) {
  const { owner, repo } = await params;
  if (!validName(owner, repo)) notFound();
  return <Explorer owner={owner} repo={repo} />;
}
