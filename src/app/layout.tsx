import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import JsonLd from "@/components/JsonLd";
import SiteHeader from "@/components/SiteHeader";
import { HOME_SEO, SITE_URL, organizationJsonLd, webSiteJsonLd } from "@/lib/seo";
import { getCurrentUser } from "@/lib/auth";
import "./globals.css";

/**
 * Site-wide metadata. Each public page overrides the title,
 * description, canonical and social cards with its own values (see
 * ./lib/seo); this is the fallback, and the home page's own values.
 */
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: HOME_SEO.title,
  description: HOME_SEO.description,
  robots: { index: true, follow: true },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col antialiased">
        <JsonLd data={organizationJsonLd()} />
        <JsonLd data={webSiteJsonLd()} />
        <SiteHeader signedIn={user !== null} />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10">{children}</main>
        <footer className="border-t border-slate-200 bg-white">
          <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
            <div className="flex flex-col items-center gap-6 text-center sm:flex-row sm:items-start sm:justify-between sm:text-left">
              <div>
                <p className="text-base font-extrabold tracking-tight text-tg-blue-deep">Tech Genius</p>
                <p className="mt-1 text-sm italic text-slate-500">Technology. Innovation. Excellence.</p>
                <p className="mt-2 text-sm font-medium text-slate-600">{/* Contact */}techgenius872@gmail.com</p>
                <p className="mt-3 max-w-md text-xs leading-relaxed text-slate-500">
                  All questions on this site are original practice questions written in JAMB style.
                  They are not past JAMB papers.
                </p>
              </div>
              <nav className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm font-semibold text-slate-600" aria-label="Footer navigation">
                <Link href="/mock" className="transition-colors hover:text-tg-blue-deep">
                  Mock exam
                </Link>
                <Link href="/practice" className="transition-colors hover:text-tg-blue-deep">
                  Practise by subject
                </Link>
                <Link href="/subscribe" className="transition-colors hover:text-tg-blue-deep">
                  Subscribe — ₦3,000/month
                </Link>
                <Link href="/" className="transition-colors hover:text-tg-blue-deep">
                  Home
                </Link>
              </nav>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
