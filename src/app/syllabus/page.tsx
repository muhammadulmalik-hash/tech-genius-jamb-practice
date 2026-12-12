import type { Metadata } from "next";
import Link from "next/link";
import SyllabusMap from "@/components/SyllabusMap";
import { requireUser } from "@/lib/gating";
import { PRACTICE_SUBJECTS, practiceSubjectBySlug } from "@/lib/jamb";
import { prisma } from "@/lib/prisma";
import { QUESTION_BATCH_COUNT, loadQuestionBank } from "@/lib/questions";
import {
  answeredQuestionsFromAttempts,
  bankTopicsFromQuestions,
  buildQuestionIndex,
  buildSubjectProgress,
} from "@/lib/syllabus";

export const metadata: Metadata = {
  title: "Syllabus Mastery Map | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

/**
 * How many saved sessions the map reads, newest first. Earned
 * progress should cover the student's whole history, but each
 * saved attempt carries its full question list, so reading an
 * unbounded history gets heavy for a very active student. 200
 * sessions is far beyond any current account; when accounts
 * approach it, the fix is a per-question answer record written
 * at submit time, not a bigger cap here.
 */
const MAX_ATTEMPTS_READ = 200;

/**
 * Syllabus mastery map (earned progress v1): one tile per topic
 * in the question bank for the chosen subject — grey untouched,
 * amber attempted, green mastered at >= 70% over enough distinct
 * questions — with topic coverage and exam readiness shown as
 * two separate numbers. Progress comes from the student's saved
 * mock/practice attempts; nothing is ticked by hand.
 *
 * The topics are the bank's own topic tags, labelled as such on
 * the page. This is not the official JAMB syllabus text, and
 * the page never claims it is.
 *
 * WAEC sessions do not feed the map yet: WAEC saves no attempt
 * rows (see src/lib/waec), and its papers carry topic tags only
 * sometimes, so WAEC answers cannot honestly earn JAMB topic
 * progress today. Cross-exam credit is a later slice.
 */
export default async function SyllabusPage({
  searchParams,
}: {
  searchParams: Promise<{ subject?: string }>;
}) {
  const user = await requireUser("/syllabus");
  const params = await searchParams;

  // Default to the student's first chosen JAMB subject, else
  // Use of English. An unknown slug falls back the same way
  // instead of erroring — the picker below is the way out.
  const fallback =
    user.jambSubjects.map((s) => practiceSubjectBySlug(s)).find(Boolean) ??
    PRACTICE_SUBJECTS[0];
  const subject = practiceSubjectBySlug(params.subject ?? "") ?? fallback;

  // The topic map for this subject: every topic in either
  // question set, so a topic only exists here if the bank
  // actually holds questions for it.
  const banks = await Promise.all(
    Array.from({ length: QUESTION_BATCH_COUNT }, (_, i) =>
      loadQuestionBank(subject.slug, i + 1),
    ),
  );
  const bankQuestions = banks.flat();
  const bankTopics = bankTopicsFromQuestions(bankQuestions);
  const questionIndex = buildQuestionIndex(subject.slug, bankQuestions);

  const attempts = prisma
    ? await prisma.attempt.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
        take: MAX_ATTEMPTS_READ,
        select: { questions: true, answers: true, createdAt: true },
      })
    : [];

  const progress = buildSubjectProgress(
    subject.slug,
    bankTopics,
    answeredQuestionsFromAttempts(attempts, questionIndex),
  );

  // The student's own subjects first in the picker, then the rest.
  const own = new Set(user.jambSubjects);
  const pickerSubjects = [
    ...PRACTICE_SUBJECTS.filter((s) => own.has(s.slug)),
    ...PRACTICE_SUBJECTS.filter((s) => !own.has(s.slug)),
  ];

  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Syllabus mastery map</h1>
      </div>
      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600">
        Progress you earn by answering questions — nothing here is ticked by hand. The
        topics are the topic tags in our question bank for each subject, so this map
        shows exactly what you have covered and mastered in practice.
      </p>

      <nav aria-label="Choose a subject" className="mt-6 flex flex-wrap gap-2">
        {pickerSubjects.map((s) => {
          const selected = s.slug === subject.slug;
          return (
            <Link
              key={s.slug}
              href={`/syllabus?subject=${s.slug}`}
              aria-current={selected ? "page" : undefined}
              className={
                selected
                  ? "rounded-full bg-tg-blue px-3.5 py-2 text-xs font-bold text-white"
                  : "rounded-full bg-white px-3.5 py-2 text-xs font-bold text-tg-blue-deep ring-1 ring-slate-200 hover:bg-tg-mist"
              }
            >
              {s.name}
            </Link>
          );
        })}
      </nav>

      <h2 className="section-title mt-8">{subject.name}</h2>
      <div className="mt-4">
        <SyllabusMap
          subjectName={subject.name}
          subjectSlug={subject.slug}
          progress={progress}
        />
      </div>
    </div>
  );
}
