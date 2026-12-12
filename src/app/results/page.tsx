"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  PENDING_STORAGE_KEY,
  RESULT_STORAGE_KEY,
  type PendingSubmission,
  type StoredResult,
} from "@/components/ExamRoom";
import { MISTAKES_STORAGE_KEY, type StoredMistakes } from "@/lib/mistakes";
import { directionFor } from "@/lib/rtl";
import QuestionImage from "@/components/QuestionImage";
import ScoreCard from "@/components/ScoreCard";
import { practiceSubjectBySlug, type ExamQuestion, type ReviewItem } from "@/lib/jamb";

/**
 * Results — read from sessionStorage, where the exam room stored
 * the finished attempt (the server-computed result and the
 * review it sent back). The attempt was also saved to the
 * student's account when the exam room could reach the server;
 * the session copy is what this page shows, so a direct visit (or
 * a cleared session) has no result to show and says so plainly.
 *
 * Shows the total out of 400 (mock) or 100 (practice), the
 * per-subject breakdown, and the review from the server: only
 * the questions the student may review — the whole exam for a
 * subscriber, the free-trial questions for anyone else — each
 * with the student's answer, the correct answer and the
 * explanation. Questions outside the free set are not in the
 * review at all, so they cannot be copied out of it. (A result
 * stored before that change can still carry locked entries —
 * the question and the student's own answer, but never which
 * option was correct — and those still render locked below.)
 *
 * A submit whose score never came back (the page was closed or
 * refreshed mid-submit) is re-scored here, from the pending
 * submission the exam room stored. The recovery saves too: the
 * attempt upsert is keyed on the sitting (session key + start
 * time), so re-saving replaces the row the first submit wrote
 * instead of doubling it — and savedToAccount then says
 * truthfully whether the result is in the account. (Forcing
 * save off here made every minimise auto-submit report "could
 * not be saved" even when it had saved fine.)
 *
 * A pending submission for a LATER sitting than the stored
 * result wins over that result: an auto-submit writes its
 * pending submission and navigates here without storing a
 * result of its own, so after consecutive auto-submitted
 * mocks the stored result is the previous sitting's and the
 * pending one is the current sitting's — showing the stored
 * one first re-showed the first score every time. A pending
 * submission for the SAME sitting as the stored result (the
 * score did come back and was stored) or an older one is
 * stale and dropped.
 */

function readStoredResult(): StoredResult | null {
  try {
    const raw = sessionStorage.getItem(RESULT_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredResult) : null;
  } catch {
    return null;
  }
}

function readPendingSubmission(): PendingSubmission | null {
  try {
    const raw = sessionStorage.getItem(PENDING_STORAGE_KEY);
    const pending = raw ? (JSON.parse(raw) as PendingSubmission) : null;
    return pending?.submission ? pending : null;
  } catch {
    return null;
  }
}

/**
 * True when the pending submission is the sitting whose result
 * this page must show, superseding any stored result: there is
 * no stored result, or the pending sitting is not the stored
 * result's sitting and did not start before it. Sittings are
 * named by session key + start time, exactly as the exam room
 * and the attempt upsert name them.
 */
function pendingSupersedes(
  stored: StoredResult | null,
  pending: PendingSubmission | null,
): boolean {
  if (!pending) return false;
  if (!stored) return true;
  const { sessionKey, startedAt } = pending.submission;
  if (
    stored.sessionKey !== undefined &&
    stored.sessionKey === sessionKey &&
    stored.startedAt !== undefined &&
    stored.startedAt === startedAt
  ) {
    return false;
  }
  if (
    typeof stored.startedAt === "number" &&
    typeof startedAt === "number" &&
    startedAt < stored.startedAt
  ) {
    return false;
  }
  return true;
}

