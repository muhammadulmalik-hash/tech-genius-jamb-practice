"use client";

import { useState } from "react";

/**
 * Save/remove one question in My Notebook. Reusable anywhere a
 * question is shown with its set known (search results, the
 * notebook itself). The exam room does not use it — the room
 * never receives the set, and a bookmark must name one exact
 * question. `onChange` lets a list drop the row on removal.
 */
export default function BookmarkButton({
  subject,
  batch,
  questionId,
  initialBookmarked = false,
  onChange,
}: {
  subject: string;
  batch: number;
  questionId: string;
  initialBookmarked?: boolean;
  onChange?: (bookmarked: boolean) => void;
}) {
  const [bookmarked, setBookmarked] = useState(initialBookmarked);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/bookmarks", {
        method: bookmarked ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject, batch, questionId }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not update your notebook.");
      const next = !bookmarked;
      setBookmarked(next);
      onChange?.(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update your notebook.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        aria-pressed={bookmarked}
        className="btn btn-ghost btn-sm"
      >
        {bookmarked ? "★ Saved to notebook" : "☆ Save to notebook"}
      </button>
      {error && <span className="text-xs font-semibold text-red-700">{error}</span>}
    </span>
  );
}
