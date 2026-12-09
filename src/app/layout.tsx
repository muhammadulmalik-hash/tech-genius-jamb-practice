import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import Script from "next/script";
import AttributionCapture from "@/components/AttributionCapture";
import JsonLd from "@/components/JsonLd";
import LockedLink from "@/components/LockedLink";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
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
  // PWA: lets browsers offer "Install" (Chrome) and gives iPhone
  // Safari the icon/name for Share → Add to Home Screen.
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    title: "Tech Genius JAMB Practice",
    statusBarStyle: "default",
  },
  icons: {
    apple: "/apple-touch-icon.png",
  },
  // Legacy iOS name for the same capability (Next renders the modern
  // "mobile-web-app-capable" above; this covers older iPhones too).
  other: {
    "apple-mobile-web-app-capable": "yes",
    // Bing Webmaster Tools site verification.
    "msvalidate.01": "63BC001DCE52EA75C93F46F7B95C2930",
  },
};

/** PWA theme colour: the address bar / splash tint when installed. */
export const viewport: Viewport = {
  themeColor: "#1287e4",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col antialiased">
        {/* Microsoft Clarity analytics for this site. */}
        <Script src="https://www.clarity.ms/tag/zois55csav" strategy="afterInteractive" />
        <AttributionCapture />
        <ServiceWorkerRegister />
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
              </div>
              <nav className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm font-semibold text-slate-600" aria-label="Footer navigation">
                <LockedLink href="/mock" className="transition-colors hover:text-tg-blue-deep">
                  Mock exam
                </LockedLink>
                <LockedLink href="/practice" className="transition-colors hover:text-tg-blue-deep">
                  Practise by subject
                </LockedLink>
                <LockedLink href="/" className="transition-colors hover:text-tg-blue-deep">
                  Home
                </LockedLink>
                <LockedLink href="/privacy" className="transition-colors hover:text-tg-blue-deep">
                  Privacy
                </LockedLink>
              </nav>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
