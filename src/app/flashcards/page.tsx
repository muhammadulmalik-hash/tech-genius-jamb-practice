import type { Metadata } from "next";
import Link from "next/link";
import { PRACTICE_SUBJECTS, type SubjectSlug } from "@/lib/jamb";
import { requireUser } from "@/lib/gating";
import { flashcardSubjectPath } from "@/lib/flashcards";

export const metadata: Metadata = {
  title: "Flashcards | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

/**
 * Flashcards, step one: the available subjects. Picking a
 * subject shows its topics; picking a topic opens that
 * topic's deck (see src/lib/flashcards).
 */
export default async function FlashcardsPage() {
  await requireUser("/flashcards");
  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Flashcards</h1>
      </div>
      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600">
        Quick revision, one card at a time. Pick a subject, then a topic, and flip
        through its cards — question on the front, answer and explanation on the back.
      </p>
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {PRACTICE_SUBJECTS.map((s) => (
          <div key={s.slug} className="card">
            <p className="font-bold text-tg-blue-deep">{s.name}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link
                href={flashcardSubjectPath(s.slug as SubjectSlug)}
                className="btn btn-primary btn-sm"
              >
                See topics
              </Link>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-4 text-center text-xs text-slate-500">
        <Link href="/practice" className="font-bold text-tg-blue underline">
          Practise by subject instead
        </Link>
      </p>
    </div>
  );
}
