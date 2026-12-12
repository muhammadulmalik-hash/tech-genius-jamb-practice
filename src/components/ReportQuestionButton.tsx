"use client";

import { useState } from "react";
import { REPORT_REASONS, type ReportReason } from "@/lib/notebook";

/**
 * "Report this question" — one tap opens a small form (reason
 * + optional note); sending stores the report in the quality
 * queue. It never hides or changes the question. Reusable in
 * the exam room (batch unknown there — the server resolves it),
 * search results and the notebook (batch known).
 */
export default function ReportQuestionButton({
  subject,
  batch,
  questionId,
}: {
  subject: string;
  batch?: number;
  questionId: string;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason>("wrong-answer");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/question-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject,
          ...(batch !== undefined ? { batch } : {}),
          questionId,
          reason,
          note: note.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not send the report.");
      setDone(true);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the report.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <p className="text-xs font-semibold text-tg-blue-deep">
        Thank you — reported. Our team will review this question.
      </p>
    );
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="btn btn-ghost btn-sm">
        ⚑ Report this question
      </button>
    );
  }

  return (
    <div className="rounded-xl border border-slate-300 bg-white p-3">
      <p className="text-sm font-bold text-tg-blue-deep">What is wrong with this question?</p>
      <div className="mt-2 space-y-1.5">
        {REPORT_REASONS.map((r) => (
          <label key={r.value} className="flex cursor-pointer items-start gap-2 text-sm">
            <input
              type="radio"
              name={`report-${questionId}`}
              checked={reason === r.value}
              onChange={() => setReason(r.value)}
              className="mt-1 h-4 w-4 accent-tg-blue"
            />
            <span>{r.label}</span>
          </label>
        ))}
      </div>
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={500}
        rows={2}
        placeholder={reason === "other" ? "Tell us what is wrong…" : "Add a note (optional)…"}
        className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
      />
      {error && <p className="alert alert-error mt-2">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={send} disabled={busy} className="btn btn-primary btn-sm">
          {busy ? "Sending…" : "Send report"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          disabled={busy}
          className="btn btn-secondary btn-sm"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
