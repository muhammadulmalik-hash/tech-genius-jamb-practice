/**
 * The course table: one row per JAMB course — its standard JAMB
 * subject combination and the typical compulsory O-level subjects.
 *
 * PURE MODULE — no file-system access, safe to import from client
 * components (the onboarding form uses the lookups). The file
 * loading lives in ./courses.server.ts.
 *
 * The data lives as ONE file, data/courses.json, derived from the
 * archived university requirements data (see
 * research/requirements-archive/ and scripts/derive-courses.py) —
 * the complete union of courses across all Nigerian universities
 * (federal, state and private; 7,308 entries across 317
 * universities):
 *
 *   [{"course":"Medicine and Surgery",
 *     "jambSubjects":["english","biology","chemistry","physics"],
 *     "olevel":["English Language","Mathematics","Biology","Chemistry","Physics"]}]
 *
 * `jambSubjects` uses slugs: english, mathematics, physics,
 * chemistry, biology, economics, government, literature, geography,
 * principles-of-accounts, statistics, agricultural-science, arabic,
 * art, commerce, computer-studies, crs, french, hausa, history,
 * home-economics, igbo, islamic-studies, music,
 * physical-and-health-education, yoruba for the 26 subjects with a
 * question bank; other subjects use a lowercase slug (e.g.
 * "german", "portuguese", "sociology"). A combination
 * subject with no question bank yet is shown honestly as not yet
 * available — the student picks a replacement.
 *
 * `alternatives` records the JAMB-accepted alternatives for the
 * variable subject slot(s), keyed by the default subject in that
 * slot: `{"principles-of-accounts": ["government", "geography"]}`
 * means the Principles of Accounts slot may instead be Government
 * or Geography. Only subjects with a question bank are ever listed.
 *
 * `variants` lists genuinely different subject combinations some
 * universities use for the same course (with their counts).
 */

import { SUBJECTS } from "./jamb";

export interface CourseVariant {
  jambSubjects: string[];
  /** How many archived university listings use this combination. */
  listings: number;
}

export interface CourseEntry {
  course: string;
  /** The standard JAMB combination: English + 3 others, in order. */
  jambSubjects: string[];
  /** The typical compulsory O-level subjects for the course. */
  olevel: string[];
  /** JAMB-accepted alternatives for the variable subject slot(s),
   * keyed by the default subject in that slot. Only subjects with a
   * question bank are ever listed. */
  alternatives?: Record<string, string[]>;
  /** Genuinely different combinations some universities use. */
  variants?: CourseVariant[];
}

/** Display names for JAMB subjects with no question bank yet. */
const OTHER_SUBJECT_NAMES: Record<string, string> = {
  german: "German",
  portuguese: "Portuguese",
  sociology: "Sociology",
};

