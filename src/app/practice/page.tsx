import type { Metadata } from "next";
import Link from "next/link";
import ExamRoom from "@/components/ExamRoom";
import LockedLink from "@/components/LockedLink";
import { PRACTICE_SEO, pageMetadata } from "@/lib/seo";
import { SUBJECTS, assemblePractice, subjectBySlug, type SubjectSlug } from "@/lib/jamb";
import { loadQuestionBank } from "@/lib/questions";
import { requireUser } from "@/lib/gating";
import { hasActiveSubscription } from "@/lib/subscription";
import { getMonthlyPriceNgn } from "@/lib/pricing";

export const metadata: Metadata = pageMetadata(PRACTICE_SEO);

/**
 * Practice by subject: untimed by default, with a timed option
 * (1 minute per question). Practice is never auto-submitted for
 * leaving the page — that rule is for the timed mock only.
 * A session uses at most two-thirds of the subject's bank, so
 * there are always fresh questions left for next time.
 */
export default async function PracticePage({
  searchParams,
}: {
  searchParams: Promise<{ subject?: string; timed?: string }>;
}) {
  const params = await searchParams;
  // The test starts free: only an account is needed. Whether the
  // student is subscribed decides what happens after 10 answers —
  // the exam room shows the paywall then (see components/ExamRoom).
  const { id: userId } = await requireUser("/practice");
  const subscribed = await hasActiveSubscription(userId);
  const slug = params.subject ?? "";
  const subject = subjectBySlug(slug);

  // No subject picked yet — show the subject cards.
  if (!subject) {
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">Practise by subject</h1>
        </div>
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
  // The questions are always mixed up — every student gets a
  // different order. There is no shuffle switch anywhere.
  const shuffle = true;
  const exam = assemblePractice(subject.slug as SubjectSlug, bank, {
    timed,
    shuffle,
  });
  // The identity of this test: the same subject, timing and shuffle
  // pick up the same saved session, so a student who leaves to pay
  // and comes back resumes this exact session.
  const sessionKey = `practice:${subject.slug}:timed=${timed ? 1 : 0}:shuffle=${shuffle ? 1 : 0}`;

  return (
    <div>
      <p className="alert alert-info mb-4">
        {subject.name} practice — {exam.questions.length} question
        {exam.questions.length === 1 ? "" : "s"}
        {timed ? ", timed at 1 minute per question" : ", untimed"}. Your answers are marked when
        you submit, with an explanation for each question.
      </p>
      <ExamRoom
        exam={exam}
        shuffle={shuffle}
        autoSubmitOnLeave={false}
        persist
        subscribed={subscribed}
        sessionKey={sessionKey}
        priceNgn={getMonthlyPriceNgn()}
      />
      <p className="mt-4 text-center text-xs text-slate-500">
        <LockedLink href="/practice" className="font-bold text-tg-blue underline">
          Choose another subject
        </LockedLink>
        {" · "}
        <LockedLink
          href={`/practice?subject=${subject.slug}${timed ? "" : "&timed=1"}`}
          className="font-bold text-tg-blue underline"
        >
          {timed ? "Try it untimed" : "Try it timed"}
        </LockedLink>
      </p>
    </div>
  );
}
