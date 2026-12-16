"use client";

/**
 * One topic's flashcard deck: think over the question, flip
 * the card to see the correct option and explanation, mark
 * whether you knew it, and move on. The fronts arrive with no
 * answer key; the back is fetched from the server on flip
 * (see src/lib/flashcards), so a locked card cannot be read
 * from the page. Progress (known / still learning) is kept on
 * the device for this deck.
 */

import { useEffect, useMemo, useState } from "react";
import QuestionImage from "@/components/QuestionImage";
import type { FlashcardBack, FlashcardFront } from "@/lib/flashcards";

type Mark = "known" | "learning";

export default function FlashcardDeck({
  fronts,
  deckKey,
  reveal,
}: {
  fronts: FlashcardFront[];
  /** Stable identity of this deck, for on-device progress. */
  deckKey: string;
  reveal: (id: string) => Promise<FlashcardBack>;
}) {
  const [order, setOrder] = useState<number[]>(() => fronts.map((_, i) => i));
  const [pos, setPos] = useState(0);
  const [back, setBack] = useState<FlashcardBack | null>(null);
  const [busy, setBusy] = useState(false);
  const [marks, setMarks] = useState<Record<string, Mark>>({});

  const storageKey = `flashcards:${deckKey}`;
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) setMarks(JSON.parse(raw) as Record<string, Mark>);
    } catch {
      /* progress is a nicety, never a blocker */
    }
  }, [storageKey]);

  const card = fronts[order[pos]];
  const known = useMemo(
    () => fronts.filter((f) => marks[f.id] === "known").length,
    [fronts, marks],
  );

  function go(next: number) {
    setPos(Math.min(Math.max(next, 0), fronts.length - 1));
    setBack(null);
  }

  async function flip() {
    if (!card || back || busy) return;
    setBusy(true);
    try {
      setBack(await reveal(card.id));
    } finally {
      setBusy(false);
    }
  }

  function mark(value: Mark) {
    if (!card) return;
    const next = { ...marks, [card.id]: value };
    setMarks(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* ignore */
    }
    if (pos < fronts.length - 1) go(pos + 1);
  }

  function shuffleDeck() {
    const next = [...order];
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }
    setOrder(next);
    setPos(0);
    setBack(null);
  }

  if (!card) return null;

  return (
    <div className="card mt-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">
          Card {pos + 1} of {fronts.length} · {known} known
        </p>
        <button type="button" className="btn btn-secondary btn-sm" onClick={shuffleDeck}>
          Shuffle deck
        </button>
      </div>
      <div className="flashcard-progress" aria-hidden="true">
        <div
          className="flashcard-progress-fill"
          style={{ width: `${((pos + 1) / fronts.length) * 100}%` }}
        />
      </div>

      {/*
        A real card flip: the front face carries the question and
        options, the back face the highlighted options, answer and
        explanation. The back content only exists after the server
        reveal, so a locked card still cannot be read from the page.
        Keying the flipping element by card id means moving to the
        next card starts face-up instead of rotating back. The
        Flip / mark buttons sit outside the flipping element, so
        they never trigger or ride the animation.
      */}
      <div className="flashcard-scene mt-4">
        <div
          key={card.id}
          data-testid="flashcard-flip"
          data-flipped={back ? "true" : "false"}
          className={`flashcard-inner ${back ? "flashcard-inner-flipped" : ""}`}
        >
          <div className="flashcard-face flashcard-face-front" aria-hidden={back ? true : undefined}>
            <div className="flashcard-face-head">
              <span className="flashcard-chip flashcard-chip-question">Question</span>
              <span className="flashcard-chip flashcard-chip-count">
                {pos + 1} / {fronts.length}
              </span>
            </div>
            <p className="flashcard-question">{card.question}</p>
            <QuestionImage image={card.image} />
            <ol className="mt-4 space-y-2.5">
              {card.options.map((opt, i) => (
                <li key={i} className="flashcard-option">
                  <span className="flashcard-option-letter">
                    {String.fromCharCode(65 + i)}
                  </span>
                  <span>{opt}</span>
                </li>
              ))}
            </ol>
          </div>
          <div
            className="flashcard-face flashcard-face-back"
            aria-hidden={back ? undefined : true}
          >
            {back && (
              <>
                <div className="flashcard-face-head">
                  <span className="flashcard-chip flashcard-chip-answer">Answer</span>
                  <span className="flashcard-chip flashcard-chip-count">
                    {pos + 1} / {fronts.length}
                  </span>
                </div>
                <p className="flashcard-question">{card.question}</p>
                <ol className="mt-4 space-y-2.5">
                  {card.options.map((opt, i) => (
                    <li
                      key={i}
                      className={`flashcard-option ${
                        i === back.answer ? "flashcard-option-correct" : ""
                      }`}
                    >
                      <span className="flashcard-option-letter">
                        {String.fromCharCode(65 + i)}
                      </span>
                      <span>{opt}</span>
                      {i === back.answer && (
                        <span className="flashcard-option-tick" aria-hidden="true">
                          ✓
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
                <div className="flashcard-answer-box">
                  <p className="font-extrabold text-tg-ink">
                    Answer: {String.fromCharCode(65 + back.answer)}. {back.answerText}
                  </p>
                  {back.explanation && (
                    <p className="mt-1.5 leading-relaxed text-slate-700">
                      {back.explanation}
                    </p>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {!back ? (
        <button
          type="button"
          className="btn btn-primary btn-sm mt-4"
          onClick={flip}
          disabled={busy}
        >
          {busy ? "Flipping…" : "Flip card"}
        </button>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => mark("known")}>
            I knew it
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => mark("learning")}
          >
            Still learning
          </button>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => go(pos - 1)}
          disabled={pos === 0}
        >
          Previous card
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => go(pos + 1)}
          disabled={pos === fronts.length - 1}
        >
          Next card
        </button>
      </div>
    </div>
  );
}
