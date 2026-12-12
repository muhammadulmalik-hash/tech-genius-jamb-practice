"use client";

import BookmarkButton from "@/components/BookmarkButton";
import ReportQuestionButton from "@/components/ReportQuestionButton";
import QuestionImage from "@/components/QuestionImage";
import { directionFor } from "@/lib/rtl";
import type { SearchResult } from "@/lib/questionSearch";

/**
 * One search/notebook result. A preview (non-subscriber) shows
 * subject, topic and the truncated stem only — that is all the
 * server sent. A full result (subscriber) shows the stem and
 * options; the correct answer is never part of either shape.
 */
export type ResultWithBookmark = SearchResult & { bookmarked?: boolean };

export default function QuestionResultCard({
  result,
  onBookmarkChange,
}: {
  result: ResultWithBookmark;
  onBookmarkChange?: (bookmarked: boolean) => void;
}) {
  return (
    <div className="card">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        {result.subjectName} · {result.topic}
      </p>
      {result.kind === "preview" ? (
        <>
          <p className="mt-2 text-[15px] leading-relaxed" dir={directionFor(result.stemPreview)}>
            {result.stemPreview}
          </p>
          <p className="mt-2 text-xs font-semibold text-slate-500">
            Subscribe to see the full question and its options.
          </p>
        </>
      ) : (
        <>
          <p className="mt-2 text-[15px] leading-relaxed" dir={directionFor(result.stem)}>
            {result.stem}
          </p>
          <QuestionImage image={result.image} />
          <ol className="mt-3 space-y-1.5 text-sm">
            {result.options.map((opt, oi) => (
              <li key={oi} className="flex gap-2">
                <strong className="shrink-0">{String.fromCharCode(65 + oi)}.</strong>
                <span dir={directionFor(opt)}>{opt}</span>
              </li>
            ))}
          </ol>
        </>
      )}
      <div className="mt-3 flex flex-wrap items-start gap-2">
        <BookmarkButton
          subject={result.subject}
          batch={result.batch}
          questionId={result.questionId}
          initialBookmarked={result.bookmarked ?? false}
          onChange={onBookmarkChange}
        />
        <ReportQuestionButton
          subject={result.subject}
          batch={result.batch}
          questionId={result.questionId}
        />
      </div>
    </div>
  );
}
