import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { practiceSubjectBySlug, type SubjectSlug } from "@/lib/jamb";
import { requireUser } from "@/lib/gating";
import { loadQuestionBank } from "@/lib/questions";
import { getQuestionBatch } from "@/lib/subscription";
import { flashcardTopicPath, flashcardTopics, flashcardsPath } from "@/lib/flashcards";

export const metadata: Metadata = {
  title: "Flashcard topics | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

/**
 * Flashcards, step two: one subject's topics with their card
 * counts, from the student's current question set. Picking a
 * topic opens its deck.
 */
export default async function FlashcardSubjectPage({
  params,
}: {
  params: Promise<{ subject: string }>;
}) {
  const { subject: slugParam } = await params;
  const subject = practiceSubjectBySlug(slugParam);
  if (!subject) notFound();
  const slug = subject.slug as SubjectSlug;
  const { id: userId } = await requireUser(`/flashcards/${slug}`);
  const batch = await getQuestionBatch(userId);
  const bank = await loadQuestionBank(slug, batch);
  const topics = flashcardTopics(bank);

  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">{subject.name} flashcards</h1>
      </div>
      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600">
        Pick a topic to open its deck — one card per question on that topic.
      </p>
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {topics.map(({ topic, count }) => (
          <div key={topic} className="card">
            <p className="font-bold text-tg-blue-deep">{topic}</p>
            <p className="mt-1 text-sm text-slate-600">
              {count} card{count === 1 ? "" : "s"}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link href={flashcardTopicPath(slug, topic)} className="btn btn-primary btn-sm">
                Open deck
              </Link>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-4 text-center text-xs text-slate-500">
        <Link href={flashcardsPath()} className="font-bold text-tg-blue underline">
          Choose another subject
        </Link>
      </p>
    </div>
  );
}
