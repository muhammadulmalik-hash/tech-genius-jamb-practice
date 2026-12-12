"use client";

import { useState } from "react";
import Link from "next/link";
import QuestionResultCard, { type ResultWithBookmark } from "@/components/QuestionResultCard";

/** The notebook list: removing a bookmark drops its card. */
export default function NotebookList({ initial }: { initial: ResultWithBookmark[] }) {
  const [items, setItems] = useState(initial);
  if (items.length === 0) {
    return (
      <div className="card mt-6">
        <p className="text-sm leading-relaxed text-slate-600">
          Nothing saved yet.{" "}
          <Link href="/search" className="font-bold text-tg-blue underline">
            Search questions
          </Link>{" "}
          and tap “Save to notebook” on the ones you want to revisit.
        </p>
      </div>
    );
  }
  return (
    <div className="mt-6 space-y-4">
      {items.map((r) => (
        <QuestionResultCard
          key={`${r.subject}:${r.batch}:${r.questionId}`}
          result={r}
          onBookmarkChange={(bookmarked) => {
            if (!bookmarked) {
              setItems((prev) =>
                prev.filter(
                  (x) =>
                    !(
                      x.subject === r.subject &&
                      x.batch === r.batch &&
                      x.questionId === r.questionId
                    ),
                ),
              );
            }
          }}
        />
      ))}
    </div>
  );
}
