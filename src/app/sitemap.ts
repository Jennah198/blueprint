import type { MetadataRoute } from "next";
import { EXAMPLES } from "@/lib/examples";
import { SITE } from "@/lib/site";

/**
 * The public pages plus the example reports. Repos other people analysed are deliberately not listed:
 * which repos visitors look at is private to the site owner.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: SITE, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE}/learn`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE}/about`, changeFrequency: "monthly", priority: 0.4 },
    ...EXAMPLES.map((e) => ({ url: `${SITE}/r/${e.repo}`, changeFrequency: "weekly" as const, priority: 0.8 })),
  ];
}
