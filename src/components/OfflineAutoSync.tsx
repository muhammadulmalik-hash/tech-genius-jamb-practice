"use client";

/**
 * Invisible: syncs queued offline-pack answers automatically
 * when the app opens and whenever data returns. Mounted for
 * signed-in users only (see layout). Renders nothing.
 */

import { useEffect } from "react";
import { syncQueuedAttempts } from "@/lib/offlineAutoSync";

export default function OfflineAutoSync() {
  useEffect(() => {
    void syncQueuedAttempts();
    const onOnline = () => void syncQueuedAttempts();
    const onVisible = () => {
      if (document.visibilityState === "visible") void syncQueuedAttempts();
    };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return null;
}
