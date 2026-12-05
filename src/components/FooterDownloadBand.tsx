"use client";

import { usePathname } from "next/navigation";

/**
 * Vivid app download buttons (Windows + Android, side by side in one
 * row), shown ONLY in the footer of the homepage — nowhere else on the
 * site.
 */
export default function FooterDownloadBand() {
  const pathname = usePathname();
  if (pathname !== "/") return null;
  return (
    <div className="hero-gradient px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-center gap-3">
        <a
          href="https://github.com/muhammadulmalik-hash/tech-genius-desktop/releases/download/v1.1/Tech.Genius.JAMB.Practice-1.1.0-setup.exe"
          className="btn btn-accent shadow-lg"
        >
          Download for Windows
        </a>
        <a
          href="https://github.com/muhammadulmalik-hash/tech-genius-mobile/releases/download/v1.1.0/Tech-Genius-JAMB-Practice.apk"
          className="btn btn-secondary shadow-lg"
        >
          Download for Android
        </a>
      </div>
    </div>
  );
}
