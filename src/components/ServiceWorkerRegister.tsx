"use client";

import { useEffect } from "react";

/**
 * Registers the service worker (/sw.js, scope "/") so the
 * installed PWA opens offline: the worker precaches the
 * /offline.html shell that shows downloaded packs, and serves
 * it for navigations when the network fails. Online behaviour
 * is network-first, so sign-in, timers, subscriptions and
 * payments are unchanged. updateViaCache "none" makes the
 * browser always check for a newer worker, so fixes reach
 * installed apps on their next online open.
 */
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let registration: ServiceWorkerRegistration | null = null;
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((reg) => {
        registration = reg;
        return reg.update();
      })
      .catch(() => {
        // Never break the page over installability.
      });
    // Installed app returning to the foreground also checks, so
    // a fix deployed while it sat in recents is picked up
    // without waiting for a cold start.
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void registration?.update().catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);
  return null;
}
