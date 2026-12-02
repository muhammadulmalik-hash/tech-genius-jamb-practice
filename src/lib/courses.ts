/**
 * The course table: one row per JAMB course — its standard JAMB
 * subject combination and a GENERAL minimum score to beat.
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
 *     "olevel":["English Language","Mathematics","Biology","Chemistry","Physics"],
 *     "minScore":180,"minScoreYear":2026,"minScoreBasis":65}]
 *
 * `minScore` is the score to beat for the course: the 75th
 * percentile of the published cut-off marks for that course across
 * universities, rounded up to the nearest 10 and floored at the
 * JAMB national minimum for universities (150). It is a GENERAL
 * guide, never an official departmental cut-off — the site always
 * labels it as such, with its admission year. `minScoreBasis` says
 * how many published cut-offs the figure is drawn from; when it is
 * 0 the figure is the national minimum itself, and `note` says so
 * plainly. `variants` lists genuinely different subject
 * combinations some universities use for the same course (with
 * their counts); the largest is named in `note`.
 *
 * `jambSubjects` uses slugs: english, mathematics, physics,
 * chemistry, biology, economics, government, literature for the 8
 * launch subjects; other subjects use a lowercase slug (e.g.
 * "commerce", "agricultural-science", "crs"). A combination
 * subject with no question bank yet is shown honestly as not yet
 * available — the student picks a replacement.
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
  /**
   * The score to beat for the course (out of 400) — a GENERAL
   * guide, never an official departmental cut-off. See the module
   * header and MIN_SCORE_GUIDE.
   */
  minScore: number;
  /** Admission year the score is drawn from. */
  minScoreYear: number;
  /** How many published cut-offs the score is drawn from (0 = the
   * national minimum itself, no published cut-off found). */
  minScoreBasis: number;
  /** Genuinely different combinations some universities use. */
  variants?: CourseVariant[];
  /** Plainly-worded caveats: thin basis, fallback, variant. */
  note?: string;
}

/** The label shown next to every minimum score, wherever it appears. */
export const MIN_SCORE_GUIDE =
  "General guide — the score to aim above. Real cut-offs vary by institution and year; this is not an official departmental cut-off.";

/** Display names for JAMB subjects with no question bank yet. */
const OTHER_SUBJECT_NAMES: Record<string, string> = {
  arabic: "Arabic",
  hausa: "Hausa",
  igbo: "Igbo",
  yoruba: "Yoruba",
  french: "French",
  german: "German",
  portuguese: "Portuguese",
  history: "History",
  geography: "Geography",
  commerce: "Commerce",
  accounting: "Accounting",
  crs: "Christian Religious Studies",
  "islamic-studies": "Islamic Studies",
  "islamic-religious-studies": "Islamic Religious Studies",
  "agricultural-science": "Agricultural Science",
  "fine-art": "Fine Art",
  music: "Music",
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
  if (
    typeof e.minScore !== "number" ||
    !Number.isInteger(e.minScore) ||
    e.minScore < 100 ||
    e.minScore > 400
  ) {
    throw new Error(`${where}: minScore must be a whole number from 100 to 400.`);
  }
  if (
    typeof e.minScoreYear !== "number" ||
    !Number.isInteger(e.minScoreYear) ||
    e.minScoreYear < 2000 ||
    e.minScoreYear > 2100
  ) {
    throw new Error(`${where}: minScoreYear must be a year.`);
  }
  if (
    typeof e.minScoreBasis !== "number" ||
    !Number.isInteger(e.minScoreBasis) ||
    e.minScoreBasis < 0
  ) {
    throw new Error(`${where}: minScoreBasis must be a count of 0 or more.`);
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
  if (e.note !== undefined && typeof e.note !== "string") {
    throw new Error(`${where}: note must be text.`);
  }
  return {
    course: e.course as string,
    jambSubjects: e.jambSubjects as string[],
    olevel: e.olevel as string[],
    minScore: e.minScore as number,
    minScoreYear: e.minScoreYear as number,
    minScoreBasis: e.minScoreBasis as number,
    ...(variants ? { variants } : {}),
    ...(typeof e.note === "string" && e.note ? { note: e.note as string } : {}),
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
