"use client";

/**
 * Automatic offline-pack sync. Queued answers send themselves
 * whenever the app is open with data — on page load and the
 * moment connectivity returns. There is no manual sync button
 * and no waiting-count UI; the queue is invisible plumbing.
 * Synced attempts land in My Account → Recent sessions.
 */

import { listQueuedAttempts, removeQueuedAttempt } from "./offlinePackStore";

let syncing = false;

/** Send every queued attempt; stop at the first failure. Returns how many synced. */
export async function syncQueuedAttempts(): Promise<number> {
  if (syncing) return 0;
  const queued = listQueuedAttempts();
  if (queued.length === 0) return 0;
  syncing = true;
  let synced = 0;
  try {
    for (const attempt of queued) {
      try {
        const res = await fetch("/api/offline-packs/sync", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(attempt),
        });
        if (!res.ok) break; // signed out / rejected — keep the queue
        removeQueuedAttempt(attempt.clientAttemptId);
        synced++;
      } catch {
        break; // still offline — keep the queue
      }
    }
  } finally {
    syncing = false;
  }
  return synced;
}
