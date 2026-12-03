"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RESULT_STORAGE_KEY, type StoredResult } from "@/components/ExamRoom";
import { MISTAKES_STORAGE_KEY, freeRetryQuestions, reviewQuestions, wrongQuestions, type StoredMistakes } from "@/lib/mistakes";
import { directionFor } from "@/lib/rtl";
import { practiceSubjectBySlug } from "@/lib/jamb";

/**
 * Results — read from sessionStorage, where the exam room stored
 * the finished attempt. The attempt was also saved to the
 * student's account when the exam room could reach the server; the
 * session copy is what this page shows, so a direct visit (or a
 * cleared session) has no result to show and says so plainly.
 *
 * Shows the total out of 400 (mock) or 100 (practice), the
 * per-subject breakdown, and a full review: every question with the
 * correct answer, the student's answer, and the explanation.
 */
export default function ResultsPage() {
  const router = useRouter();
  const [stored] = useState<StoredResult | null | undefined>(() => {
    if (typeof window === "undefined") return undefined;
    try {
      const raw = sessionStorage.getItem(RESULT_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as StoredResult) : null;
    } catch {
      return null;
    }
  });

  if (stored === undefined) {
    return (
      <div className="card mt-6">
        <p className="text-sm text-slate-500">Loading your result…</p>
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
        </div>
      </div>
    );
  }

  const { result, exam } = stored;
  const correctTotal = result.subjects.reduce((sum, s) => sum + s.correct, 0);
  const questionTotal = result.subjects.reduce((sum, s) => sum + s.total, 0);
  const percent =
    questionTotal > 0 ? Math.round((correctTotal / questionTotal) * 100) : 0;
  // Subscribers retry everything they got wrong; anyone else retries
  // only the wrong ones from their 10 free answers. A stored result
  // from before this change has no flag and counts as not subscribed.
  // The order is the order the student saw the questions in, so the
  // retry and the review follow the exam room, not the assembled
  // exam; a result from before it was recorded has none and falls
  // back to the assembled order.
  const isSubscribed = stored.subscribed === true;
  const wrong = isSubscribed
    ? wrongQuestions(exam, result.answers, stored.order)
    : freeRetryQuestions(exam, result.answers, stored.order);
  // The review follows the same rule: subscribers review the whole
  // exam, anyone else only the questions in their free retry set —
  // the correct answers and explanations for the rest stay behind
  // the subscription.
  const reviewEntries = reviewQuestions(exam, result.answers, isSubscribed, stored.order);

  function startRetry() {
    const storedMistakes: StoredMistakes = { questions: wrong, attemptTitle: result.title };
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

      <div className="mt-6">
        <h2 className="section-title">Review your answers</h2>
        {!isSubscribed && (
          <p className="mt-2 text-sm text-slate-600">
            {reviewEntries.length > 0
              ? `Showing ${reviewEntries.length} of ${exam.questions.length} questions — the ones from your free retry. Subscribe to review the rest.`
              : "You got all of your free answers right. Subscribe to review the rest of the exam."}
          </p>
        )}
        <div className="mt-4 space-y-4">
          {reviewEntries.map(({ question: q, index: i, displayNumber }) => {
            const chosen = result.answers[i];
            const isCorrect = chosen === q.answer;
            const subject = practiceSubjectBySlug(q.subject);
            return (
              <article key={q.id} className="card">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-bold text-tg-blue-deep">
                    Question {displayNumber} · {subject?.name}
                    {q.topic ? ` · ${q.topic}` : ""}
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
                <p className="mt-2 text-[15px] leading-relaxed" dir={directionFor(q.question)}>
                  {q.question}
                </p>
                <div className="mt-3 space-y-1.5">
                  {q.options.map((opt, oi) => {
                    const isAnswer = oi === q.answer;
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
                {q.explanation && (
                  <p className="mt-3 rounded-lg bg-tg-mist px-3 py-2 text-sm leading-relaxed text-tg-blue-deep">
                    <strong>Why:</strong> {q.explanation}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
}
