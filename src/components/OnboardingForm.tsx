"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  courseSubjectSlots,
  findCourse,
  subjectDisplayName,
  validateChosenSubjects,
  type CourseEntry,
  type CourseSubjectSlot,
} from "@/lib/courses";
import { SUBJECTS } from "@/lib/jamb";

/**
 * Onboarding: the student picks their aspiring course, sees the
 * compulsory O-level subjects and the JAMB combination, and the
 * platform auto-selects the JAMB subjects to practise.
 *
 * English is compulsory and fixed. Each other subject is a slot:
 * the brochure-standard subject is pre-selected, and where JAMB
 * accepts alternatives for that slot the student chooses one of
 * them (radio buttons, labelled as the JAMB-accepted options for
 * the course). A slot whose standard subject has no question bank
 * yet offers its listed alternatives instead; a slot with no banked
 * alternative at all is filled by picking any banked subject.
 * When the course is not in the table, the flow says so plainly
 * and the student picks subjects manually instead.
 */

function initialChoices(
  current: { course: string | null; jambSubjects: string[] },
  courses: CourseEntry[],
): {
  slotChoices: Record<string, string>;
  freePicked: string[];
  manualPicked: string[];
} {
  const entry = current.course ? findCourse(courses, current.course) : undefined;
  const saved = current.jambSubjects.filter((s) => s !== "english");
  if (!entry) {
    return { slotChoices: {}, freePicked: [], manualPicked: saved.length === 3 ? saved : [] };
  }
  const slots = courseSubjectSlots(entry);
  const slotChoices: Record<string, string> = {};
  const used = new Set<string>();
  // Restore a saved alternative choice for each slot that has one.
  for (const slot of slots) {
    if (slot.options.length === 0) continue;
    const savedForSlot = saved.find((s) => slot.options.includes(s) && !used.has(s));
    if (savedForSlot) {
      slotChoices[slot.defaultSlug] = savedForSlot;
      used.add(savedForSlot);
    }
  }
  // Free slots take the remaining saved subjects, in order.
  const freeCount = slots.filter((s) => s.free).length;
  const freePicked = saved.filter((s) => !used.has(s)).slice(0, freeCount);
  return { slotChoices, freePicked, manualPicked: [] };
}

