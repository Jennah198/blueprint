import type { MetadataRoute } from "next";
import { SITE } from "@/lib/site";

/** Search engines may read the public pages; API routes and owner-only or per-browser pages are left out. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/stats", "/explore", "/library"] },
    sitemap: `${SITE}/sitemap.xml`,
  };
}
