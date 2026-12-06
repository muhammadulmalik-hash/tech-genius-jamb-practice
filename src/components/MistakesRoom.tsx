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
 * is highlighted and the explanation shown — then a Next button
 * moves on. At the end there is a summary of how many came right
 * on the retry, with links back to the results, to another mock,
 * and to practise by subject. No timer, no paywall, no
 * auto-submit, nothing is written to the account: it is a review.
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
  const [chosen, setChosen] = useState<number | null>(null);
  const [correctCount, setCorrectCount] = useState(0);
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
  const answered = chosen !== null;
  const isCorrect = answered && chosen === q.answer;

  function pick(i: number) {
    if (answered) return;
    setChosen(i);
    if (i === q.answer) setCorrectCount((c) => c + 1);
  }

  function next() {
    if (index + 1 >= total) {
      setFinished(true);
    } else {
      setIndex((i) => i + 1);
      setChosen(null);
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
      <div className="card mt-3">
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
            <div className="mt-4">
              <button type="button" className="btn btn-primary" onClick={next}>
                {index + 1 >= total ? "See your retry score" : "Next question"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
