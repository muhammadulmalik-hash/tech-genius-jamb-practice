import { findCourse, MIN_SCORE_GUIDE } from "@/lib/courses";
import { loadCourses } from "@/lib/courses.server";

/**
 * The student's target score for their course: the minimum score to
 * beat, shown on the account page and above mock and practice
 * sessions. Renders nothing when the student has no course yet, or
 * their course is not in the table.
 */
export default async function TargetScore({ course }: { course: string | null }) {
  if (!course) return null;
  const entry = findCourse(await loadCourses(), course);
  if (!entry) return null;
  return (
    <div className="card mt-6">
      <p className="eyebrow">Your target score</p>
      <p className="mt-1 text-2xl font-extrabold text-tg-blue-deep">
        Beat {entry.minScore}{" "}
        <span className="text-base font-bold text-slate-500">out of 400</span>
      </p>
      <p className="mt-1 text-sm text-slate-600">
        For {entry.course} — {MIN_SCORE_GUIDE}
      </p>
      <p className="mt-1 text-xs text-slate-500">
        {entry.minScoreYear} admission year
        {entry.minScoreBasis > 0
          ? ` · drawn from ${entry.minScoreBasis} published cut-off${entry.minScoreBasis === 1 ? "" : "s"}`
          : ""}
      </p>
      {entry.note && <p className="alert alert-warn mt-3">{entry.note}</p>}
    </div>
  );
}
