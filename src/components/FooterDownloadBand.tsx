"use client";

import { usePathname } from "next/navigation";

/**
 * Vivid Windows-app download band, shown ONLY in the footer of the
 * homepage — nowhere else on the site.
 */
export default function FooterDownloadBand() {
  const pathname = usePathname();
  if (pathname !== "/") return null;
  return (
    <div className="hero-gradient px-4 py-8 text-center text-white sm:px-6">
      <p className="text-xl font-extrabold tracking-tight sm:text-2xl">Get the Windows app</p>
      <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-blue-100 sm:text-base">
        Download the Tech Genius JAMB Practice desktop app for Windows — the same practice
        platform, right on your computer.
      </p>
      <a
        href="https://github.com/muhammadulmalik-hash/tech-genius-desktop/releases/download/v1.0/Tech.Genius.JAMB.Practice-1.0.0-setup.exe"
        className="btn btn-accent mt-5 shadow-lg"
      >
        Download for Windows
      </a>
    </div>
  );
}
