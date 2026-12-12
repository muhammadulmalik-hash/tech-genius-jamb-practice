import Link from "next/link";
import type { ScoreForecast } from "@/lib/forecast";
import { MIN_ANSWERS_PER_SUBJECT } from "@/lib/forecast";

/**
 * Score Forecaster panel (strategy §2.10). Presentational: the
 * maths and every honesty rule live in src/lib/forecast.ts; this
 * component's job is to say the number the way it deserves —
 * a likely range rounded to the nearest 5, the confidence
 * labelled, and the caveat in plain sight. In the
 * insufficient-data state there is no number at all, only what
 * each subject still needs.
 */
export default function ForecastPanel({
  forecast,
  subjectNames,
}: {
  forecast: ScoreForecast;
  subjectNames: Record<string, string>;
}) {
  const name = (slug: string) => subjectNames[slug] ?? slug;

  return (
    <div className="space-y-6">
      <section className="card" aria-label="Projected UTME score">
        {forecast.status === "ready" ? (
          <>
            <p className="text-sm font-bold text-slate-500">
              If you sat UTME today, based on your practice so far
            </p>
            <p className="mt-2 text-5xl font-extrabold text-tg-blue-deep">
              about {forecast.projected}
              <span className="text-2xl font-bold text-slate-400"> / 400</span>
            </p>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Likely range <strong>{forecast.low}–{forecast.high}</strong> ·{" "}
              {forecast.confidence} confidence. This is an estimate from the questions
              you have answered in practice, rounded to the nearest 5 — not a promise.
              The real paper covers topics you may not have practised yet, under exam
              conditions.
            </p>
            {forecast.movement !== null ? (
              <p className="mt-2 text-sm font-bold text-slate-700">
                {forecast.movement > 0
                  ? `Up about ${forecast.movement} marks on a week ago. Keep going.`
                  : forecast.movement < 0
                    ? `Down about ${Math.abs(forecast.movement)} marks on a week ago — recent practice is finding your gaps, which is how they get fixed.`
                    : "Holding steady against a week ago."}
              </p>
            ) : (
              <p className="mt-2 text-sm text-slate-500">
                Movement week to week will show here once you have more than a
                week of practice behind you.
              </p>
            )}
          </>
        ) : (
          <>
            <p className="text-sm font-bold text-slate-500">Your projected UTME score</p>
            <p className="mt-2 text-2xl font-extrabold text-tg-blue-deep">
              Not enough practice yet to project honestly
            </p>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              A projection from a handful of answers would be a guess dressed as a
              number, so we will not show one. Each of your four subjects needs at
              least {MIN_ANSWERS_PER_SUBJECT} different questions answered; here is
              where you stand:
            </p>
            <ul className="mt-3 space-y-1 text-sm text-slate-700">
              {forecast.subjects.map((s) => (
                <li key={s.subject}>
                  <strong>{name(s.subject)}:</strong> {s.answered} answered
                  {s.answersNeeded > 0
                    ? ` — ${s.answersNeeded} more needed`
                    : " — ready"}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="card" aria-label="Subject balance">
        <h2 className="section-title">Subject balance</h2>
        <ul className="mt-4 space-y-3">
          {forecast.subjects.map((s) => (
            <li key={s.subject}>
              <div className="flex items-baseline justify-between text-sm">
                <span className="font-bold text-slate-700">{name(s.subject)}</span>
                <span className="text-slate-500">
                  {s.projected !== null
                    ? `about ${s.projected} / 100 (likely ${s.low}–${s.high})`
                    : `${s.answered} answered — no projection yet`}
                </span>
              </div>
              <div
                className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-100"
                role="img"
                aria-label={
                  s.projected !== null
                    ? `${name(s.subject)} projected about ${s.projected} out of 100`
                    : `${name(s.subject)} not projected yet`
                }
              >
                <div
                  className="h-full rounded-full bg-tg-blue"
                  style={{ width: `${s.projected ?? 0}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
        {forecast.balance?.imbalanced ? (
          <p className="alert alert-warn mt-4">
            {name(forecast.balance.weakest)} is about {forecast.balance.gap} marks
            behind {name(forecast.balance.strongest)}. An hour there moves your total
            more than an hour anywhere else.
          </p>
        ) : forecast.balance ? (
          <p className="mt-4 text-sm text-slate-600">
            Your subjects are reasonably balanced — the gap between strongest and
            weakest is about {forecast.balance.gap} marks.
          </p>
        ) : null}
      </section>

      <section className="card" aria-label="Marks lost ledger">
        <h2 className="section-title">Where marks are leaking</h2>
        {forecast.marksLost.length === 0 ? (
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            Nothing here yet — answer some questions and the topics costing you
            marks will be listed here, biggest leak first.
          </p>
        ) : (
          <>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Across the questions you have practised, about{" "}
              <strong>{forecast.totalMarksLost} marks</strong> are currently being
              lost to wrong answers. These topics account for the most:
            </p>
            <ul className="mt-3 space-y-2">
              {forecast.marksLost.map((e) => (
                <li
                  key={`${e.subject}-${e.topic}`}
                  className="flex items-baseline justify-between gap-3 text-sm"
                >
                  <span className="text-slate-700">
                    <strong>{e.topic}</strong>{" "}
                    <span className="text-slate-500">
                      ({name(e.subject)} · {e.wrong} of {e.answered} wrong)
                    </span>
                  </span>
                  <span className="font-bold text-tg-blue-deep">
                    ~{e.marksLost} marks
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-sm text-slate-600">
              Your <Link href="/cards" className="font-bold text-tg-blue-deep underline">Mistake Cards</Link>{" "}
              drill exactly these questions until they stop costing you.
            </p>
          </>
        )}
      </section>
    </div>
  );
}
