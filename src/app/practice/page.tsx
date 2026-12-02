import type { Metadata } from "next";
import Link from "next/link";
import ExamRoom from "@/components/ExamRoom";
import TargetScore from "@/components/TargetScore";
import { PRACTICE_SEO, pageMetadata } from "@/lib/seo";
import { SUBJECTS, assemblePractice, subjectBySlug, type SubjectSlug } from "@/lib/jamb";
import { loadQuestionBank } from "@/lib/questions";
import { requireSubscription } from "@/lib/gating";

export const metadata: Metadata = pageMetadata(PRACTICE_SEO);

/**
 * Practice by subject: untimed by default, with a timed option
 * (1 minute per question). Practice is never auto-submitted for
 * leaving the page — that rule is for the timed mock only.
 * The session uses every question in the subject's bank so far.
 */
export default async function PracticePage({
  searchParams,
}: {
  searchParams: Promise<{ subject?: string; timed?: string; shuffle?: string }>;
}) {
  const params = await searchParams;
  // Practice is locked without an active subscription — the student
  // is sent to subscribe (or to sign in first) and comes back here.
  const { user } = await requireSubscription("/practice");
  const slug = params.subject ?? "";
  const subject = subjectBySlug(slug);

  // No subject picked yet — show the subject cards.
  if (!subject) {
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">Practise by subject</h1>
        </div>
        <TargetScore course={user.course} />
        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600">
          Pick a subject and practise with answers and explanations. Untimed by default, or timed
          at 1 minute per question. Nothing is saved anywhere.
        </p>
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {SUBJECTS.map((s) => (
            <div key={s.slug} className="card">
              <p className="font-bold text-tg-blue-deep">{s.name}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link href={`/practice?subject=${s.slug}`} className="btn btn-primary btn-sm">
                  Practise untimed
                </Link>
                <Link
                  href={`/practice?subject=${s.slug}&timed=1`}
                  className="btn btn-secondary btn-sm"
                >
                  Practise timed
                </Link>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const bank = await loadQuestionBank(subject.slug as SubjectSlug);
  const timed = params.timed === "1";
  const shuffle = params.shuffle === "1";
  const exam = assemblePractice(subject.slug as SubjectSlug, bank, {
    timed,
    shuffle,
  });

  return (
    <div>
      <TargetScore course={user.course} />
      <p className="alert alert-info mb-4">
        {subject.name} practice — {exam.questions.length} question
        {exam.questions.length === 1 ? "" : "s"}
        {timed ? ", timed at 1 minute per question" : ", untimed"}. Your answers are marked when
        you submit, with an explanation for each question.
      </p>
      <ExamRoom exam={exam} shuffle={shuffle} autoSubmitOnLeave={false} persist />
      <p className="mt-4 text-center text-xs text-slate-500">
        <Link href="/practice" className="font-bold text-tg-blue underline">
          Choose another subject
        </Link>
        {" · "}
        <Link
          href={`/practice?subject=${subject.slug}${timed ? "" : "&timed=1"}`}
          className="font-bold text-tg-blue underline"
        >
          {timed ? "Try it untimed" : "Try it timed"}
        </Link>
      </p>
    </div>
  );
}
