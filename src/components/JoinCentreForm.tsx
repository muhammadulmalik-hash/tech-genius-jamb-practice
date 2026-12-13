"use client";

import { useState } from "react";

/** Student joins a centre cohort with the centre's join code (§2.18). */
export default function JoinCentreForm() {
  const [code, setCode] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function join() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/centre/join", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: code.trim() }),
      });
      const data = (await res.json()) as { centreName?: string; seatGranted?: boolean; seatEndsAt?: string | null; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not join that centre.");
      setMessage(
        `You have joined ${data.centreName ?? "the centre"}.` +
          (data.seatGranted
            ? ` A centre seat is active for you${data.seatEndsAt ? ` until ${new Date(data.seatEndsAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}` : ""} — full access is on.`
            : "") +
          " Your centre can now see your practice summaries — sessions, streak and weak topics — never your answers or password.",
      );
      setCode("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card mt-6">
      <h2 className="section-title">Join your tutorial centre</h2>
      <p className="mt-3 text-sm leading-relaxed text-slate-600">
        Enter the join code your centre gave you. Your centre will see your practice summaries
        only — never your answers or password. If your centre has seats, joining activates full access for 3 months.
      </p>
      {message && <p className="alert alert-ok mt-3 text-sm">{message}</p>}
      {error && <p className="alert alert-warn mt-3 text-sm">{error}</p>}
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="mb-1 block font-semibold text-slate-600">Join code</span>
          <input
            className="rounded-xl border border-slate-300 px-3 py-2 uppercase"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="e.g. K7MP2QX4"
            maxLength={16}
          />
        </label>
        <button type="button" className="btn btn-primary" onClick={join} disabled={busy}>
          Join centre
        </button>
      </div>
    </div>
  );
}
