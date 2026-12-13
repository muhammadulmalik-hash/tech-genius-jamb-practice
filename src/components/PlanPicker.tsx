"use client";

import { useEffect, useRef, useState } from "react";
import { formatNaira, SUBSCRIPTION_PLANS, type SubscriptionPlan } from "@/lib/pricing";

/**
 * Selectable pricing-ladder picker: every plan shows its price and
 * duration; the student (or a loved one gifting) picks one, then
 * one tap opens Paystack checkout for exactly that plan. The
 * server re-prices from the plan id — the browser never sends an
 * amount.
 */
export default function PlanPicker({
  endpoint,
  extraBody,
  next,
  verb,
  defaultPlanId = "term",
  autoStart = false,
}: {
  endpoint: string;
  extraBody?: Record<string, string>;
  next?: string;
  verb: string;
  defaultPlanId?: SubscriptionPlan["id"];
  /** Deep link (?plan=…): open checkout for the preselected plan on load. */
  autoStart?: boolean;
}) {
  const [selected, setSelected] = useState<SubscriptionPlan>(
    SUBSCRIPTION_PLANS.find((p) => p.id === defaultPlanId) ?? SUBSCRIPTION_PLANS[1],
  );
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(autoStart);
  const autoStarted = useRef(false);

  async function start(plan: SubscriptionPlan = selected) {
    setError("");
    setLoading(true);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...extraBody, plan: plan.id, ...(next ? { next } : {}) }),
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

  useEffect(() => {
    if (!autoStart || autoStarted.current) return;
    autoStarted.current = true;
    void start(selected);
    // Runs once on mount for the deep-linked plan only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart]);

  return (
    <div>
      {autoStart && loading && !error && (
        <p className="alert alert-info mt-4" role="status">
          Taking you to checkout for {selected.name} — {formatNaira(selected.priceNgn)} for{" "}
          {selected.durationLabel}…
        </p>
      )}
      <div className="mt-4 grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Choose a plan">
        {SUBSCRIPTION_PLANS.map((plan) => {
          const active = plan.id === selected.id;
          return (
            <button
              key={plan.id}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={loading}
              onClick={() => setSelected(plan)}
              className={`rounded-2xl border-2 px-4 py-4 text-left transition ${
                active
                  ? "border-tg-blue bg-blue-50 shadow-sm"
                  : "border-slate-200 bg-white hover:border-slate-300"
              }`}
            >
              <span className="flex items-baseline justify-between gap-2">
                <strong className="text-tg-blue-deep">{plan.name}</strong>
                {plan.id === "year" && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
                    Best value
                  </span>
                )}
              </span>
              <span className="mt-1 block text-2xl font-extrabold tracking-tight text-tg-blue-deep">
                {formatNaira(plan.priceNgn)}
                <span className="text-sm font-bold text-slate-500"> / {plan.durationLabel}</span>
              </span>
              <span className="mt-1 block text-sm text-slate-600">{plan.note}</span>
            </button>
          );
        })}
      </div>
      {error && (
        <p className="alert alert-error mt-4" role="alert">
          {error}
        </p>
      )}
      <button type="button" onClick={() => void start()} disabled={loading} className="btn btn-primary mt-4">
        {loading
          ? "Starting your payment…"
          : `${verb} — ${formatNaira(selected.priceNgn)} for ${selected.durationLabel}`}
      </button>
    </div>
  );
}
