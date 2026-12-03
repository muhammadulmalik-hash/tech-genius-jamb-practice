"use client";

import { useEffect } from "react";

/**
 * Registers the minimal service worker (/sw.js) so the site is
 * installable as a PWA. The worker is a network-only passthrough —
 * it caches nothing — so it cannot change how the site behaves.
 * A failed registration is silently ignored: installability is a
 * progressive enhancement, and the site works fine without it.
 */
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Never break the page over installability.
      });
    }
  }, []);
  return null;
}
