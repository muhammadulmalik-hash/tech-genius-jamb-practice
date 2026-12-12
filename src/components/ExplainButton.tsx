"use client";

/**
 * "Explain this question" button (Phase 3). Grounded in the
 * verified answer + existing explanation, cached server-side,
 * no live AI. The fair-use counter is fetched and shown with
 * the button, so the limit is never a surprise.
 * Drop into any review surface with subject + questionId.
 */

import { useEffect, useState } from "react";
import type { FairUse, GroundedExplanation } from "@/lib/groundedExplanation";

export default function ExplainButton({
  subject,
  questionId,
}: {
  subject: string;
  questionId: string;
}) {
  const [fairUse, setFairUse] = useState<FairUse | null>(null);
  const [explanation, setExplanation] = useState<GroundedExplanation | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/explain")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setFairUse(d.fairUse as FairUse))
      .catch(() => {});
  }, []);

  async function explain(style: "standard" | "simple") {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/explain", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subject, questionId, style }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.fairUse) setFairUse(data.fairUse as FairUse);
      if (!res.ok) {
        setMessage(data.error ?? "Explanation unavailable.");
        return;
      }
      setExplanation(data.explanation as GroundedExplanation);
    } catch {
      setMessage("Explanation unavailable — check your connection.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn" disabled={busy} onClick={() => void explain("standard")}>
          Explain this question
        </button>
        <button className="btn" disabled={busy} onClick={() => void explain("simple")}>
          Explain simply
        </button>
        {fairUse && (
          <span className="text-sm text-slate-600">
            Explanations: {fairUse.remaining}/{fairUse.limit} left this month
          </span>
        )}
      </div>
      {message && <p className="mt-2 text-sm">{message}</p>}
      {explanation && (
        <div className="card mt-2">
          <p className="text-sm font-bold">{explanation.headline}</p>
          {explanation.steps.map((step, i) => (
            <p key={i} className="mt-1 text-sm">{i + 1}. {step}</p>
          ))}
          <p className="mt-2 text-sm text-slate-600">{explanation.simplerExample}</p>
          <p className="mt-2 text-sm text-slate-600">{explanation.label}</p>
        </div>
      )}
    </div>
  );
}
