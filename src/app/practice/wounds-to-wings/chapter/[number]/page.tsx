import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/gating";
import { hasActiveSubscription } from "@/lib/subscription";
import { chapterByNumber, questionsForChapter, NOVEL_FREE_QUESTIONS } from "@/lib/novelChapters";
import { loadAllNovelQuestions } from "@/lib/novelChapters.server";
import NovelChapterQuiz from "@/components/NovelChapterQuiz";

export const metadata: Metadata = {
  title: "Wounds to Wings Chapter Practice | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

export default async function NovelChapterPage({
  params,
}: {
  params: Promise<{ number: string }>;
}) {
  const { number } = await params;
  const chapterNumber = Number(number);
  const chapter = chapterByNumber(chapterNumber);
  if (!chapter) notFound();
  const user = await requireUser(`/practice/wounds-to-wings/chapter/${chapterNumber}`);
  const subscribed = await hasActiveSubscription(user.id);
  const all = questionsForChapter(await loadAllNovelQuestions(), chapterNumber);
  // Same free taste as other practice: first 10, then subscribe.
  const served = subscribed ? all : all.slice(0, NOVEL_FREE_QUESTIONS);

  async function checkAnswer(id: string, choice: number) {
    "use server";
    const u = await requireUser(`/practice/wounds-to-wings/chapter/${chapterNumber}`);
    const sub = await hasActiveSubscription(u.id);
    const bank = questionsForChapter(await loadAllNovelQuestions(), chapterNumber);
    const allowed = sub ? bank : bank.slice(0, NOVEL_FREE_QUESTIONS);
    const q = allowed.find((x) => x.id === id);
    if (!q) throw new Error("Question not available.");
    return { correct: choice === q.answer, answer: q.answer, explanation: q.explanation };
  }

  return (
    <div>
      <div className="page-heading-panel">
        <p className="eyebrow">Wounds to Wings · Chapter practice</p>
        <h1 className="page-title mt-1">Chapter {chapter.number}: {chapter.title}</h1>
        <p className="mt-1 text-sm text-slate-600">
          {all.length} questions in this chapter
          {subscribed ? "" : ` · first ${served.length} free`}
        </p>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link href={`/practice/wounds-to-wings/story#chapter-${chapter.number}`} className="btn btn-sm">
          Read this chapter
        </Link>
        <Link href="/practice/wounds-to-wings/story" className="btn btn-sm">All chapters</Link>
      </div>
      <NovelChapterQuiz
        questions={served.map((q) => ({ id: q.id, question: q.question, options: [...q.options] }))}
        checkAnswer={checkAnswer}
      />
      {!subscribed && all.length > served.length && (
        <div className="card mt-6">
          <p className="text-sm">
            Subscribe to practise all {all.length} questions in this chapter and every other chapter.
          </p>
          <Link href="/account" className="btn btn-primary btn-sm mt-3">Subscribe</Link>
        </div>
      )}
    </div>
  );
}
