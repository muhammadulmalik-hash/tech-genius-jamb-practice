"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * "Clear history" on the account page. Deletes every saved session
 * in the student's history (DELETE /api/attempts), including
 * synced offline-pack tests — free and paid
 * alike, only ever their own. Two taps on purpose: the first opens
 * the confirmation, the second does the deleting, so a stray tap
 * cannot wipe the history. The account page refreshes afterwards,
 * so the sessions list and the subject averages that came from
 * those sessions clear together. Subscriptions, profile and course
 * are untouched.
 */
export default function ClearSessionsButton() {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleConfirm() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/attempts", { method: "DELETE" });
      if (!res.ok) throw new Error("Could not clear your history.");
      setConfirming(false);
      router.refresh();
    } catch {
      setError("Could not clear your history — please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!confirming) {
    return (
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={() => {
          setError(null);
          setConfirming(true);
        }}
      >
        Clear history
      </button>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="text-xs text-slate-600">
        Delete all your saved sessions? This cannot be undone.
      </span>
      <button type="button" className="btn btn-primary btn-sm" onClick={handleConfirm} disabled={busy}>
        {busy ? "Clearing…" : "Yes, delete all"}
      </button>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={() => setConfirming(false)}
        disabled={busy}
      >
        Cancel
      </button>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </span>
  );
}
