"use client";
import { useSyncExternalStore } from "react";
import Link from "next/link";
import { NOVEL_PROGRESS_KEY, chapterProgress, type NovelChapterInfo } from "@/lib/novelChapters";


// Progress lives in localStorage (written by NovelChapterQuiz). Read it
// as an external store so server and first client render agree (empty),
// then the stored progress appears without a setState-in-effect.
const EMPTY: string[] = [];
let cachedRaw: string | null | undefined;
let cachedAnswered: string[] = EMPTY;
function subscribe() {
  return () => {};
}
function getServerSnapshot() {
  return EMPTY;
}
function getAnsweredSnapshot(): string[] {
  try {
    const raw = localStorage.getItem(NOVEL_PROGRESS_KEY);
    if (raw !== cachedRaw) {
      cachedRaw = raw;
      const parsed: unknown = raw ? JSON.parse(raw) : EMPTY;
      cachedAnswered = Array.isArray(parsed) ? (parsed as string[]) : EMPTY;
    }
  } catch {
    /* progress is a nicety, never block reading */
    return EMPTY;
  }
  return cachedAnswered;
}

export default function NovelChapterList({
  chapters,
  chapterQuestionIds,
}: {
  chapters: NovelChapterInfo[];
  chapterQuestionIds: Record<number, string[]>;
}) {
  const answered = useSyncExternalStore(subscribe, getAnsweredSnapshot, getServerSnapshot);
  return (
    <ol className="mt-3 space-y-2 text-sm">
      {chapters.map((c) => {
        const p = chapterProgress(chapterQuestionIds[c.number] ?? [], answered);
        return (
          <li key={c.number} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <a href={`#chapter-${c.number}`} className="font-semibold text-tg-blue underline">
              Chapter {c.number}: {c.title}
            </a>
            <span className="text-slate-600">
              {c.questionCount} questions{p.answered > 0 ? ` · ${p.answered}/${p.total} answered (${p.percent}%)` : ""}
            </span>
            <Link href={c.href} className="btn btn-sm">Practise this chapter</Link>
          </li>
        );
      })}
    </ol>
  );
}
