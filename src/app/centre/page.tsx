import type { Metadata } from "next";
import CentrePanel from "@/components/CentrePanel";
import CentreSeatBuy from "@/components/CentreSeatBuy";
import CentreSeatLock from "@/components/CentreSeatLock";
import { requireUser } from "@/lib/gating";
import { getCentreDashboard, listOwnedCentres } from "@/lib/centre";
import { practiceSubjectBySlug } from "@/lib/jamb";
import { CENTRE_SEAT_MIN_STUDENTS, CENTRE_SEAT_PRICE_NGN, formatNaira } from "@/lib/pricing";

export const metadata: Metadata = {
  title: "Centre Dashboard | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

/**
 * Centre partner dashboard basics (Phase 2, §2.18). Cohort
 * aggregates only — activity, streaks, projected scores, cohort
 * weak topics. No answers, no emails. Centre seat pricing is
 * shown with quantity checkout; joining consumes a seat.
 * First owned centre is shown; multi-centre switching is later.
 */
export default async function CentrePage() {
  const user = await requireUser("/centre");
  const centres = await listOwnedCentres(user.id);
  const first = centres[0];
  const dashboard = first ? await getCentreDashboard(user.id, first.id) : null;
  const view = dashboard?.ok ? dashboard.value : null;

  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Centre dashboard</h1>
      </div>

      {!view ? (
        <CentrePanel centreId={null} members={[]} />
      ) : (
        <>
          <div className="card mt-6">
            <h2 className="section-title">{view.centreName}</h2>
            <div className="mt-4 rounded-xl border border-slate-200 px-4 py-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Centre join code
              </p>
              {view.joinCode ? (
                <p className="mt-1 text-sm text-slate-600">
                  <strong className="text-lg tracking-widest text-tg-blue-deep">
                    {view.joinCode}
                  </strong>{" "}
                  — share this code with your students; they enter it at /centre/join to join
                  your cohort.
                </p>
              ) : (
                <p className="mt-1 text-sm text-slate-600">
                  This centre was created before codes were kept on the dashboard. Use
                  &ldquo;New join code&rdquo; below once — the new code will stay shown here.
                </p>
              )}
            </div>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Students in cohort
                </dt>
                <dd className="font-bold">{view.memberCount}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Active in last 7 days
                </dt>
                <dd className="font-bold">{view.activeLast7Days}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Sessions in last 7 days
                </dt>
                <dd className="font-bold">{view.totalSessionsLast7Days}</dd>
              </div>
            </dl>

            <h3 className="mt-6 font-extrabold text-tg-blue-deep">Cohort weak topics</h3>
            {view.cohortWeakTopics.length === 0 ? (
              <p className="mt-2 text-sm text-slate-600">
                Not enough answered questions yet to name weak topics honestly.
              </p>
            ) : (
              <ul className="mt-2 space-y-2 text-sm">
                {view.cohortWeakTopics.map((t) => (
                  <li
                    key={`${t.subject}-${t.topic}`}
                    className="flex flex-wrap justify-between gap-2"
                  >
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
          </div>

          <div className="card mt-6">
            <h2 className="section-title">Centre leaderboard</h2>
            <p className="mt-2 text-sm text-slate-600">
              Ranked by latest projected mock score. Students with no mock yet sit below
              scored students, ordered by sessions this week.
            </p>
            {view.leaderboard.length === 0 ? (
              <p className="mt-3 text-sm text-slate-600">
                No students yet — the leaderboard fills in as your cohort joins and practises.
              </p>
            ) : (
              <ol className="mt-3 space-y-2">
                {view.leaderboard.map((entry) => (
                  <li
                    key={entry.studentId}
                    className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm"
                  >
                    <span>
                      <strong className="text-tg-blue-deep">
                        #{entry.rank} {entry.name}
                      </strong>{" "}
                      <span className="text-slate-500">
                        · {entry.sessionsLast7Days} session
                        {entry.sessionsLast7Days === 1 ? "" : "s"} this week ·{" "}
                        {entry.currentStreak}-day streak
                      </span>
                    </span>
                    <span className="font-bold">
                      {entry.projectedLatest !== null
                        ? `${entry.projectedLatest}/400 projected`
                        : "No mock yet"}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="card mt-6">
            <h2 className="section-title">Students</h2>
            {view.members.length === 0 ? (
              <p className="mt-3 text-sm text-slate-600">
                No students yet. Add one by email below, or share your join code — students
                enter it at /centre/join.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {view.members.map((m) => (
                  <li
                    key={m.studentId}
                    className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm"
                  >
                    <span>
                      <strong className="text-tg-blue-deep">{m.name}</strong>{" "}
                      <span className="text-slate-500">
                        ·{" "}
                        {m.seatActive && m.seatEndsAt
                          ? `Seat active until ${new Date(m.seatEndsAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`
                          : "No seat"}{" "}
                        · {m.sessionsLast7Days} session{m.sessionsLast7Days === 1 ? "" : "s"}{" "}
                        this week · {m.currentStreak}-day streak
                        {m.lastActiveAt
                          ? ` · last active ${new Date(m.lastActiveAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`
                          : " · no sessions yet"}
                      </span>
                    </span>
                    <span className="font-bold">
                      {m.projectedLatest !== null
                        ? `${m.projectedLatest}/400 projected${
                            m.projectedDelta !== null
                              ? ` (${m.projectedDelta >= 0 ? "+" : ""}${m.projectedDelta})`
                              : ""
                          }`
                        : "No mock yet"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-4 text-sm text-slate-600">
              Summaries only: you never see a student&rsquo;s answers, email or password.
            </p>
          </div>

          <div className="card mt-6">
            <h2 className="section-title">Centre seats</h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              <strong className="text-tg-blue-deep">
                {formatNaira(CENTRE_SEAT_PRICE_NGN)} per student for 3 months
              </strong>{" "}
              (minimum {CENTRE_SEAT_MIN_STUDENTS} students, in multiples of 10) — every seat gives that student
              full access on any phone for 3 months: JAMB mocks, WAEC/GCE papers, offline
              packs and progress tracking here. A student consumes one seat when they join
              with your join code.
            </p>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Seats bought</dt>
                <dd className="font-bold">{view.seats.total}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Seats in use</dt>
                <dd className="font-bold">{view.seats.used}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Seats available</dt>
                <dd className="font-bold">{view.seats.available}</dd>
              </div>
            </dl>
            <CentreSeatBuy centreId={view.centreId} />
            <CentreSeatLock centreId={view.centreId} initialLocked={view.seatsLocked} />
          </div>

          <CentrePanel
            centreId={view.centreId}
            members={view.members.map((m) => ({ studentId: m.studentId, name: m.name }))}
          />
        </>
      )}
    </div>
  );
}
