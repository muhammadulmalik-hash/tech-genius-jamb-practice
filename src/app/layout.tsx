import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import Script from "next/script";
import AttributionCapture from "@/components/AttributionCapture";
import LayoutShell from "@/components/LayoutShell";
import JsonLd from "@/components/JsonLd";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
import NotificationPrompt from "@/components/NotificationPrompt";
import OfflineAutoSync from "@/components/OfflineAutoSync";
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
      <body className="flex min-h-dvh flex-col antialiased">
        {/* Microsoft Clarity analytics for this site. */}
        <Script src="https://www.clarity.ms/tag/zois55csav" strategy="afterInteractive" />
        <AttributionCapture />
        <ServiceWorkerRegister />
        {user !== null && <OfflineAutoSync />}
        <NotificationPrompt signedIn={user !== null} />
        <JsonLd data={organizationJsonLd()} />
        <JsonLd data={webSiteJsonLd()} />
        <SiteHeader signedIn={user !== null} />
        <LayoutShell>{children}</LayoutShell>
      </body>
    </html>
  );
}
