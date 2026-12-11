"use client";

import { useState } from "react";
import Link from "next/link";
import { directionFor } from "@/lib/rtl";
import { MISTAKES_STORAGE_KEY, type StoredMistakes } from "@/lib/mistakes";
import { practiceSubjectBySlug } from "@/lib/jamb";
import QuestionImage from "@/components/QuestionImage";

/**
 * Retry your mistakes — a review room, not a new attempt.
 *
 * Reads the wrong questions from sessionStorage (put there by the
 * results page or the account page) and walks through them one at
 * a time. Picking an answer marks it at once — the correct answer
 * is highlighted and the explanation shown. Previous/Next buttons
 * and a jump-to-question navigator (the same pattern as the exam
 * room) are always on screen, so the student can move through
 * the questions freely — including skipping one without answering
 * and coming back to it; an answer already picked stays picked.
 * At the end there is a summary of how many came right on the
 * retry, with links back to the results, to another mock, and to
 * practise by subject. No timer, no paywall, no auto-submit,
 * nothing is written to the account: it is a review.
 */
export default function MistakesRoom() {
  const [stored] = useState<StoredMistakes | null | undefined>(() => {
    if (typeof window === "undefined") return undefined;
    try {
      const raw = sessionStorage.getItem(MISTAKES_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as StoredMistakes;
      if (!parsed || !Array.isArray(parsed.questions)) return null;
      return parsed;
    } catch {
      return null;
    }
  });
  const [index, setIndex] = useState(0);
  // The pick for every question, kept per question so moving
  // Previous/Next (or jumping) never loses an answer already
  // given — and never counts it twice in the retry score.
  const [picks, setPicks] = useState<(number | null)[]>([]);
  const [navOpen, setNavOpen] = useState(true);
  const [finished, setFinished] = useState(false);

  if (stored === undefined) {
    return (
      <div className="card mt-6">
        <p className="text-sm text-slate-500">Loading your questions…</p>
      </div>
    );
  }

  if (stored === null || stored.questions.length === 0) {
    return (
      <div className="card mt-6">
        <p className="text-sm leading-relaxed text-slate-600">
          There are no questions to retry here. Finish a mock exam or a practice session first —
          the questions you get wrong will be waiting here to try again.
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
    );
  }

  const total = stored.questions.length;
  const correctCount = stored.questions.reduce(
    (count, question, i) => (picks[i] === question.answer ? count + 1 : count),
    0,
  );
  const answeredCount = picks.filter((pick) => pick !== null && pick !== undefined).length;

  if (finished) {
    const pct = total > 0 ? Math.round((correctCount / total) * 100) : 0;
    return (
      <div className="card mt-6 p-6 text-center sm:p-8">
        <p className="text-sm text-slate-500">
          Retry complete{stored.attemptTitle ? ` — ${stored.attemptTitle}` : ""}
        </p>
        <p className="mt-2 text-6xl font-extrabold tracking-tight text-tg-blue-deep">
          {correctCount} <span className="text-2xl text-slate-400">/ {total}</span>
        </p>
        <p className="mt-2 text-lg font-semibold text-tg-blue-deep">
          You got {correctCount} of {total} right this time ({pct}%)
        </p>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          {correctCount === total
            ? "Every one correct — those mistakes are fixed."
            : "Keep going — the ones you missed are worth another look in the review on your results page."}
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-3">
          <Link href="/results" className="btn btn-primary">
            Back to results
          </Link>
          <Link href="/mock" className="btn btn-secondary">
            Take another mock
          </Link>
          <Link href="/practice" className="btn btn-secondary">
            Practise by subject
          </Link>
        </div>
      </div>
    );
  }

  const q = stored.questions[index];
  const subject = practiceSubjectBySlug(q.subject);
  const chosen = picks[index] ?? null;
  const answered = chosen !== null;
  const isCorrect = answered && chosen === q.answer;

  function pick(i: number) {
    if (answered) return;
    setPicks((prev) => {
      const nextPicks = [...prev];
      nextPicks[index] = i;
      return nextPicks;
    });
  }

  function previous() {
    setIndex((i) => Math.max(0, i - 1));
  }

  function next() {
    if (index + 1 >= total) {
      setFinished(true);
    } else {
      setIndex((i) => i + 1);
    }
  }

  return (
    <div>
      <p className="mt-4 text-sm text-slate-600">
        Question {index + 1} of {total}
        {stored.attemptTitle ? ` · ${stored.attemptTitle}` : ""}
        {subject ? ` · ${subject.name}` : ""}
        {q.topic ? ` · ${q.topic}` : ""}
      </p>
      <div className="mt-3 flex flex-col gap-4 lg:flex-row lg:items-start">
        <aside
          aria-label="Question navigator"
          className="card p-4 sm:p-4 lg:order-2 lg:sticky lg:top-20 lg:w-60 lg:shrink-0"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-tg-blue-deep">Questions</h2>
            <button
              type="button"
              onClick={() => setNavOpen((o) => !o)}
              aria-expanded={navOpen}
              className="text-xs font-bold text-tg-blue underline"
            >
              {navOpen ? "Hide" : "Show"}
            </button>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {answeredCount} of {total} answered
          </p>
          {navOpen && (
            <>
              <div className="mt-3 grid max-h-80 grid-cols-8 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-10 lg:grid-cols-5">
                {stored.questions.map((question, i) => {
                  const state =
                    i === index
                      ? "current"
                      : picks[i] !== null && picks[i] !== undefined
                        ? "answered"
                        : "unanswered";
                  return (
                    <button
                      key={`${question.id}-${i}`}
                      type="button"
                      onClick={() => setIndex(i)}
                      aria-label={`Go to question ${i + 1}`}
                      aria-current={state === "current" ? "true" : undefined}
                      title={`Question ${i + 1}`}
                      className={`flex h-10 items-center justify-center rounded-lg border text-sm font-bold transition-colors ${
                        state === "current"
                          ? "border-tg-blue bg-tg-blue text-white"
                          : state === "answered"
                            ? "border-tg-blue bg-tg-mist text-tg-blue-deep"
                            : "border-slate-300 bg-white text-slate-700 hover:border-tg-blue"
                      }`}
                    >
                      {i + 1}
                    </button>
                  );
                })}
              </div>
              <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
                <span className="flex items-center gap-1">
                  <span className="inline-block h-3 w-3 rounded-sm border border-tg-blue bg-tg-blue" />
                  You are here
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-3 w-3 rounded-sm border border-tg-blue bg-tg-mist" />
                  Answered
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-3 w-3 rounded-sm border border-slate-300 bg-white" />
                  Not answered
                </span>
              </div>
            </>
          )}
        </aside>

        <div className="min-w-0 flex-1 lg:order-1">
          <div className="card">
            <p className="text-[15px] leading-relaxed" dir={directionFor(q.question)}>
              {q.question}
            </p>
            <QuestionImage image={q.image} />
            <div className="mt-4 space-y-2">
              {q.options.map((opt, oi) => {
                const isAnswer = oi === q.answer;
                const isChosen = oi === chosen;
                return (
                  <button
                    key={oi}
                    type="button"
                    dir={directionFor(opt)}
                    disabled={answered}
                    onClick={() => pick(oi)}
                    className={`block w-full rounded-lg border px-3 py-2 text-start text-sm ${
                      answered && isAnswer
                        ? "border-green-300 bg-green-50 font-semibold text-green-900"
                        : answered && isChosen
                          ? "border-red-300 bg-red-50 font-semibold text-red-900"
                          : "border-slate-200 text-slate-700 hover:border-tg-blue hover:bg-tg-mist"
                    }`}
                  >
                    <strong>{String.fromCharCode(65 + oi)}.</strong> {opt}
                    {answered && isAnswer ? " — correct answer" : ""}
                    {answered && isChosen && !isAnswer ? " — your answer" : ""}
                  </button>
                );
              })}
            </div>
            {answered && (
              <>
                <p className={`alert mt-4 ${isCorrect ? "alert-ok" : "alert-warn"}`}>
                  {isCorrect
                    ? "Correct — well done."
                    : "Not quite — the correct answer is highlighted above."}
                </p>
                {q.explanation && (
                  <p className="mt-3 rounded-lg bg-tg-mist px-3 py-2 text-sm leading-relaxed text-tg-blue-deep">
                    <strong>Why:</strong> {q.explanation}
                  </p>
                )}
              </>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={previous}
              disabled={index === 0}
              className="btn btn-secondary"
            >
              ← Previous
            </button>
            <button type="button" onClick={next} className="btn btn-primary">
              {index + 1 >= total ? "See your retry score" : "Next →"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
