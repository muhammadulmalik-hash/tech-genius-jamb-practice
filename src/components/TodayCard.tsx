import Link from "next/link";
import { practiceSubjectBySlug } from "@/lib/jamb";
import { weakTopicsPath } from "@/lib/weakTopics";
import { loadWeakTopicSummary, todaysDrill } from "@/lib/weakTopics.server";

/**
 * The Today card: today's weak-topic drill, prescribed instead
 * of a menu. It names the 3 weakest topics with their mastery
 * and marks at stake, counts any spaced-repetition questions
 * due, and offers one tap into the drill. Reading the card
 * spends nothing — the drill only starts (and only counts as a
 * free start for an unpaid student) when the student opens it
 * and taps start on the weak-topics page.
 */
export default async function TodayCard({
  user,
}: {
  user: { id: string; jambSubjects: string[] };
}) {
  const summary = await loadWeakTopicSummary(user);
  const { plan } = todaysDrill(summary);

  return (
    <div className="card mt-6">
      <p className="eyebrow">Today</p>
      <h2 className="section-title mt-1">Fix my weak topics</h2>
      {plan.starter ? (
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          No answers on your account yet, so today&apos;s drill targets the
          topics worth the most marks in your subjects. Answer it and the
          drill starts prescribing from your own weak topics.
        </p>
      ) : (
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
      )}
      <p className="mt-3 text-sm text-slate-600">
        Today&apos;s drill: {plan.questionCount} questions, untimed
        {plan.reviewCount > 0
          ? `, including ${plan.reviewCount} question${plan.reviewCount === 1 ? "" : "s"} you missed before and are due to retry`
          : ""}
        .
      </p>
      <Link href={weakTopicsPath()} className="btn btn-primary mt-4">
        See today&apos;s drill
      </Link>
    </div>
  );
}
