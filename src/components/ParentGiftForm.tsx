"use client";
import { useState } from "react";
/** One click straight to Paystack checkout — no sign-in, no form.
 * The server scopes payment to the parent-link student. */
export default function ParentGiftForm({ token, studentFirstName, priceDisplay, label }: { token: string; studentFirstName: string; priceDisplay: string; label?: string }) {
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  async function start() {
    setError(""); setLoading(true);
    try {
      const res = await fetch("/api/parent-gift/initialize", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
      const data = (await res.json().catch(() => ({}))) as { authorizationUrl?: string; error?: string };
      if (!res.ok || !data.authorizationUrl) { setError(data.error ?? "Could not start the payment."); return; }
      window.location.href = data.authorizationUrl;
    } catch { setError("Could not start the payment — check your connection and try again."); }
    finally { setLoading(false); }
  }
  return <div>
    {error && <p className="alert alert-error mt-4" role="alert">{error}</p>}
    <button type="button" disabled={loading} onClick={() => void start()} className="btn btn-primary mt-4">
      {loading ? "Opening checkout…" : label ?? `Gift or extend ${studentFirstName}'s subscription — ${priceDisplay}`}
    </button>
  </div>;
}
