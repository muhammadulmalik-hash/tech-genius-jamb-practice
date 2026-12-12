import Link from "next/link";
import type { SubjectProgress, TopicProgress, TopicState } from "@/lib/syllabus";

/**
 * The syllabus mastery map for one subject: coverage and
 * readiness as two separate numbers, then one tile per topic —
 * green mastered, amber attempted, grey untouched. Progress is
 * earned from answered questions (see src/lib/syllabus); there
 * is nothing here to tick.
 *
 * Presentational only: the page loads the bank topics and the
 * student's attempts and hands the computed progress in.
 */

const STATE_STYLES: Record<TopicState, { tile: string; badge: string; label: string }> = {
  mastered: {
    tile: "border-green-300 bg-green-50",
    badge: "bg-green-100 text-green-800",
    label: "Mastered",
  },
  attempted: {
    tile: "border-amber-300 bg-amber-50",
    badge: "bg-amber-100 text-amber-900",
    label: "In progress",
  },
  untouched: {
    tile: "border-slate-200 bg-slate-50",
    badge: "bg-slate-200 text-slate-600",
    label: "Not started",
  },
};

function topicDetail(t: TopicProgress): string {
  if (t.state === "untouched") {
    return t.bankQuestions > 0
      ? `${t.bankQuestions} questions in the bank — none answered yet`
      : "None answered yet";
  }
  const pct = Math.round((t.accuracy ?? 0) * 100);
  const base = `${t.correct}/${t.answered} correct (${pct}%)`;
  if (t.state === "attempted" && t.answered < t.answersNeededForMastery) {
    const more = t.answersNeededForMastery - t.answered;
    return `${base} — answer ${more} more question${more === 1 ? "" : "s"} here at 70% or better to master it`;
  }
  if (t.state === "attempted") {
    return `${base} — reach 70% to master it`;
  }
  return base;
}

export default function SyllabusMap({
  subjectName,
  subjectSlug,
  progress,
}: {
  subjectName: string;
  subjectSlug: string;
  progress: SubjectProgress;
}) {
  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="card">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">
            Topic coverage
          </p>
          <p className="mt-1 text-3xl font-extrabold text-tg-blue-deep">
            {progress.coveragePct}%
          </p>
          <p className="mt-1 text-sm text-slate-600">
            {progress.attemptedTopics} of {progress.totalTopics} topics attempted
          </p>
          <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-amber-400"
              style={{ width: `${progress.coveragePct}%` }}
            />
          </div>
        </div>
        <div className="card">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">
            Exam readiness
          </p>
          <p className="mt-1 text-3xl font-extrabold text-tg-blue-deep">
            {progress.readinessPct}%
          </p>
          <p className="mt-1 text-sm text-slate-600">
            {progress.masteredTopics} of {progress.totalTopics} topics mastered
          </p>
          <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-green-500"
              style={{ width: `${progress.readinessPct}%` }}
            />
          </div>
        </div>
      </div>

      <p className="mt-4 text-sm leading-relaxed text-slate-600">
        Coverage is how much of {subjectName} you have touched. Readiness is how much of
        it you can actually do — a topic counts as mastered only when you have answered
        enough of its questions at 70% or better. Your most recent answer to each
        question is the one that counts.
        {progress.answeredQuestions > 0 && (
          <>
            {" "}
            So far in {subjectName}: {progress.correctQuestions}/
            {progress.answeredQuestions} correct (
            {Math.round((progress.accuracy ?? 0) * 100)}%).
          </>
        )}
      </p>

      {progress.answeredQuestions === 0 && (
        <div className="card mt-4">
          <p className="text-sm leading-relaxed text-slate-600">
            Nothing earned here yet — every topic is grey. Take a mock exam or practise{" "}
            {subjectName} and the topics you answer will start turning amber, then green
            as you master them.
          </p>
          <Link href={`/practice?subject=${subjectSlug}`} className="btn btn-primary mt-4">
            Practise {subjectName}
          </Link>
        </div>
      )}

      <ul className="mt-6 grid gap-3 sm:grid-cols-2">
        {progress.topics.map((t) => {
          const style = STATE_STYLES[t.state];
          return (
            <li key={t.topic} className={`rounded-2xl border px-4 py-3 ${style.tile}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-bold text-tg-blue-deep">{t.topic}</span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${style.badge}`}
                >
                  {style.label}
                </span>
              </div>
              <p className="mt-1 text-sm text-slate-600">{topicDetail(t)}</p>
              {t.fromPastSessionsOnly && (
                <p className="mt-1 text-xs text-slate-500">
                  From your past sessions — this topic name is no longer in the question
                  bank.
                </p>
              )}
            </li>
          );
        })}
      </ul>

      <div className="mt-6 flex flex-wrap gap-3">
        <Link href={`/practice?subject=${subjectSlug}`} className="btn btn-primary">
          Practise {subjectName}
        </Link>
        <Link href="/mock" className="btn btn-secondary">
          Take a mock exam
        </Link>
      </div>
    </div>
  );
}
