import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
};

export default nextConfig;