export default function ResultsPage() {
  const router = useRouter();
  const [stored, setStored] = useState<StoredResult | null | undefined>(() => {
    if (typeof window === "undefined") return undefined;
    const result = readStoredResult();
    // A pending submission for a later sitting is the current
    // result: hold the previous sitting's stored result back
    // entirely, so it is never shown — not even for one paint —
    // while the recovery below re-scores the pending one.
    return pendingSupersedes(result, readPendingSubmission()) ? null : result;
  });
  // Re-scoring a pending submission after a mid-submit page death.
  const [recovering, setRecovering] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return pendingSupersedes(readStoredResult(), readPendingSubmission());
  });
  const [recoverError, setRecoverError] = useState<string | null>(null);

  /* eslint-disable react-hooks/set-state-in-effect -- client-only recovery, see above */
  useEffect(() => {
    const pending = readPendingSubmission();
    if (stored) {
      // The stored result is the one to show; a pending
      // submission that does not supersede it is stale (same
      // sitting already scored, or an older sitting) and is
      // dropped so it can never be recovered over a later
      // result.
      if (pending && !pendingSupersedes(stored, pending)) {
        try {
          sessionStorage.removeItem(PENDING_STORAGE_KEY);
        } catch {
          // Nothing to clear, or the store is unavailable.
        }
      }
      return;
    }
    if (!pending) return;
    setRecovering(true);
    setRecoverError(null);
    // Score it AND save it, exactly as the submit that left
    // this pending tried to: the upsert is keyed on the
    // sitting, so when that submit did save, this replaces its
    // row; when it never reached the server, this is the save
    // that lands. Either way savedToAccount is the truth.
    const submission = pending.submission;
    fetch("/api/attempts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(submission),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error("Score failed.");
        const data = (await res.json()) as {
          result?: unknown;
          review?: unknown;
          savedToAccount?: unknown;
        };
        if (!data.result || typeof data.result !== "object" || !Array.isArray(data.review)) {
          throw new Error("Bad score.");
        }
        const recovered: StoredResult = {
          result: data.result as StoredResult["result"],
          review: data.review as ReviewItem[],
          subscribed: pending.subscribed,
          order: pending.submission.order ?? undefined,
          sessionKey: pending.submission.sessionKey,
          // The sitting this result came from, with the session
          // key: the exam room checks the pair on mount, so a
          // later sitting of the same test (same session key,
          // different start) still resumes — above all on a
          // refresh.
          startedAt: pending.submission.startedAt,
          savedToAccount: data.savedToAccount === true,
        };
        try {
          sessionStorage.setItem(RESULT_STORAGE_KEY, JSON.stringify(recovered));
          sessionStorage.removeItem(PENDING_STORAGE_KEY);
        } catch {
          // sessionStorage unavailable — the result shows on this
          // page; it just will not survive a refresh.
        }
        setStored(recovered);
      })
      .catch(() => {
        setRecoverError(
          "Your result could not be scored just now — check your connection and try again.",
        );
      })
      .finally(() => setRecovering(false));
    // Runs once, when there is no stored result to show.
  }, [stored]);
  /* eslint-enable react-hooks/set-state-in-effect */

  if (stored === undefined || recovering) {
    return (
      <div className="card mt-6">
        <p className="text-sm text-slate-500">
          {recovering ? "Scoring your result…" : "Loading your result…"}
        </p>
      </div>
    );
  }

  if (stored === null) {
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">Your result</h1>
        </div>
        <div className="card mt-6">
          {recoverError ? (
            <>
              <p className="text-sm leading-relaxed text-slate-600">{recoverError}</p>
              <div className="mt-4 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="btn btn-primary"
                >
                  Try scoring again
                </button>
                <Link href="/account" className="btn btn-secondary">
                  See your saved sessions
                </Link>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm leading-relaxed text-slate-600">
                There is no result to show here — results live only in your browser for the session
                you just finished. Take a mock exam or practise a subject to see your score.
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <Link href="/mock" className="btn btn-primary">
                  Take a mock exam
                </Link>
                <Link href="/practice" className="btn btn-secondary">
                  Practise by subject
                </Link>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  const { result } = stored;
  const correctTotal = result.subjects.reduce((sum, s) => sum + s.correct, 0);
  const questionTotal = result.subjects.reduce((sum, s) => sum + s.total, 0);
  const percent =
    questionTotal > 0 ? Math.round((correctTotal / questionTotal) * 100) : 0;
  // Subscribers retry everything they got wrong; anyone else retries
  // only the wrong ones from their 10 free answers. A stored result
  // from before this change has no flag and counts as not subscribed.
  const isSubscribed = stored.subscribed === true;
  // The review the server sent back — or none, for a result
  // finished before the review existed. The retry is seeded from
  // the review only: the wrong or unanswered questions among the
  // ones the student may review. Their correct answers were
  // already shown in this review, so the retry discloses nothing
  // new — and it can never contain a question outside the review
  // set, so the full answer key never reaches the retry room.
  const review = stored.review ?? [];
  const retryEntries = review.filter(
    (e) => !e.locked && e.correctAnswer !== undefined && e.chosen !== e.correctAnswer,
  );
  const wrong = retryEntries;

  function startRetry() {
    const questions: ExamQuestion[] = retryEntries.map((e) => ({
      id: e.id,
      topic: e.topic,
      question: e.question,
      options: e.options,
      answer: e.correctAnswer as number,
      explanation: e.explanation,
      subject: e.subject,
    }));
    const storedMistakes: StoredMistakes = { questions, attemptTitle: result.title };
    sessionStorage.setItem(MISTAKES_STORAGE_KEY, JSON.stringify(storedMistakes));
    router.push("/practice/mistakes");
  }

  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Your result</h1>
      </div>

      <div className="card mt-6 p-6 text-center sm:p-8">
        <p className="text-sm text-slate-500">{result.title}</p>
        <p className="mt-2 text-6xl font-extrabold tracking-tight text-tg-blue-deep">
          {result.totalScore}{" "}
          <span className="text-2xl text-slate-400">/ {result.totalPossible}</span>
        </p>
        <p className="mt-2 text-lg font-semibold text-tg-blue-deep">
          {correctTotal} of {questionTotal} questions correct ({percent}%)
        </p>
        {result.autoSubmitted && (
          <p className="alert alert-warn mt-4 text-left">
            This attempt was submitted automatically because the page was closed, minimised or
            left during the exam, with the answers given so far.
          </p>
        )}
        <p className="mt-3 text-xs text-slate-500">
          Each subject is scored out of 100, like the real JAMB — the total is out of{" "}
          {result.totalPossible}.{" "}
          {stored.savedToAccount === true
            ? "This result is saved to your account — see your progress there."
            : stored.savedToAccount === false
              ? "This result could not be saved to your account — it is kept only in this browser session."
              : "This result is kept only in this browser session."}
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-3">
          {wrong.length > 0 && (
            <button type="button" className="btn btn-accent" onClick={startRetry}>
              Retry the questions you got wrong ({wrong.length})
            </button>
          )}
          <Link href="/mock" className="btn btn-primary">
            Take another mock
          </Link>
          <Link href="/practice" className="btn btn-secondary">
            Practise by subject
          </Link>
        </div>
        {!isSubscribed && wrong.length > 0 && (
          <p className="mt-3 text-xs text-slate-500">
            The free retry covers at most 10 questions — subscribe to retry the rest.
          </p>
        )}
      </div>

      <div className="card mt-6">
        <h2 className="section-title">Score by subject</h2>
        <div className="mt-4 space-y-3">
          {result.subjects.map((s) => {
            const subject = practiceSubjectBySlug(s.subject);
            const pct = s.total > 0 ? Math.round((s.correct / s.total) * 100) : 0;
            return (
              <div key={s.subject}>
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span className="font-bold text-tg-blue-deep">{subject?.name ?? s.subject}</span>
                  <span className="font-semibold text-slate-600">
                    {s.correct}/{s.total} correct · {s.score}/100 ({pct}%)
                  </span>
                </div>
                <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-tg-blue"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <ScoreCard
        data={{
          title: result.title,
          totalScore: result.totalScore,
          totalPossible: result.totalPossible,
          subjects: result.subjects.map((s) => ({
            name: practiceSubjectBySlug(s.subject)?.name ?? s.subject,
            score: s.score,
            correct: s.correct,
            total: s.total,
          })),
          date: stored.startedAt ? new Date(stored.startedAt) : new Date(),
        }}
      />

      <div className="mt-6">
        <h2 className="section-title">Review your answers</h2>
        {stored.review === undefined ? (
          <p className="mt-2 text-sm text-slate-600">
            The question review is not available for this result — it was finished before the
            review was added. Take a new test to see the full review.
          </p>
        ) : (
          <>
            {!isSubscribed && (
              <p className="mt-2 text-sm text-slate-600">
                {review.length > 0
                  ? `Showing ${review.length} ${review.length === 1 ? "question" : "questions"} with answers — the ones from your free trial. Subscribe to review the full exam.`
                  : "You got all of your free answers right, so there is nothing to review from your free trial. Subscribe to review the full exam."}
              </p>
            )}
            <div className="mt-4 space-y-4">
              {review.map((entry) => {
                const subject = practiceSubjectBySlug(entry.subject);
                if (entry.locked) {
                  // Locked: only in results stored before the
                  // review stopped sending locked entries — the
                  // question and the student's own answer, but
                  // never which option was correct and never the
                  // explanation — and no Correct/Wrong mark
                  // either, since that would give the answer away
                  // by elimination.
                  return (
                    <article key={entry.id} className="card">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h3 className="text-sm font-bold text-tg-blue-deep">
                          Question {entry.displayNumber} · {subject?.name}
                          {entry.topic ? ` · ${entry.topic}` : ""}
                        </h3>
                        <span className="badge bg-slate-100 text-slate-600">
                          <span className="badge-dot" />
                          Locked
                        </span>
                      </div>
                      <p className="mt-2 text-[15px] leading-relaxed" dir={directionFor(entry.question)}>
                        {entry.question}
                      </p>
                      <QuestionImage image={entry.image} />
                      <div className="mt-3 space-y-1.5">
                        {entry.options.map((opt, oi) => {
                          const isChosen = oi === entry.chosen;
                          return (
                            <p
                              key={oi}
                              dir={directionFor(opt)}
                              className={`rounded-lg border px-3 py-2 text-sm ${
                                isChosen
                                  ? "border-slate-400 bg-slate-50 font-semibold text-slate-800"
                                  : "border-slate-200 text-slate-700"
                              }`}
                            >
                              <strong>{String.fromCharCode(65 + oi)}.</strong> {opt}
                              {isChosen ? " — your answer" : ""}
                            </p>
                          );
                        })}
                      </div>
                      <p className="mt-3 text-sm text-slate-600">
                        Subscribe to review this question — the correct answer and explanation
                        are behind the subscription.{" "}
                        <Link href="/subscribe" className="font-bold text-tg-blue underline">
                          Subscribe for full usage
                        </Link>
                      </p>
                    </article>
                  );
                }
                const chosen = entry.chosen;
                const isCorrect = chosen === entry.correctAnswer;
                return (
                  <article key={entry.id} className="card">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-sm font-bold text-tg-blue-deep">
                        Question {entry.displayNumber} · {subject?.name}
                        {entry.topic ? ` · ${entry.topic}` : ""}
                      </h3>
                      <span
                        className={`badge ${isCorrect ? "badge-ok" : "badge-off"}`}
                      >
                        <span className="badge-dot" />
                        {chosen === null
                          ? "Not answered"
                          : isCorrect
                            ? "Correct"
                            : "Wrong"}
                      </span>
                    </div>
                    <p className="mt-2 text-[15px] leading-relaxed" dir={directionFor(entry.question)}>
                      {entry.question}
                    </p>
                    <QuestionImage image={entry.image} />
                    <div className="mt-3 space-y-1.5">
                      {entry.options.map((opt, oi) => {
                        const isAnswer = oi === entry.correctAnswer;
                        const isChosen = oi === chosen;
                        return (
                          <p
                            key={oi}
                            dir={directionFor(opt)}
                            className={`rounded-lg border px-3 py-2 text-sm ${
                              isAnswer
                                ? "border-green-300 bg-green-50 font-semibold text-green-900"
                                : isChosen
                                  ? "border-red-300 bg-red-50 font-semibold text-red-900"
                                  : "border-slate-200 text-slate-700"
                            }`}
                          >
                            <strong>{String.fromCharCode(65 + oi)}.</strong> {opt}
                            {isAnswer ? " — correct answer" : ""}
                            {isChosen && !isAnswer ? " — your answer" : ""}
                            {isChosen && isAnswer ? " — your answer" : ""}
                          </p>
                        );
                      })}
                    </div>
                    {entry.explanation && (
                      <p className="mt-3 rounded-lg bg-tg-mist px-3 py-2 text-sm leading-relaxed text-tg-blue-deep">
                        <strong>Why:</strong> {entry.explanation}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
