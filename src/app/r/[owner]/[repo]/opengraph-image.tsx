import { ImageResponse } from "next/og";
import { OG_SIZE, RepoOg } from "@/lib/og";
import { repoCard } from "@/lib/server/card";
import { validName } from "@/lib/github";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "How this repository is built, drawn by Blueprint";

export default async function Image({ params }: { params: Promise<{ owner: string; repo: string }> }) {
  const { owner, repo } = await params;
  const ok = validName(owner, repo);
  const card = ok ? await repoCard(owner, repo, { build: true }) : null;
  return new ImageResponse(<RepoOg owner={ok ? owner : "github"} repo={ok ? repo : "repository"} card={card} />, {
    ...OG_SIZE,
    headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800" },
  });
}
