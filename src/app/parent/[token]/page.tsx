import type { Metadata } from "next";
import { resolveParentView } from "@/lib/parentLink";
import { practiceSubjectBySlug } from "@/lib/jamb";
import ParentGiftForm from "@/components/ParentGiftForm";
import { formatNaira, getMonthlyPriceNgn } from "@/lib/pricing";

export const metadata: Metadata = {
  title: "Student Progress | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

/**
 * Parent progress view (Phase 2, §2.20): read-only, no account,
 * aggregates only. An unknown, revoked or expired link all show
 * the same message. The gift button opens guest checkout scoped
 * to this token; no parent account is needed.
 */
export default async function ParentPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const view = await resolveParentView(token);

  if (!view) {
    return (
      <div className="card mt-6">
        <h1 className="section-title">This progress link is not available</h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          The link may have expired, or the student may have revoked it. Ask your child to
          create a fresh parent progress link from their account page.
        </p>
      </div>
    );
  }

  const { summary, countdown } = view;
  const projected = summary.projected;

  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">{view.studentFirstName}&rsquo;s progress</h1>
      </div>

      <div className="card mt-6">
        <p className="text-lg font-extrabold text-tg-blue-deep">{countdown.headline}</p>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Practice sessions, last 7 days
            </dt>
            <dd className="font-bold">{summary.sessionsLast7Days}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Practice sessions, last 28 days
            </dt>
            <dd className="font-bold">{summary.sessionsLast28Days}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Current streak
            </dt>
            <dd className="font-bold">
              {summary.streak.current} {summary.streak.current === 1 ? "day" : "days"}
              {summary.streak.freezeBank > 0
                ? ` (${summary.streak.freezeBank} freeze${summary.streak.freezeBank === 1 ? "" : "s"} banked)`
                : ""}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Projected UTME score (from mock exams)
            </dt>
            <dd className="font-bold">
              {projected
                ? `${projected.latest}/400${
                    projected.delta !== null
                      ? ` (${projected.delta >= 0 ? "+" : ""}${projected.delta} since the previous mock)`
                      : ""
                  }`
                : "No full mock yet"}
            </dd>
          </div>
        </dl>
      </div>

      <div className="card mt-6">
        <h2 className="section-title">Topics to work on</h2>
        {summary.weakTopics.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">
            Not enough answered questions yet to name weak topics honestly.
          </p>
        ) : (
          <ul className="mt-3 space-y-2 text-sm">
            {summary.weakTopics.map((t) => (
              <li key={`${t.subject}-${t.topic}`} className="flex flex-wrap justify-between gap-2">
                <span>
                  <strong className="text-tg-blue-deep">{t.topic}</strong>
                  {t.subject ? (
                    <span className="text-slate-500">
                      {" "}
                      · {practiceSubjectBySlug(t.subject)?.name ?? t.subject}
                    </span>
                  ) : null}
                </span>
                <span className="font-semibold text-slate-600">
                  {t.correct}/{t.attempted} correct ({t.accuracyPct}%)
                </span>
              </li>
            ))}
          </ul>
        )}
        <ParentGiftForm token={token} studentFirstName={view.studentFirstName} priceDisplay={formatNaira(getMonthlyPriceNgn())} label="Gift or extend a subscription" />
      </div>
    </div>
  );
}
