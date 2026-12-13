import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

/**
 * Allow every public page to every crawler, including the AI search
 * crawlers (ChatGPT, Perplexity, Claude) — they are how the platform
 * gets cited in AI answers. The results page is kept out: it only
 * shows a result from the current session.
 */
export default function robots(): MetadataRoute.Robots {
  const disallow = ["/api/", "/results", "/control"];
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow },
      {
        userAgent: ["OAI-SearchBot", "PerplexityBot", "Claude-SearchBot", "ChatGPT-User", "Googlebot"],
        allow: "/",
        disallow,
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
