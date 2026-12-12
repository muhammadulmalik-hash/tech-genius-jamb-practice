"use client";

import { useState } from "react";
import Link from "next/link";
import QuestionResultCard, { type ResultWithBookmark } from "@/components/QuestionResultCard";
import { PRACTICE_SUBJECTS } from "@/lib/jamb";
import { formatNaira } from "@/lib/pricing";

interface SearchResponse {
  results: ResultWithBookmark[];
  totalMatches: number;
  page: number;
  hasMore: boolean;
  subscribed: boolean;
  error?: string;
}

/**
 * The question-search form + results. All gating is server-side
 * (GET /api/search): this component only renders what it was
 * sent — previews for a non-subscriber, full questions for a
 * subscriber. Topic suggestions come from the subject the
 * student picked (loaded by the page for their current set).
 */
export default function QuestionSearch({
  topicsBySubject,
  subscribed,
  priceNgn,
}: {
  topicsBySubject: Record<string, string[]>;
  subscribed: boolean;
  priceNgn: number;
}) {
  const [q, setQ] = useState("");
  const [subject, setSubject] = useState("");
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<SearchResponse | null>(null);

  async function run(page: number) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (subject) params.set("subject", subject);
      if (topic) params.set("topic", topic);
      if (page > 1) params.set("page", String(page));
      const res = await fetch(`/api/search?${params.toString()}`);
      const body = (await res.json().catch(() => ({}))) as SearchResponse;
      if (!res.ok) throw new Error(body.error ?? "Search failed. Try again.");
      setData(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const topics = subject ? (topicsBySubject[subject] ?? []) : [];

  return (
    <div>
      <form
        className="card mt-6"
        onSubmit={(e) => {
          e.preventDefault();
          void run(1);
        }}
      >
        <label className="block text-sm font-bold text-tg-blue-deep" htmlFor="search-q">
          Search questions by keyword
        </label>
        <input
          id="search-q"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          maxLength={80}
          placeholder="e.g. photosynthesis, simultaneous equation"
          className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"
        />
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-bold text-tg-blue-deep" htmlFor="search-subject">
              Subject
            </label>
            <select
              id="search-subject"
              value={subject}
              onChange={(e) => {
                setSubject(e.target.value);
                setTopic("");
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"
            >
              <option value="">All subjects</option>
              {PRACTICE_SUBJECTS.map((s) => (
                <option key={s.slug} value={s.slug}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-bold text-tg-blue-deep" htmlFor="search-topic">
              Topic
            </label>
            <select
              id="search-topic"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              disabled={!subject}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm disabled:opacity-50"
            >
              <option value="">{subject ? "All topics" : "Pick a subject first"}</option>
              {topics.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        </div>
        <button type="submit" disabled={busy} className="btn btn-primary mt-4">
          {busy ? "Searching…" : "Search"}
        </button>
        {!subscribed && (
          <p className="mt-3 text-xs leading-relaxed text-slate-500">
            Free accounts see a short preview of up to 10 matching questions. Subscribe for{" "}
            {formatNaira(priceNgn)}/month to open full questions.
          </p>
        )}
      </form>

      {error && <p className="alert alert-error mt-4">{error}</p>}

      {data && (
        <div className="mt-6">
          <p className="text-sm font-semibold text-slate-600">
            {data.totalMatches === 0
              ? "No questions match. Try different keywords."
              : `${data.totalMatches} matching question${data.totalMatches === 1 ? "" : "s"}${
                  data.subscribed ? ` — page ${data.page}` : ""
                }`}
          </p>
          <div className="mt-4 space-y-4">
            {data.results.map((r) => (
              <QuestionResultCard key={`${r.subject}:${r.batch}:${r.questionId}`} result={r} />
            ))}
          </div>
          {!data.subscribed && data.hasMore && (
            <div className="card mt-4">
              <p className="text-sm leading-relaxed text-slate-600">
                There are more matching questions. Subscribe to open every full question and
                page through all the results.
              </p>
              <Link href="/subscribe?next=%2Fsearch" className="btn btn-primary mt-3">
                Subscribe — {formatNaira(priceNgn)}/month
              </Link>
            </div>
          )}
          {data.subscribed && (
            <div className="mt-4 flex gap-3">
              <button
                type="button"
                disabled={busy || data.page <= 1}
                onClick={() => void run(data.page - 1)}
                className="btn btn-secondary"
              >
                ← Previous page
              </button>
              <button
                type="button"
                disabled={busy || !data.hasMore}
                onClick={() => void run(data.page + 1)}
                className="btn btn-primary"
              >
                Next page →
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
