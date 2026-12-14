"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import FooterNav from "@/components/FooterNav";

/**
 * Page shell: the centred main column plus the site footer.
 * The chatroom is the one exception — no footer there, and a
 * wider, full-height main column, so the message list can use
 * the whole screen height with the composer pinned at the
 * bottom instead of the page scrolling to reach it. Every
 * other page keeps the exact main width, padding and footer
 * it has always had. The chat message list scrolls inside
 * this column; the page itself does not scroll.
 */
export function isChatroomPath(pathname: string | null): boolean {
  return pathname === "/chatroom";
}

export function mainClassName(pathname: string | null): string {
  return isChatroomPath(pathname)
    ? "mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col px-3 py-3 sm:px-6 sm:py-4"
    : "mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10";
}

export default function LayoutShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const chatroom = isChatroomPath(pathname);
  return (
    <>
      <main className={mainClassName(pathname)}>{children}</main>
      {!chatroom && (
        <footer className="border-t border-slate-200 bg-white">
          <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
            <div className="flex flex-col items-center gap-6 text-center sm:flex-row sm:items-start sm:justify-between sm:text-left">
              <div>
                <p className="text-base font-extrabold tracking-tight text-tg-blue-deep">Tech Genius</p>
                <p className="mt-1 text-sm italic text-slate-500">Technology. Innovation. Excellence.</p>
                <p className="mt-2 text-sm font-medium text-slate-600">{/* Contact */}techgenius872@gmail.com</p>
              </div>
              <FooterNav />
            </div>
          </div>
        </footer>
      )}
    </>
  );
}
