import type { Metadata } from "next";
import type { ReactNode } from "react";

/**
 * The results page only shows a result from the current session, so
 * it is never indexed and never appears in the sitemap.
 */
export const metadata: Metadata = {
  title: "Your Result | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

export default function ResultsLayout({ children }: { children: ReactNode }) {
  return children;
}
