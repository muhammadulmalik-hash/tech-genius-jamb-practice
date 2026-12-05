"use client";

import { usePathname } from "next/navigation";

/**
 * Vivid Windows-app download button, shown ONLY in the footer of the
 * homepage — nowhere else on the site.
 */
export default function FooterDownloadBand() {
  const pathname = usePathname();
  if (pathname !== "/") return null;
  return (
    <div className="hero-gradient px-4 py-6 text-center sm:px-6">
      <a
        href="https://github.com/muhammadulmalik-hash/tech-genius-desktop/releases/download/v1.0/Tech.Genius.JAMB.Practice-1.0.0-setup.exe"
        className="btn btn-accent shadow-lg"
      >
        Download for Windows
      </a>
    </div>
  );
}
