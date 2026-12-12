import type { Metadata } from "next";
import Link from "next/link";
import ForecastPanel from "@/components/ForecastPanel";
import { loadSavedAttempts } from "@/lib/attemptHistory.server";
import { buildForecast, timedAnswersFromAttempts } from "@/lib/forecast";
import { requireUser } from "@/lib/gating";
import { SUBJECTS, subjectBySlug } from "@/lib/jamb";
import { QUESTION_BATCH_COUNT, loadQuestionBank } from "@/lib/questions";
import { bankTopicsFromQuestions } from "@/lib/syllabus";

export const metadata: Metadata = {
  title: "Score Forecaster | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

/**
 * Score Forecaster (strategy §2.10): projected UTME score with a
 * likely range, subject balance, movement, and the marks-lost
 * ledger — all from the student's saved mock/practice attempts.
 * The honesty rules (evidence minimum, Wilson range, rounding,
 * insufficient-data state) live in src/lib/forecast.ts.
 *
 * The four subjects are Use of English + the student's three
 * chosen subjects. A student who has not chosen subjects yet is
 * sent to choose them first: projecting for subjects they may
 * not sit would be a number about somebody else's exam.
 *
 * WAEC grade projection is deliberately absent: WAEC sessions
 * save no attempt rows, so there is no durable WAEC history to
 * project from (see src/lib/forecast.ts header). The page says
 * so plainly rather than guessing a grade from JAMB practice.
 */
export default async function ForecastPage() {
  const user = await requireUser("/forecast");
  const chosen = user.jambSubjects.filter((s) => s !== "english" && subjectBySlug(s));

  if (chosen.length < 3) {
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">Score forecaster</h1>
        </div>
        <section className="card mt-6">
          <h2 className="section-title">Choose your subjects first</h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            Your forecast is built from Use of English plus your three JAMB
            subjects, so we need to know which three those are before projecting
            anything.
          </p>
          <Link href="/onboarding" className="btn btn-primary mt-4">
            Select course &amp; subjects
          </Link>
        </section>
      </div>
    );
  }

  const subjects = ["english", ...chosen.slice(0, 3)];

  // Bank topic counts sharpen the confidence label (accuracy on
  // 2 of 40 topics says less than accuracy across most topics).
  const bankTopicCounts: Record<string, number> = {};
  await Promise.all(
    subjects.map(async (slug) => {
      const banks = await Promise.all(
        Array.from({ length: QUESTION_BATCH_COUNT }, (_, i) =>
          loadQuestionBank(slug as (typeof SUBJECTS)[number]["slug"], i + 1),
        ),
      );
      bankTopicCounts[slug] = bankTopicsFromQuestions(banks.flat()).length;
    }),
  );

  const attempts = await loadSavedAttempts(user.id);
  const forecast = buildForecast(subjects, timedAnswersFromAttempts(attempts), {
    bankTopicCounts,
  });
  const subjectNames = Object.fromEntries(SUBJECTS.map((s) => [s.slug, s.name]));

  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Score forecaster</h1>
      </div>
      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600">
        What your practice so far says about the score you are heading for — and
        exactly where the marks are leaking, so you know what to fix next. It
        updates after every saved mock and practice session.
      </p>
      <div className="mt-6">
        <ForecastPanel forecast={forecast} subjectNames={subjectNames} />
      </div>
      <section className="card mt-6" aria-label="WAEC grades">
        <h2 className="section-title">WAEC grades</h2>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          WAEC grade projection is not here yet. Your WAEC practice scores are not
          saved to your account the way JAMB attempts are, so there is no honest
          history to project a grade from — and guessing one from your JAMB
          practice would mislead you. When WAEC attempts are saved, projected
          grades (A1–F9) will appear here beside your UTME forecast.
        </p>
      </section>
    </div>
  );
}
