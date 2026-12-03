"use client";

import { useState } from "react";
import Link from "next/link";
import { practiceDurationMin } from "@/lib/jamb";

/**
 * How many questions to attempt in a practice session.
 *
 * After picking a subject, the student chooses the number of
 * questions — from 1 up to everything the subject has — with
 * minus and plus buttons, a number box, and a sliding bar, all
 * kept in step. Timed practice runs 2 minutes for every 3
 * questions, so the timed minutes shown here move with the
 * count. Starting carries the choice in the address
 * (/practice?subject=...&count=N), so it can be shared and
 * bookmarked.
 */
export default function PracticeCountPicker({
  subjectSlug,
  subjectName,
  total,
  initialTimed,
}: {
  subjectSlug: string;
  subjectName: string;
  total: number;
  initialTimed: boolean;
}) {
  const [count, setCount] = useState(total);
  const [timed, setTimed] = useState(initialTimed);

  function clamp(n: number): number {
    if (!Number.isFinite(n)) return total;
    return Math.min(Math.max(1, Math.floor(n)), total);
  }

  const minutes = practiceDurationMin(count);
  const untimedHref = `/practice?subject=${subjectSlug}&count=${count}`;
  const timedHref = `${untimedHref}&timed=1`;

  return (
    <div>
      <label
        htmlFor="practice-count"
        className="text-sm font-bold text-tg-blue-deep"
      >
        How many questions do you want to attempt?
      </label>
      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setCount((c) => clamp(c - 1))}
          disabled={count <= 1}
          aria-label="One fewer question"
          className="btn btn-secondary px-4 text-lg font-extrabold"
        >
          −
        </button>
        <input
          id="practice-count"
          type="number"
          min={1}
          max={total}
          value={count}
          onChange={(e) => setCount(clamp(Number(e.target.value)))}
          aria-label="Number of questions"
          className="w-24 rounded-xl border border-slate-300 px-3 py-2.5 text-center text-lg font-extrabold text-tg-blue-deep"
        />
        <button
          type="button"
          onClick={() => setCount((c) => clamp(c + 1))}
          disabled={count >= total}
          aria-label="One more question"
          className="btn btn-secondary px-4 text-lg font-extrabold"
        >
          +
        </button>
        <span className="text-sm font-semibold text-slate-600">
          of {total} available
        </span>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <span className="text-xs font-bold text-slate-500">1</span>
        <input
          type="range"
          min={1}
          max={total}
          value={count}
          onChange={(e) => setCount(clamp(Number(e.target.value)))}
          aria-label="Number of questions"
          className="w-full accent-tg-blue"
        />
        <span className="text-xs font-bold text-slate-500">{total}</span>
      </div>
      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Timing">
        <button
          type="button"
          onClick={() => setTimed(false)}
          aria-pressed={!timed}
          className={`rounded-full border px-4 py-2 text-sm font-bold transition-colors ${
            !timed
              ? "border-tg-blue bg-tg-blue text-white"
              : "border-slate-300 bg-white text-slate-700 hover:border-tg-blue"
          }`}
        >
          Untimed
        </button>
        <button
          type="button"
          onClick={() => setTimed(true)}
          aria-pressed={timed}
          className={`rounded-full border px-4 py-2 text-sm font-bold transition-colors ${
            timed
              ? "border-tg-blue bg-tg-blue text-white"
              : "border-slate-300 bg-white text-slate-700 hover:border-tg-blue"
          }`}
        >
          Timed — {minutes} minutes
        </button>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        Timed practice runs 2 minutes for every 3 questions — {count} question
        {count === 1 ? "" : "s"} in {minutes} minute{minutes === 1 ? "" : "s"}.
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        {timed ? (
          <Link href={timedHref} className="btn btn-primary">
            Start timed practice — {minutes} minutes
          </Link>
        ) : (
          <Link href={untimedHref} className="btn btn-primary">
            Start practice — {count} question{count === 1 ? "" : "s"}
          </Link>
        )}
      </div>
      <p className="mt-2 text-xs text-slate-500">
        {subjectName} practice — your answers are marked when you submit, with an explanation
        for each question.
      </p>
    </div>
  );
}
