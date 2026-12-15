import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

const nextConfig: NextConfig = {
  // Hide the X-Powered-By: Next.js response header (fingerprinting).
  poweredByHeader: false,
  images: {
    // The logo is served from the Tech Genius CBT site (see src/lib/seo.ts):
    // the two image files could not be uploaded to this repo (GitHub's web
    // upload hangs), so the header logo loads remotely until they land here.
    remotePatterns: [
      {
        protocol: "https",
        hostname: "tech-genius-cbt.vercel.app",
        pathname: "/images/**",
      },
      {
        protocol: "https",
        hostname: "upload.wikimedia.org",
        pathname: "/wikipedia/en/2/2e/Official_JAMB_logo.png",
      },
    ],
  },
  /**
   * Security headers, on every route.
   *
   * - Content-Security-Policy: scripts, styles and images only
   *   from this site and the third parties the site actually
   *   uses — Paystack (checkout + API), Google (sign-in),
   *   Microsoft Clarity (analytics), Sentry (error tracking,
   *   only once a DSN is set), the
   *   Tech Genius CBT site (header logo) and Wikimedia (JAMB
   *   logo). blob: in img-src lets the chatroom show the
   *   pre-send preview of an attached image (an object URL
   *   created locally in the page); without it the browser
   *   blocks the preview thumbnail. 'unsafe-inline' stays for scripts and styles:
   *   Next.js needs inline scripts to hydrate, and removing it
   *   would break the exam room — so the policy blocks foreign
   *   scripts, it does not yet block all inline ones.
   * - Strict-Transport-Security: the site is HTTPS-only, and the
   *   header tells browsers to refuse plain HTTP for a year
   *   (preload-ready; includeSubDomains is off because the site
   *   is a single Vercel host, not a whole domain).
   * - X-Frame-Options DENY + frame-ancestors 'none': the site
   *   can never be framed, so no clickjacking.
   * - Referrer-Policy same-origin: no full URL leaks to other
   *   sites. Permissions-Policy: no camera or geolocation
   *   anywhere; microphone only for this site itself
   *   (microphone=(self)) so chatroom voice notes can record —
   *   microphone=() made Chrome deny recording silently with
   *   no Allow prompt for every student.
   * After deploying, check Paystack checkout and Google sign-in
   * live: both are top-level redirects (not frames or scripts),
   * so the policy should not touch them — but verify, don't
   * assume.
   */
  async headers() {
    const csp = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' https://*.paystack.com https://accounts.google.com https://*.clarity.ms",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://tech-genius-cbt.vercel.app https://upload.wikimedia.org",
      "font-src 'self'",
      "connect-src 'self' https://*.paystack.com https://accounts.google.com https://*.clarity.ms https://*.sentry.io",
      "frame-src https://*.paystack.com",
      "frame-ancestors 'none'",
      "form-action 'self'",
      "base-uri 'self'",
      "object-src 'none'",
    ].join("; ");
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000",
          },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(self), geolocation=()",
          },
        ],
      },
    ];
  },
};

export default withSentryConfig(nextConfig, {
  // No Sentry org/project yet — no account exists. These come from env
  // vars once the project is created; until then the wrapper is a
  // pass-through and no source maps are uploaded.
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  // Uploads source maps for readable stack traces once set in Vercel.
  authToken: process.env.SENTRY_AUTH_TOKEN,

  // Only print logs for uploading source maps in CI
  silent: !process.env.CI,
});
