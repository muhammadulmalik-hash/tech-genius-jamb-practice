"use client";

import { useState } from "react";
import Link from "next/link";
import { SUBJECTS } from "@/lib/jamb";

/**
 * The mock-exam setup: English is compulsory, so the student picks
 * exactly 3 of the other 10 subjects, optionally shuffles the
 * questions, and starts. The choice travels in the address
 * (/mock?subjects=...), so it can be shared and bookmarked.
 */
export default function MockPicker({ bankCounts }: { bankCounts: Record<string, number> }) {
  const choices = SUBJECTS.filter((s) => s.slug !== "english");
  const [picked, setPicked] = useState<string[]>(["mathematics", "physics", "chemistry"]);
  const [shuffle, setShuffle] = useState(true);

  function toggle(slug: string) {
    setPicked((prev) =>
      prev.includes(slug)
        ? prev.filter((s) => s !== slug)
        : prev.length >= 3
          ? prev
          : [...prev, slug],
    );
  }

  const ready = picked.length === 3;
  const href = `/mock?subjects=${picked.join(",")}${shuffle ? "&shuffle=1" : ""}`;

  return (
    <div>
      <p className="text-sm text-slate-600">
        <strong className="text-tg-blue-deep">English is compulsory.</strong> Pick any 3 other
        subjects for your mock exam.
      </p>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {choices.map((subject) => {
          const on = picked.includes(subject.slug);
          const count = bankCounts[subject.slug] ?? 0;
          return (
            <button
              key={subject.slug}
              type="button"
              onClick={() => toggle(subject.slug)}
              aria-pressed={on}
              className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left text-sm font-bold transition-colors ${
                on
                  ? "border-tg-blue bg-tg-mist text-tg-blue-deep shadow-[inset_0_0_0_1px_var(--tg-blue)]"
                  : "border-slate-300 bg-white text-slate-700 hover:border-tg-blue"
              }`}
            >
              <span>{subject.name}</span>
              <span className="text-xs font-semibold text-slate-500">
                {count} question{count === 1 ? "" : "s"} ready
              </span>
            </button>
          );
        })}
      </div>
      <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
        <input
          type="checkbox"
          checked={shuffle}
          onChange={(e) => setShuffle(e.target.checked)}
          className="h-4 w-4 accent-tg-blue"
        />
        Shuffle the questions (a different order for each student)
      </label>
      {ready ? (
        <Link href={href} className="btn btn-primary mt-4">
          Start mock exam — 2 hours
        </Link>
      ) : (
        <p className="mt-4 text-sm font-semibold text-amber-900">
          Pick {3 - picked.length} more subject{3 - picked.length === 1 ? "" : "s"} to start.
        </p>
      )}
      <p className="mt-2 text-xs text-slate-500">
        180 questions when the bank is full: 60 English, 40 in each of your 3 subjects. Scored
        out of 400, like the real JAMB.
      </p>
    </div>
  );
}
