"use client";

import { useState } from "react";
import type { SessionCard } from "@/lib/mistakeCards";

/**
 * One daily Mistake Cards session (strategy §2.6): front of the
 * card is the question the student missed; "Show answer" turns
 * it over to the correct answer, what they chose, and the
 * explanation. Know / Don't know records the review (POST
 * /api/cards/review — the server re-checks the card is really
 * theirs before saving the new schedule) and moves on.
 *
 * If saving fails, the session continues locally and says so —
 * a network failure must not eat the student's five minutes,
 * but it must not silently pretend the schedule was saved
 * either.
 */
export default function MistakeCardSession({
  cards,
  subjectNames,
}: {
  cards: SessionCard[];
  subjectNames: Record<string, string>;
}) {
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [knownCount, setKnownCount] = useState(0);
  const [saveFailed, setSaveFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  if (cards.length === 0) return null;

  if (index >= cards.length) {
    return (
      <section className="card" aria-label="Session complete">
        <h2 className="section-title">Session done</h2>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          You knew {knownCount} of {cards.length} cards. The ones you did not know
          come back tomorrow; the ones you knew return after a longer gap, so they
          stick. Come back tomorrow for the next session.
        </p>
        {saveFailed ? (
          <p className="alert alert-warn mt-4">
            Some reviews could not be saved to your account, so those cards may
            reappear sooner than scheduled. Nothing else is affected.
          </p>
        ) : null}
      </section>
    );
  }

  const card = cards[index];

  async function review(known: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/cards/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questionId: card.questionId, known }),
      });
      if (!res.ok) setSaveFailed(true);
    } catch {
      setSaveFailed(true);
    }
    if (known) setKnownCount((n) => n + 1);
    setRevealed(false);
    setIndex((i) => i + 1);
    setBusy(false);
  }

  return (
    <section className="card" aria-label="Mistake card">
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-bold text-slate-500">
          Card {index + 1} of {cards.length}
        </span>
        <span className="text-slate-500">
          {subjectNames[card.subject] ?? card.subject} · {card.topic}
          {card.timesMissed > 1 ? ` · missed ${card.timesMissed} times` : ""}
        </span>
      </div>

      <p className="mt-4 whitespace-pre-line text-base leading-relaxed text-slate-800">
        {card.question}
      </p>
      {card.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={card.image} alt="" className="mt-3 max-w-full rounded-lg" />
      ) : null}
      <ol className="mt-4 space-y-2">
        {card.options.map((option, i) => {
          const isAnswer = revealed && i === card.answer;
          const isChosen = revealed && i === card.chosen && i !== card.answer;
          return (
            <li
              key={i}
              className={
                isAnswer
                  ? "rounded-lg bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-800 ring-1 ring-emerald-200"
                  : isChosen
                    ? "rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 ring-1 ring-red-200"
                    : "rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700 ring-1 ring-slate-100"
              }
            >
              {String.fromCharCode(65 + i)}. {option}
              {isAnswer ? " — correct answer" : isChosen ? " — what you chose" : ""}
            </li>
          );
        })}
      </ol>

      {revealed ? (
        <>
          {card.explanation ? (
            <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-slate-700">
              <strong>Why:</strong> {card.explanation}
            </p>
          ) : (
            <p className="mt-4 text-sm text-slate-500">
              No explanation is recorded for this question yet — the correct answer
              above is the one to remember.
            </p>
          )}
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => review(true)}
            >
              I know this now
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => review(false)}
            >
              Still don&apos;t know
            </button>
          </div>
        </>
      ) : (
        <div className="mt-5">
          <p className="text-sm text-slate-500">
            Say the answer in your head first — then turn the card over.
          </p>
          <button
            type="button"
            className="btn btn-primary mt-3"
            onClick={() => setRevealed(true)}
          >
            Show answer
          </button>
        </div>
      )}
      {saveFailed ? (
        <p className="alert alert-warn mt-4">
          A review could not be saved; the session continues, and that card may
          reappear sooner than scheduled.
        </p>
      ) : null}
    </section>
  );
}
