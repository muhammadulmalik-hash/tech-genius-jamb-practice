"use client";

import { useState } from "react";

/** Owner lock/unlock for seat claiming. Locked: students joining
 * with the code join the cohort but claim no seat. */
export default function CentreSeatLock({
  centreId,
  initialLocked,
}: {
  centreId: string;
  initialLocked: boolean;
}) {
  const [locked, setLocked] = useState(initialLocked);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function toggle() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/centre/seats/lock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ centreId, locked: !locked }),
      });
      const data = (await res.json().catch(() => ({}))) as { seatsLocked?: boolean; error?: string };
      if (!res.ok || typeof data.seatsLocked !== "boolean") {
        setError(data.error ?? "Could not change the lock.");
        return;
      }
      setLocked(data.seatsLocked);
    } catch {
      setError("Could not change the lock — check your connection.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4">
      <p className="text-sm text-slate-600">
        Seat claiming is{" "}
        <strong className="text-tg-blue-deep">{locked ? "locked" : "open"}</strong>
        {locked
          ? " — students joining now join the cohort but claim no seat."
          : " — students joining claim one seat each."}
      </p>
      <button type="button" onClick={() => void toggle()} disabled={busy} className="btn btn-secondary mt-2">
        {busy ? "Saving…" : locked ? "Unlock seat claiming" : "Lock seat claiming"}
      </button>
      {error && (
        <p className="alert alert-error mt-3" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
