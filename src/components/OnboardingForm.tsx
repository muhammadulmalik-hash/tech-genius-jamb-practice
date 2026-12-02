"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  findCourse,
  MIN_SCORE_GUIDE,
  splitAvailableSubjects,
  subjectDisplayName,
  type CourseEntry,
} from "@/lib/courses";
import { SUBJECTS } from "@/lib/jamb";

/**
 * Onboarding: the student picks their aspiring course, sees the
 * minimum score to beat for it, the compulsory O-level subjects and
 * the JAMB combination, and the platform auto-selects the JAMB
 * subjects to practise. When the course is not in the table, the
 * flow says so plainly and the student picks subjects manually
 * instead.
 */
export default function OnboardingForm({
  courses,
  current,
}: {
  courses: CourseEntry[];
  current: { course: string | null; jambSubjects: string[] };
}) {
  const router = useRouter();
  const [courseText, setCourseText] = useState(current.course ?? "");
  const [picked, setPicked] = useState<string[]>(() => {
    const saved = current.jambSubjects.filter((s) => s !== "english");
    if (saved.length !== 3) return [];
    const entry = current.course ? findCourse(courses, current.course) : undefined;
    if (!entry) return saved;
    const auto = splitAvailableSubjects(entry.jambSubjects).available.filter(
      (s) => s !== "english",
    );
    return saved.filter((s) => !auto.includes(s));
  });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const courseEntry = useMemo(
    () => (courseText.trim() ? findCourse(courses, courseText) : undefined),
    [courses, courseText],
  );
  const split = useMemo(
    () => (courseEntry ? splitAvailableSubjects(courseEntry.jambSubjects) : null),
    [courseEntry],
  );

  // The subjects this student will practise: the course's JAMB
  // combination where it exists (with manual replacements for any
  // subject with no question bank yet), or the manual pick.
  const autoSubjects = split ? split.available.filter((s) => s !== "english") : [];
  const missingCount = split ? 3 - autoSubjects.length : 0;
  const effectivePicked = courseEntry ? [...autoSubjects, ...picked.slice(0, missingCount)] : picked;
  const ready = effectivePicked.length === 3 && new Set(effectivePicked).size === 3;
  const chosenForSave = ["english", ...effectivePicked];

  function toggleManual(slug: string) {
    setPicked((prev) =>
      prev.includes(slug)
        ? prev.filter((s) => s !== slug)
        : prev.length >= 3
          ? prev
          : [...prev, slug],
    );
  }

  function toggleReplacement(slug: string) {
    setPicked((prev) =>
      prev.includes(slug)
        ? prev.filter((s) => s !== slug)
        : prev.length >= missingCount
          ? prev
          : [...prev, slug],
    );
  }

  async function save() {
    setError("");
    setSaving(true);
    try {
      const res = await fetch("/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ course: courseText.trim(), jambSubjects: chosenForSave }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not save your choices.");
        return;
      }
      router.push("/subscribe");
      router.refresh();
    } catch {
      setError("Could not save your choices — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  const replacementChoices = SUBJECTS.filter(
    (s) => s.slug !== "english" && !autoSubjects.includes(s.slug),
  );

  const subjectButton = (s: { slug: string; name: string }, on: boolean, toggle: () => void) => (
    <button
      key={s.slug}
      type="button"
      onClick={toggle}
      aria-pressed={on}
      className={`rounded-xl border px-4 py-2.5 text-left text-sm font-bold transition-colors ${
        on
          ? "border-tg-blue bg-tg-mist text-tg-blue-deep shadow-[inset_0_0_0_1px_var(--tg-blue)]"
          : "border-slate-300 bg-white text-slate-700 hover:border-tg-blue"
      }`}
    >
      {s.name}
    </button>
  );

  return (
    <div>
      <div className="card mt-6">
        <p className="text-sm text-slate-600">
          Tell us the course you want to study. We will show you the score to beat for it and set
          up the JAMB subjects you should practise.
        </p>

        <label className="field-label mt-4">
          Aspiring course
          <input
            type="text"
            value={courseText}
            onChange={(e) => {
              setCourseText(e.target.value);
              setPicked([]);
            }}
            list="course-list"
            placeholder="Start typing your course…"
            autoComplete="off"
            className="field"
          />
          <datalist id="course-list">
            {courses.map((c) => (
              <option key={c.course} value={c.course} />
            ))}
          </datalist>
        </label>
        <p className="mt-1 text-xs text-slate-500">{courses.length} courses listed.</p>
      </div>

      {courseEntry && (
        <div className="card mt-4">
          <p className="eyebrow">Your course</p>
          <h2 className="section-title mt-1">{courseEntry.course}</h2>

          <div className="mt-4 rounded-xl bg-tg-mist px-4 py-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Minimum score to beat
            </p>
            <p className="mt-1 text-2xl font-extrabold text-tg-blue-deep">
              {courseEntry.minScore}{" "}
              <span className="text-base font-bold text-slate-500">out of 400</span>
            </p>
            <p className="mt-1 text-xs text-slate-600">
              {MIN_SCORE_GUIDE} ({courseEntry.minScoreYear} admission year
              {courseEntry.minScoreBasis > 0
                ? `, drawn from ${courseEntry.minScoreBasis} published cut-off${courseEntry.minScoreBasis === 1 ? "" : "s"}`
                : ""}
              ).
            </p>
          </div>

          <div className="mt-4 rounded-xl bg-tg-mist px-4 py-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Compulsory O-level subjects
            </p>
            <p className="mt-1 text-sm font-semibold text-tg-blue-deep">
              {courseEntry.olevel.join(", ")}
            </p>
          </div>

          {courseEntry.note && <p className="alert alert-warn mt-4">{courseEntry.note}</p>}

          <h3 className="mt-4 text-sm font-bold text-tg-blue-deep">
            Your JAMB subjects for this course
          </h3>
          <ul className="mt-2 space-y-1.5 text-sm">
            {courseEntry.jambSubjects.map((slug) => {
              const available = split?.available.includes(slug);
              return (
                <li key={slug} className="flex items-baseline justify-between gap-3">
                  <span className="font-semibold text-slate-700">{subjectDisplayName(slug)}</span>
                  {available ? (
                    <span className="badge badge-ok">
                      <span className="badge-dot" /> Ready to practise
                    </span>
                  ) : (
                    <span className="badge badge-off">
                      <span className="badge-dot" /> Not available yet
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          {split && split.unavailable.length > 0 && (
            <p className="mt-2 text-xs text-slate-500">
              {split.unavailable.length} subject
              {split.unavailable.length === 1 ? "" : "s"} in this combination{" "}
              {split.unavailable.length === 1 ? "has" : "have"} no practice questions yet — pick a
              replacement below.
            </p>
          )}
          {missingCount > 0 && (
            <div className="mt-3">
              <p className="text-sm font-semibold text-slate-700">
                Pick {missingCount} replacement subject{missingCount === 1 ? "" : "s"}:
              </p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {replacementChoices.map((s) =>
                  subjectButton(s, picked.includes(s.slug), () => toggleReplacement(s.slug)),
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {!courseEntry && (
        <div className="card mt-4">
          {courseText.trim() ? (
            <p className="alert alert-warn">
              {courseText.trim()} is not in our list of {courses.length} courses yet. Pick your
              JAMB subjects manually instead.
            </p>
          ) : (
            <p className="text-sm text-slate-600">
              Or pick your JAMB subjects manually — English is compulsory, plus any 3 others.
            </p>
          )}
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {SUBJECTS.filter((s) => s.slug !== "english").map((s) =>
              subjectButton(s, picked.includes(s.slug), () => toggleManual(s.slug)),
            )}
          </div>
        </div>
      )}

      {error && (
        <p className="alert alert-error mt-4" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={() => void save()}
        disabled={!ready || saving}
        className="btn btn-primary mt-4"
      >
        {saving
          ? "Saving…"
          : ready
            ? "Save and continue to subscription"
            : "Pick 3 subjects to continue"}
      </button>
    </div>
  );
}
