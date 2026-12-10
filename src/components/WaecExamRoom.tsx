"use client";

import { useState } from "react";
import Link from "next/link";
import QuestionImage from "./QuestionImage";
import type { WaecClientQuestion, WaecReviewItem } from "@/lib/waec";

/**
 * The WAEC exam room: one past paper, in paper order, untimed.
 *
 * Unlike the JAMB room, this room holds the whole paper at once:
 * WAEC is paid-only, so there is no free trial to protect with
 * one-question-at-a-time delivery, and a past paper is taken in
 * its own order — it is never shuffled. The correct answers and
 * worked solutions never reach this component: they come back
 * from POST /api/waec/attempts only after the student submits.
 *
 * What this room never does: it has no timer, no auto-submit on
 * leaving, no paywall and no free-answer counting — the WAEC
 * pages refuse a non-subscriber before the test starts, and the
 * scoring route refuses them again. A WAEC session is not saved
 * anywhere: the score and review live in this run only, so the
 * student's JAMB history is never mixed with WAEC results.
 * There is no price or subscription mention in the room — except
 * the one error path where a subscription lapsed mid-test, which
 * has to say where to renew.
 */

type Stage = "answering" | "submitting" | "result";

export default function WaecExamRoom({
  title,
  subject,
  year,
  questions,
}: {
  title: string;
  subject: string;
  year: number;
  questions: WaecClientQuestion[];
}) {
  const [current, setCurrent] = useState(0);
  const [answers, setAnswers] = useState<(string | null)[]>(() =>
    questions.map(() => null),
  );
  const [stage, setStage] = useState<Stage>("answering");
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [result, setResult] = useState<{
    correct: number;
    total: number;
    percent: number;
    review: WaecReviewItem[];
  } | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [needsSubscription, setNeedsSubscription] = useState(false);

  const total = questions.length;
  const answeredCount = answers.filter((a) => a !== null).length;
  const question = questions[current];

  function choose(letter: string) {
    if (stage !== "answering") return;
    setAnswers((prev) => prev.map((a, i) => (i === current ? letter : a)));
  }

  async function submit() {
    if (!confirmSubmit) {
      setConfirmSubmit(true);
      return;
    }
    setConfirmSubmit(false);
    setStage("submitting");
    setSubmitError(null);
    setNeedsSubscription(false);
    try {
      const res = await fetch("/api/waec/attempts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject,
          year,
          answers: questions.map((q, i) => ({ id: q.id, chosen: answers[i] })),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        needsSubscription?: boolean;
        result?: { correct: number; total: number; percent: number };
        review?: WaecReviewItem[];
      };
      if (!res.ok || !data.ok || !data.result || !data.review) {
        setNeedsSubscription(data.needsSubscription === true);
        setSubmitError(data.error ?? "Your answers could not be marked. Try again.");
        setStage("answering");
        return;
      }
      setResult({ ...data.result, review: data.review });
      setStage("result");
    } catch {
      setSubmitError("Your answers could not be marked. Check your connection and try again.");
      setStage("answering");
    }
  }

  if (stage === "result" && result) {
    return (
      <div>
        <div className="card">
          <p className="eyebrow">Your result</p>
          <h2 className="section-title mt-1">{title}</h2>
          <p className="mt-3 text-2xl font-extrabold text-tg-blue-deep">
            {result.correct} out of {result.total} correct ({result.percent}%)
          </p>
          <p className="mt-2 text-sm text-slate-600">
            Review every question below, with the worked solution for each one.
          </p>
        </div>
        <div className="mt-6 space-y-4">
          {result.review.map((item) => (
            <div key={item.id} className="card">
              <p className="text-sm font-bold text-tg-blue-deep">
                Question {item.number}
                {item.topic ? ` · ${item.topic}` : ""}
              </p>
              <p className="mt-2 text-sm leading-relaxed">{item.stem}</p>
              <QuestionImage image={item.image} />
              <ul className="mt-3 space-y-2">
                {item.options.map((option) => {
                  const isCorrect = option.letter === item.correct;
                  const isChosen = option.letter === item.chosen;
                  return (
                    <li
                      key={option.letter}
                      className={`rounded-lg border px-3 py-2 text-sm ${
                        isCorrect
                          ? "border-green-600 bg-green-50 font-bold text-green-900"
                          : isChosen
                            ? "border-red-600 bg-red-50 font-bold text-red-900"
                            : "border-slate-200 text-slate-700"
                      }`}
                    >
                      <span className="font-bold">{option.letter}.</span> {option.text}
                      {isCorrect ? " — Correct answer" : ""}
                      {isChosen && !isCorrect ? " — Your answer" : ""}
                    </li>
                  );
                })}
              </ul>
              {item.chosen === null && (
                <p className="mt-2 text-sm text-slate-500">You did not answer this question.</p>
              )}
              {item.solution.trim() !== "" && (
                <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Worked solution
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-slate-700">{item.solution}</p>
                </div>
              )}
            </div>
          ))}
        </div>
        <p className="mt-6 text-center text-sm">
          <Link href="/waec" className="font-bold text-tg-blue underline">
            Choose another paper
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div>
      <p className="alert alert-info">
        {title} — {total} questions, untimed. Your answers are marked when you submit, with a
        worked solution for each question.
      </p>

      {needsSubscription && (
        <p className="alert alert-warn mt-4">
          Your subscription has ended, so your answers could not be marked.{" "}
          <Link href="/subscribe" className="font-bold text-tg-blue underline">
            Renew to see your score
          </Link>
          .
        </p>
      )}
      {submitError && !needsSubscription && (
        <p className="alert alert-warn mt-4">{submitError}</p>
      )}

      <div className="card mt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="font-bold text-tg-blue-deep">
            Question {current + 1} of {total}
            {question.topic ? ` · ${question.topic}` : ""}
          </p>
          <p className="text-sm text-slate-600">
            {answeredCount} of {total} answered
          </p>
        </div>

        <p className="mt-3 text-base leading-relaxed">{question.stem}</p>
        <QuestionImage image={question.image} />

        <div className="mt-4 space-y-2">
          {question.options.map((option) => {
            const selected = answers[current] === option.letter;
            return (
              <button
                key={option.letter}
                type="button"
                onClick={() => choose(option.letter)}
                aria-pressed={selected}
                className={`block w-full rounded-lg border px-4 py-3 text-left text-sm ${
                  selected
                    ? "border-tg-blue bg-sky-50 font-bold text-tg-blue-deep"
                    : "border-slate-300 bg-white text-slate-800 hover:border-tg-blue"
                }`}
              >
                <span className="font-bold">{option.letter}.</span> {option.text}
              </button>
            );
          })}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={current === 0}
            onClick={() => {
              setConfirmSubmit(false);
              setCurrent((c) => Math.max(0, c - 1));
            }}
          >
            ← Previous
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={current === total - 1}
            onClick={() => {
              setConfirmSubmit(false);
              setCurrent((c) => Math.min(total - 1, c + 1));
            }}
          >
            Next →
          </button>
        </div>
      </div>

      <div className="card mt-4">
        <p className="text-sm font-bold text-tg-blue-deep">Jump to a question</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {questions.map((q, i) => (
            <button
              key={q.id}
              type="button"
              onClick={() => {
                setConfirmSubmit(false);
                setCurrent(i);
              }}
              aria-label={`Question ${q.number}`}
              aria-current={i === current}
              className={`h-9 w-9 rounded-lg border text-sm font-bold ${
                i === current
                  ? "border-tg-blue bg-tg-blue text-white"
                  : answers[i] !== null
                    ? "border-tg-blue bg-sky-50 text-tg-blue-deep"
                    : "border-slate-300 bg-white text-slate-700 hover:border-tg-blue"
              }`}
            >
              {q.number}
            </button>
          ))}
        </div>
        <div className="mt-5">
          <button
            type="button"
            className="btn btn-primary"
            disabled={stage === "submitting"}
            onClick={submit}
          >
            {stage === "submitting"
              ? "Marking your answers…"
              : confirmSubmit
                ? `Tap again to submit — ${answeredCount} of ${total} answered`
                : "Submit test"}
          </button>
          {confirmSubmit && stage !== "submitting" && (
            <button
              type="button"
              className="btn btn-secondary ml-3"
              onClick={() => setConfirmSubmit(false)}
            >
              Keep answering
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
