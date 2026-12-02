import type { MetadataRoute } from "next";
import { PUBLIC_PAGES, SITE_URL } from "@/lib/seo";

/**
 * Every public, indexable page, with its canonical URL. The results
 * page is deliberately not listed — it only shows a result from the
 * current session and has nothing a search engine should index.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_PAGES.map((page) => ({
    url: `${SITE_URL}${page.path}`,
    lastModified: new Date(),
    changeFrequency: "weekly",
    priority: page.path === "/" ? 1 : 0.8,
  }));
}
