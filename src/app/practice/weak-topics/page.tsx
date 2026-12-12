import type { Metadata } from "next";
import Link from "next/link";
import ExamRoom from "@/components/ExamRoom";
import FreeTestLimitPrompt from "@/components/FreeTestLimitPrompt";
import LockedLink from "@/components/LockedLink";
import { practiceSubjectBySlug } from "@/lib/jamb";
import {
  getExamPin,
  getOrCreateExamPin,
  pinToShell,
} from "@/lib/examSession";
import { freeTestLimitReached } from "@/lib/freeTestLimit";
import { requireUser } from "@/lib/gating";
import { hasActiveSubscription } from "@/lib/subscription";
import { getMonthlyPriceNgn } from "@/lib/pricing";
import { dailyDrillSessionKey, weakTopicsPath } from "@/lib/weakTopics";
import { loadWeakTopicSummary, todaysDrill } from "@/lib/weakTopics.server";

export const metadata: Metadata = {
  title: "Fix my weak topics | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

/**
 * Fix My Weak Topics: per-topic mastery from the student's
 * attempt history, the marks at stake on each topic, and
 * today's auto-built drill — the 3 weakest topics in their
 * chosen subjects mixed with spaced repetition of questions
 * missed 3/7/14 days ago (see src/lib/weakTopics).
 *
 * Nothing is started — and no free start is used — until the
 * student taps start, mirroring the topic count picker. The
 * drill is one per day: resuming today's drill reuses its pin
 * and is not a new start; a new day's drill counts as a free
 * start for an unpaid student, and inside it the 10 free
 * answers and the view budget apply unchanged.
 */
export default async function WeakTopicsPage({
  searchParams,
}: {
  searchParams: Promise<{ start?: string }>;
}) {
  const params = await searchParams;
  const user = await requireUser("/practice/weak-topics");
  const subscribed = await hasActiveSubscription(user.id);
  const summary = await loadWeakTopicSummary(user);
  const { exam, plan } = todaysDrill(summary);
  const sessionKey = dailyDrillSessionKey(summary.subjects, summary.batch);
  const existingPin = await getExamPin(user.id, sessionKey);

  if (params.start === "1") {
    if (!existingPin && (await freeTestLimitReached(user.id, subscribed))) {
      return (
        <div>
          <div className="page-heading-panel">
            <h1 className="page-title">Today&apos;s drill</h1>
          </div>
          <FreeTestLimitPrompt
            returnUrl={weakTopicsPath(true)}
            priceNgn={getMonthlyPriceNgn()}
          />
        </div>
      );
    }
    const pin = await getOrCreateExamPin(
      user.id,
      sessionKey,
      exam,
      summary.batch,
      undefined,
      subscribed,
      {
        validQuestionIds: Object.fromEntries(
          Object.entries(summary.banks).map(([slug, questions]) => [
            slug,
            new Set((questions ?? []).map((q) => q.id)),
          ]),
        ),
      },
    );
    if (!pin) {
      return (
        <div>
          <div className="page-heading-panel">
            <h1 className="page-title">Today&apos;s drill</h1>
          </div>
          <FreeTestLimitPrompt
            returnUrl={weakTopicsPath(true)}
            priceNgn={getMonthlyPriceNgn()}
          />
        </div>
      );
    }
    return (
      <div>
        <p className="alert alert-info mb-4">
          Today&apos;s weak-topic drill: {pinToShell(pin).questionIds.length}{" "}
          questions, untimed, one subject at a time. Your answers are marked
          when you submit, with an explanation for each question.
        </p>
        <ExamRoom
          shell={pinToShell(pin)}
          shuffle
          autoSubmitOnLeave={false}
          persist
          subscribed={subscribed}
          sessionKey={sessionKey}
          priceNgn={getMonthlyPriceNgn()}
        />
        <p className="mt-4 text-center text-xs text-slate-500">
          <LockedLink
            href={weakTopicsPath()}
            className="font-bold text-tg-blue underline"
          >
            Back to my weak topics
          </LockedLink>
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Fix my weak topics</h1>
      </div>

      <div className="card mt-6">
        <p className="eyebrow">Today&apos;s drill</p>
        {plan.starter ? (
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            No answers on your account yet. Today&apos;s drill targets the
            topics worth the most marks in your subjects —{" "}
            {plan.topics
              .map(
                (t) =>
                  `${t.topic} (${practiceSubjectBySlug(t.subject)?.name ?? t.subject})`,
              )
              .join(", ")}
            . Answer it and tomorrow&apos;s drill prescribes from your own
            weak topics.
          </p>
        ) : (
          <>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Built from your 3 weakest topics
              {plan.reviewCount > 0
                ? `, plus ${plan.reviewCount} question${plan.reviewCount === 1 ? "" : "s"} you missed before and are due to retry`
                : ""}
              :
            </p>
            <ul className="mt-3 space-y-2 text-sm">
              {plan.topics.map((t) => (
                <li
                  key={`${t.subject}-${t.topic}`}
                  className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl border border-slate-200 px-4 py-3"
                >
                  <span>
                    <strong className="text-tg-blue-deep">{t.topic}</strong>{" "}
                    <span className="text-slate-500">
                      {practiceSubjectBySlug(t.subject)?.name ?? t.subject}
                      {t.marksAtStake !== null
                        ? ` · ≈ ${t.marksAtStake} marks at stake`
                        : ""}
                    </span>
                  </span>
                  <span className="font-bold text-slate-600">
                    {t.masteryPct}% mastery ({t.correct}/{t.answered})
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="mt-3 text-sm text-slate-600">
          {plan.questionCount} questions, untimed, marked on submit with
          explanations.
          {existingPin
            ? " You already started today's drill — resuming it does not use another free start."
            : ""}
        </p>
        <Link href={weakTopicsPath(true)} className="btn btn-primary mt-4">
          {existingPin ? "Resume today's drill" : "Start today's drill"}
        </Link>
      </div>

      {summary.mastery.length > 0 && (
        <div className="card mt-6">
          <h2 className="section-title">Your topics, weakest first</h2>
          <p className="mt-2 text-sm text-slate-600">
            Mastery is what you have answered right so far, from your saved
            mocks and practice. Marks at stake is roughly what each topic is
            worth in its subject.
          </p>
          <ul className="mt-4 space-y-2 text-sm">
            {summary.mastery.slice(0, 20).map((t) => (
              <li
                key={`${t.subject}-${t.topic}`}
                className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl border border-slate-200 px-4 py-3"
              >
                <span>
                  <strong className="text-tg-blue-deep">{t.topic}</strong>{" "}
                  <span className="text-slate-500">
                    {practiceSubjectBySlug(t.subject)?.name ?? t.subject}
                    {t.marksAtStake !== null
                      ? ` · ≈ ${t.marksAtStake} marks`
                      : ""}
                  </span>
                </span>
                <span className="font-bold text-slate-600">
                  {t.masteryPct}% ({t.correct}/{t.answered})
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="mt-4 text-center text-xs text-slate-500">
        <Link href="/practice/topics" className="font-bold text-tg-blue underline">
          Practise by topic
        </Link>
        {" · "}
        <Link href="/practice" className="font-bold text-tg-blue underline">
          Practise by subject
        </Link>
      </p>
    </div>
  );
}
