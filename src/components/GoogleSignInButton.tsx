"use client";

import { useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { isCapacitorApp } from "@/lib/isNativeApp";

/**
 * "Continue with Google" — a plain link to the Google sign-in
 * start route, carrying the return path (where the student was
 * headed) so the callback can send them on after signing in.
 * The Google "G" is inline SVG, never a hotlinked image.
 *
 * Inside the Capacitor mobile app the link opens in the system
 * browser (target="_blank"): the app hands Google to the browser
 * anyway, and the sign-in only finishes when the start, Google
 * and the callback all happen in that one browser — the state
 * cookie set at the start is what the callback checks. A plain
 * link would start in the app's WebView and finish in the
 * browser, where the cookie never landed, so the sign-in would
 * be refused ("did not finish safely"). Desktop (Electron) is
 * deliberately untouched: a new window there stays inside the
 * app, so _blank would not fix it.
 */
export default function GoogleSignInButton() {
  const searchParams = useSearchParams();
  const next = searchParams.get("next");
  const href = next ? `/api/auth/google?next=${encodeURIComponent(next)}` : "/api/auth/google";
  // Whether the site runs inside the Capacitor app, read as an
  // external value: the server snapshot is "not in the app", so
  // the first paint matches the server's HTML, and the client
  // snapshot then switches the link into the system browser.
  // The app never changes while the page is open, so there is
  // nothing to subscribe to.
  const inApp = useSyncExternalStore(
    () => () => {},
    isCapacitorApp,
    () => false,
  );
  return (
    <>
      <a
        href={href}
        target={inApp ? "_blank" : undefined}
        rel={inApp ? "noopener noreferrer" : undefined}
        className="btn btn-secondary btn-block mt-6"
      >
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24">
          <path
            fill="#4285F4"
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
          />
          <path
            fill="#34A853"
            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
          />
          <path
            fill="#FBBC05"
            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
          />
          <path
            fill="#EA4335"
            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
          />
        </svg>
        Continue with Google
      </a>
      {inApp && (
        <p className="mt-3 text-xs leading-relaxed text-slate-500">
          Opens in your browser to finish signing in.
        </p>
      )}
    </>
  );
}
