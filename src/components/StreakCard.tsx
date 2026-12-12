import type { Streak } from "@/lib/streak";

/**
 * Streak-with-mercy card (Phase 2, §2.7). Presentational only: the
 * rules live in src/lib/streak.ts. No shaming copy — a freeze is a
 * mercy feature for NEPA/shared-phone days, said plainly.
 */
export default function StreakCard({ streak }: { streak: Streak }) {
  return (
    <div className="card mt-6">
      <h2 className="section-title">Your streak</h2>
      {streak.status === "none" ? (
        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          No streak yet. Any real session counts — a drill, mistake cards, a mock or a WAEC
          paper. Practise on 4 days in a week and you earn a streak freeze for a hard day.
        </p>
      ) : (
        <>
          <p className="mt-3 text-3xl font-extrabold text-tg-blue-deep">
            {streak.current} {streak.current === 1 ? "day" : "days"}
            <span className="ml-2 align-middle text-sm font-semibold text-slate-600">
              {streak.status === "active-today"
                ? "— done for today. Well done."
                : streak.status === "at-risk"
                  ? "— one session today keeps it alive."
                  : "— start again today; any real session counts."}
            </span>
          </p>
          <ul className="mt-3 space-y-1 text-sm text-slate-600">
            <li>
              Streak freezes banked: <strong>{streak.freezeBank}</strong>
              {streak.freezeBank > 0
                ? " — a missed day (NEPA, travel, shared phone) will use one instead of breaking your streak."
                : "."}
            </li>
            {streak.activeDaysToNextFreeze > 0 && (
              <li>
                {streak.activeDaysThisWeek} active{" "}
                {streak.activeDaysThisWeek === 1 ? "day" : "days"} this week —{" "}
                {streak.activeDaysToNextFreeze} more earns a freeze.
              </li>
            )}
            {streak.longest > streak.current && <li>Longest streak: {streak.longest} days.</li>}
          </ul>
        </>
      )}
    </div>
  );
}
