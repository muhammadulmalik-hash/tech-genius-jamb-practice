"use client";

import { useState } from "react";
import {
  CENTRE_SEAT_MIN_STUDENTS,
  CENTRE_SEAT_PRICE_NGN,
  CENTRE_SEAT_STEP,
  formatNaira,
  isValidSeatQuantity,
} from "@/lib/pricing";

/** Buy centre seats by quantity — dashboard only. Server prices
 * quantity × ₦2,000; one tap opens Paystack checkout. */
export default function CentreSeatBuy({ centreId }: { centreId: string }) {
  const [quantity, setQuantity] = useState(CENTRE_SEAT_MIN_STUDENTS);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const valid = isValidSeatQuantity(quantity);

  async function start() {
    if (!valid) return;
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/centre/seats/initialize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ centreId, quantity }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        authorizationUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.authorizationUrl) {
        setError(data.error ?? "Could not start the payment.");
        return;
      }
      window.location.href = data.authorizationUrl;
    } catch {
      setError("Could not start the payment — check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="mb-1 block font-semibold text-slate-600">
            Seats (multiples of {CENTRE_SEAT_STEP}, minimum {CENTRE_SEAT_MIN_STUDENTS})
          </span>
          <input
            type="number"
            min={CENTRE_SEAT_MIN_STUDENTS}
            max={500}
            step={CENTRE_SEAT_STEP}
            value={quantity}
            onChange={(e) => setQuantity(Math.floor(Number(e.target.value)))}
            className="w-28 rounded-xl border border-slate-300 px-3 py-2"
          />
        </label>
        <button type="button" onClick={() => void start()} disabled={loading || !valid} className="btn btn-primary">
          {loading
            ? "Starting your payment…"
            : `Buy ${valid ? quantity : ""} seats — ${formatNaira((valid ? quantity : 0) * CENTRE_SEAT_PRICE_NGN)}`}
        </button>
      </div>
      {!valid && (
        <p className="mt-2 text-sm text-slate-600">
          Choose a multiple of {CENTRE_SEAT_STEP} — 10, 20, 30, up to 500 seats.
        </p>
      )}
      {error && (
        <p className="alert alert-error mt-4" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