export default function OnboardingForm({
  courses,
  current,
}: {
  courses: CourseEntry[];
  current: { course: string | null; jambSubjects: string[] };
}) {
  const router = useRouter();
  const [courseText, setCourseText] = useState(current.course ?? "");
  const [initial] = useState(() => initialChoices(current, courses));
  const [slotChoices, setSlotChoices] = useState<Record<string, string>>(initial.slotChoices);
  const [freePicked, setFreePicked] = useState<string[]>(initial.freePicked);
  const [manualPicked, setManualPicked] = useState<string[]>(initial.manualPicked);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const courseEntry = useMemo(
    () => (courseText.trim() ? findCourse(courses, courseText) : undefined),
    [courses, courseText],
  );
  const slots = useMemo(
    () => (courseEntry ? courseSubjectSlots(courseEntry) : []),
    [courseEntry],
  );

  // The subjects this student will practise, in slot order: each
  // slot's chosen subject (the standard, or the alternative the
  // student picked), with free slots filled by the replacement
  // picks. Without a course, the manual pick.
  const freeSlots = slots.filter((s) => s.free);
  let freeIdx = 0;
  const effectivePicked: string[] = [];
  for (const slot of slots) {
    if (slot.free) {
      const pick = freePicked[freeIdx];
      freeIdx += 1;
      if (pick) effectivePicked.push(pick);
    } else {
      const choice = slotChoices[slot.defaultSlug] ?? slot.options[0];
      if (choice) effectivePicked.push(choice);
    }
  }
  const picked = courseEntry ? effectivePicked : manualPicked;
  const ready = picked.length === 3 && new Set(picked).size === 3;
  const chosenForSave = ["english", ...picked];

  function resetChoices() {
    setSlotChoices({});
    setFreePicked([]);
    setManualPicked([]);
  }

  function toggleManual(slug: string) {
    setManualPicked((prev) =>
      prev.includes(slug)
        ? prev.filter((s) => s !== slug)
        : prev.length >= 3
          ? prev
          : [...prev, slug],
    );
  }

  function toggleFree(slug: string) {
    setFreePicked((prev) =>
      prev.includes(slug)
        ? prev.filter((s) => s !== slug)
        : prev.length >= freeSlots.length
          ? prev
          : [...prev, slug],
    );
  }

  async function save() {
    setError("");
    const problem = validateChosenSubjects(courseEntry, chosenForSave);
    if (problem) {
      setError(problem);
      return;
    }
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
      router.push("/mock");
      router.refresh();
    } catch {
      setError("Could not save your choices — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  const freeChoices = SUBJECTS.filter(
    (s) => s.slug !== "english" && !effectivePicked.includes(s.slug),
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

  const slotBlock = (slot: CourseSubjectSlot) => {
    const choice = slotChoices[slot.defaultSlug] ?? slot.options[0];
    if (slot.free) {
      return (
        <li key={slot.defaultSlug} className="flex items-baseline justify-between gap-3">
          <span className="font-semibold text-slate-700">{subjectDisplayName(slot.defaultSlug)}</span>
          <span className="badge badge-off">
            <span className="badge-dot" /> Not available yet
          </span>
        </li>
      );
    }
    if (!slot.hasChoice) {
      return (
        <li key={slot.defaultSlug} className="flex items-baseline justify-between gap-3">
          <span className="font-semibold text-slate-700">{subjectDisplayName(slot.options[0])}</span>
          <span className="badge badge-ok">
            <span className="badge-dot" /> Ready to practise
          </span>
        </li>
      );
    }
    const defaultIsBanked = slot.options[0] === slot.defaultSlug;
    return (
      <li key={slot.defaultSlug}>
        <fieldset>
          <legend className="text-sm font-bold text-tg-blue-deep">
            {defaultIsBanked
              ? `Choose one — JAMB accepts these for ${courseEntry?.course ?? "this course"}`
              : `${subjectDisplayName(slot.defaultSlug)} is not available to practise yet — choose one of the JAMB-accepted alternatives`}
          </legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {slot.options.map((slug) => {
              const on = choice === slug;
              const isDefault = slug === slot.defaultSlug;
              return (
                <label
                  key={slug}
                  className={`flex cursor-pointer items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold transition-colors ${
                    on
                      ? "border-tg-blue bg-tg-mist text-tg-blue-deep shadow-[inset_0_0_0_1px_var(--tg-blue)]"
                      : "border-slate-300 bg-white text-slate-700 hover:border-tg-blue"
                  }`}
                >
                  <input
                    type="radio"
                    name={`slot-${slot.defaultSlug}`}
                    checked={on}
                    onChange={() =>
                      setSlotChoices((prev) => ({ ...prev, [slot.defaultSlug]: slug }))
                    }
                    className="accent-[var(--tg-blue)]"
                  />
                  <span>
                    {subjectDisplayName(slug)}
                    {isDefault && (
                      <span className="ml-1 text-xs font-semibold text-slate-500">
                        (standard for this course)
                      </span>
                    )}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      </li>
    );
  };

  return (
    <div>
      <div className="card mt-6">
        <p className="text-sm text-slate-600">
          Tell us the course you want to study. We will set up the JAMB subjects you should
          practise.
        </p>

        <label className="field-label mt-4">
          Aspiring course
          <input
            type="text"
            value={courseText}
            onChange={(e) => {
              setCourseText(e.target.value);
              resetChoices();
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
              Compulsory O-level subjects
            </p>
            <p className="mt-1 text-sm font-semibold text-tg-blue-deep">
              {courseEntry.olevel.join(", ")}
            </p>
          </div>

          <h3 className="mt-4 text-sm font-bold text-tg-blue-deep">
            Your JAMB subjects for this course
          </h3>
          <ul className="mt-2 space-y-3 text-sm">
            <li className="flex items-baseline justify-between gap-3">
              <span className="font-semibold text-slate-700">Use of English</span>
              <span className="badge badge-ok">
                <span className="badge-dot" /> Compulsory
              </span>
            </li>
            {slots.map(slotBlock)}
          </ul>
          {freeSlots.length > 0 && (
            <div className="mt-3">
              <p className="text-sm font-semibold text-slate-700">
                {freeSlots.length} subject{freeSlots.length === 1 ? "" : "s"} in this combination{" "}
                {freeSlots.length === 1 ? "has" : "have"} no practice questions yet and no
                JAMB-accepted alternative to offer — pick a replacement below.
              </p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {freeChoices.map((s) =>
                  subjectButton(s, freePicked.includes(s.slug), () => toggleFree(s.slug)),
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
              Or pick your JAMB subjects manually — Use of English is compulsory, plus any 3 others.
            </p>
          )}
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {SUBJECTS.filter((s) => s.slug !== "english").map((s) =>
              subjectButton(s, manualPicked.includes(s.slug), () => toggleManual(s.slug)),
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
            ? "Save and start practising"
            : "Pick 3 subjects to continue"}
      </button>
    </div>
  );
}