/** Human name for any JAMB subject slug in a combination. */
export function subjectDisplayName(slug: string): string {
  const banked = SUBJECTS.find((s) => s.slug === slug);
  if (banked) return banked.name;
  if (OTHER_SUBJECT_NAMES[slug]) return OTHER_SUBJECT_NAMES[slug];
  return slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Validate one entry. Throws with a plain message. */
export function validateCourseEntry(entry: unknown, where: string): CourseEntry {
  if (!entry || typeof entry !== "object") throw new Error(`${where}: not an object.`);
  const e = entry as Record<string, unknown>;
  const str = (v: unknown) => typeof v === "string" && v.trim().length > 0;
  if (!str(e.course)) throw new Error(`${where}: missing course.`);
  if (
    !Array.isArray(e.jambSubjects) ||
    e.jambSubjects.length !== 4 ||
    e.jambSubjects.some((s) => !str(s)) ||
    new Set(e.jambSubjects).size !== 4 ||
    e.jambSubjects[0] !== "english"
  ) {
    throw new Error(`${where}: jambSubjects must be English plus 3 different subjects.`);
  }
  if (!Array.isArray(e.olevel) || e.olevel.length === 0 || e.olevel.some((s) => !str(s))) {
    throw new Error(`${where}: olevel must be a non-empty list of subject names.`);
  }
  let alternatives: Record<string, string[]> | undefined;
  if (e.alternatives !== undefined) {
    if (
      !e.alternatives ||
      typeof e.alternatives !== "object" ||
      Array.isArray(e.alternatives) ||
      Object.entries(e.alternatives as Record<string, unknown>).some(([slot, alts]) => {
        // The slot must be one of this course's non-English subjects.
        if (!str(slot) || slot === "english" || !(e.jambSubjects as string[]).includes(slot)) {
          return true;
        }
        if (!Array.isArray(alts) || alts.length === 0) return true;
        return (alts as unknown[]).some(
          (a) =>
            !str(a) ||
            // Only subjects with a question bank are ever offered.
            !hasQuestionBank(a as string) ||
            // An alternative must differ from its own slot and from
            // every other slot's subject — a subject cannot be
            // picked twice.
            (e.jambSubjects as string[]).includes(a as string),
        );
      })
    ) {
      throw new Error(
        `${where}: alternatives must list, per non-English subject slot, banked subjects that are not part of the combination.`,
      );
    }
    alternatives = e.alternatives as Record<string, string[]>;
  }
  let variants: CourseVariant[] | undefined;
  if (e.variants !== undefined) {
    if (
      !Array.isArray(e.variants) ||
      e.variants.some(
        (v) =>
          !v ||
          typeof v !== "object" ||
          !Array.isArray((v as CourseVariant).jambSubjects) ||
          (v as CourseVariant).jambSubjects.length !== 4 ||
          (v as CourseVariant).jambSubjects.some((s) => !str(s)) ||
          typeof (v as CourseVariant).listings !== "number" ||
          (v as CourseVariant).listings < 1,
      )
    ) {
      throw new Error(`${where}: variants must list 4-subject combinations with a count.`);
    }
    variants = e.variants as CourseVariant[];
  }
  return {
    course: e.course as string,
    jambSubjects: e.jambSubjects as string[],
    olevel: e.olevel as string[],
    ...(alternatives ? { alternatives } : {}),
    ...(variants ? { variants } : {}),
  };
}

/** Validate the whole file: a JSON array of course entries, no duplicate names. */
export function validateCoursesFile(parsed: unknown): CourseEntry[] {
  if (!Array.isArray(parsed)) throw new Error("courses.json: must be a JSON array.");
  const entries = parsed.map((entry, i) => validateCourseEntry(entry, `courses.json entry ${i}`));
  const seen = new Set<string>();
  for (const entry of entries) {
    const key = entry.course.trim().toLowerCase();
    if (seen.has(key)) throw new Error(`courses.json: duplicate course ${entry.course}.`);
    seen.add(key);
  }
  return entries;
}

/** Course names, in file order (the file is sorted by course name). */
export function listCourses(courses: CourseEntry[]): string[] {
  return courses.map((c) => c.course);
}

/** The entry for one course — exact match first, then case-insensitive. */
export function findCourse(courses: CourseEntry[], course: string): CourseEntry | undefined {
  const exact = courses.find((c) => c.course === course);
  if (exact) return exact;
  const wanted = course.trim().toLowerCase();
  return courses.find((c) => c.course.toLowerCase() === wanted);
}

/** True when a JAMB subject slug has a question bank to practise with. */
export function hasQuestionBank(slug: string): boolean {
  return SUBJECTS.some((s) => s.slug === slug);
}

/**
 * Split a course's JAMB combination into the subjects the student
 * can practise now and the ones with no question bank yet — shown
 * honestly, never silently dropped.
 */
export function splitAvailableSubjects(jambSubjects: string[]): {
  available: string[];
  unavailable: string[];
} {
  const available: string[] = [];
  const unavailable: string[] = [];
  for (const slug of jambSubjects) {
    (hasQuestionBank(slug) ? available : unavailable).push(slug);
  }
  return { available, unavailable };
}

/** One non-English subject slot of a course's JAMB combination. */
export interface CourseSubjectSlot {
  /** The brochure-standard subject for this slot. */
  defaultSlug: string;
  /**
   * Banked subjects the student may choose for this slot: the
   * default first (when it has a question bank), then the listed
   * alternatives. Empty when the default has no bank and no
   * alternative is banked — the student then picks any banked
   * subject for this slot (a "free" slot).
   */
  options: string[];
  /** True when the slot offers a real choice (more than one option). */
  hasChoice: boolean;
  /** True when the slot has no banked option at all. */
  free: boolean;
}

/**
 * The three non-English slots of a course's combination, in order.
 * English is compulsory and fixed — it is not a slot.
 */
export function courseSubjectSlots(entry: CourseEntry): CourseSubjectSlot[] {
  return entry.jambSubjects
    .filter((slug) => slug !== "english")
    .map((defaultSlug) => {
      const alts = entry.alternatives?.[defaultSlug] ?? [];
      const options = [
        ...(hasQuestionBank(defaultSlug) ? [defaultSlug] : []),
        ...alts.filter((s) => hasQuestionBank(s) && s !== defaultSlug),
      ];
      const unique = [...new Set(options)];
      return {
        defaultSlug,
        options: unique,
        hasChoice: unique.length > 1,
        free: unique.length === 0,
      };
    });
}

/**
 * Validate a student's final subject selection for a course.
 * Returns an error message, or null when the selection is valid.
 *
 * English + exactly 3 other subjects, each with a question bank,
 * and each non-English subject must belong to its slot: the slot's
 * default, or one of the slot's listed alternatives. A free slot
 * (default with no bank and no banked alternative) accepts any
 * banked subject not used by another slot. A course outside the
 * table accepts any 3 banked subjects besides English.
 */
export function validateChosenSubjects(
  entry: CourseEntry | undefined,
  chosen: string[],
): string | null {
  if (!Array.isArray(chosen) || chosen.length !== 4) {
    return "Pick English plus 3 other subjects.";
  }
  if (new Set(chosen).size !== 4) {
    return "Pick 4 different subjects.";
  }
  if (!chosen.includes("english")) {
    return "English is compulsory — it must be one of your subjects.";
  }
  const others = chosen.filter((s) => s !== "english");
  for (const slug of others) {
    if (!hasQuestionBank(slug)) {
      return "Choose subjects from the ones available to practise.";
    }
  }
  if (!entry) return null;
  const slots = courseSubjectSlots(entry);
  // Each slot must be satisfied by a different chosen subject.
  // Three slots, so a small backtracking match is enough.
  const used = new Set<string>();
  const match = (i: number): boolean => {
    if (i >= slots.length) return used.size === others.length;
    const slot = slots[i];
    // A free slot takes any remaining chosen subject.
    const candidates = slot.options.length > 0 ? slot.options : others;
    for (const slug of candidates) {
      if (others.includes(slug) && !used.has(slug)) {
        used.add(slug);
        if (match(i + 1)) return true;
        used.delete(slug);
      }
    }
    return false;
  };
  if (!match(0)) {
    return "Choose one of the JAMB-accepted options shown for each subject.";
  }
  return null;
}

/**
 * Suggestions for the aspiring-course field while the student
 * types: courses starting with the typed text first, then courses
 * where a later word starts with it, then courses merely
 * containing it — alphabetical inside each group, case-insensitive.
 * An empty query suggests nothing, and so does a query that is
 * already exactly a listed course (the student has picked it).
 * Free text is still allowed: no match never blocks saving.
 */
export function suggestCourses(
  courses: CourseEntry[],
  query: string,
  limit = 10,
): CourseEntry[] {
  const wanted = query.trim().replace(/\s+/g, " ").toLowerCase();
  if (!wanted) return [];
  if (courses.some((c) => c.course.toLowerCase() === wanted)) return [];
  const starts: CourseEntry[] = [];
  const wordStarts: CourseEntry[] = [];
  const contains: CourseEntry[] = [];
  for (const entry of courses) {
    const name = entry.course.toLowerCase();
    if (name.startsWith(wanted)) starts.push(entry);
    else if (name.split(/[\s(/-]+/).some((word) => word.startsWith(wanted)))
      wordStarts.push(entry);
    else if (name.includes(wanted)) contains.push(entry);
  }
  const byName = (a: CourseEntry, b: CourseEntry) => a.course.localeCompare(b.course);
  return [...starts.sort(byName), ...wordStarts.sort(byName), ...contains.sort(byName)].slice(
    0,
    limit,
  );
}
