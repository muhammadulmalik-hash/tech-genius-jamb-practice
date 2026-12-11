"use client";

import Link from "next/link";
import { useState } from "react";

export interface WaecPickerSubject {
  slug: string;
  name: string;
  papers: { year: number; totalQuestions: number }[];
}

/**
 * Stepwise WAEC picker: pick a subject first, then the years
 * available for that subject appear, pick a year, and the test
 * page then offers Timed or Untimed before the test starts.
 * Subjects arrive already ordered (English first) from the
 * server page; years arrive newest first.
 */
export default function WaecPicker({ subjects }: { subjects: WaecPickerSubject[] }) {
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const selected = subjects.find((s) => s.slug === selectedSlug) ?? null;

  return (
    <div>
      <p className="text-sm font-bold text-tg-blue-deep">1. Pick a subject</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {subjects.map((subject) => (
          <button
            key={subject.slug}
            type="button"
            aria-pressed={subject.slug === selectedSlug}
            onClick={() => setSelectedSlug(subject.slug)}
            className={`card text-left font-bold text-tg-blue-deep ${
              subject.slug === selectedSlug ? "ring-2 ring-tg-blue" : ""
            }`}
          >
            {subject.name}
            <span className="mt-1 block text-sm font-medium text-slate-600">
              {subject.papers.length} {subject.papers.length === 1 ? "paper" : "papers"}
            </span>
          </button>
        ))}
      </div>
      {selected && (
        <div className="mt-6">
          <p className="text-sm font-bold text-tg-blue-deep">
            2. Pick a year — {selected.name}
          </p>
          <div className="card mt-3">
            <div className="flex flex-wrap gap-2">
              {selected.papers.map((paper) => (
                <Link
                  key={paper.year}
                  href={`/waec/${selected.slug}/${paper.year}`}
                  className="btn btn-primary btn-sm"
                >
                  {paper.year} · {paper.totalQuestions} questions
                </Link>
              ))}
            </div>
            <p className="mt-3 text-sm text-slate-600">
              Next you choose Timed or Untimed, then the test starts.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
