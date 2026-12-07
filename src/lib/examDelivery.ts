/**
 * Exam delivery — what the browser is allowed to hold while a
 * test is running.
 *
 * The problem this fixes: the mock and practice pages used to
 * assemble the full exam (180 stems for a mock, up to 280 for a
 * practice subject) and hand all of it to the browser at once
 * via toClientExam. The answers never left the server, but all
 * the stems did — a signed-in student with DevTools could read
 * the whole mock out of the page data, including the 170
 * questions a free-trial user may never answer.
 *
 * The fix, in this module and src/lib/examSession.ts:
 *
 * - The browser receives only an ExamShell: the test's mode,
 *   title, timing, and — per subject section — the question ids
 *   in exam order. Ids are not stems: an id names a question,
 *   it is not the question. Nothing else about the questions
 *   crosses to the browser at page load.
 * - Each question's stem (text, options, image) is fetched one
 *   at a time from GET /api/exam-questions, by its index into
 *   the pinned exam — only the question the student is looking
 *   at, only when they look at it. At any moment the browser
 *   holds the stems the student has actually opened, never the
 *   whole exam.
 * - The shell is built from the assembled exam the pages
 *   already produce (see shellFromAssembledExam) — the assembly
 *   itself, with its batch rotation, group cycling and shuffle,
 *   is untouched. The shell records the order the assembly
 *   produced; it never re-derives or re-shuffles it.
 *
 * Isomorphic: this module reads no files and touches no
 * database, so the exam room (a browser component) can import
 * the shell shape and its checks directly.
 */

import { practiceSubjectBySlug, type AssembledExam, type ClientExam, type SubjectSlug } from "./jamb";

/** One subject's slice of a shell: the subject and its
 * question ids, in exam order. No stems, no options. */
export interface ExamShellSection {
  subject: SubjectSlug;
  questionIds: string[];
}

/**
 * What the browser holds for a test in progress: everything
 * about the test except the question stems. The ids are what
 * the exam room submits with (ids + chosen answers only — see
 * ScoreSubmission) and what it fetches stems by, one index at
 * a time, from the pinned exam on the server.
 */
export interface ExamShell {
  mode: "mock" | "practice";
  title: string;
  durationMin: number | null;
  sections: ExamShellSection[];
  /** Every question id, flat, in exam order — section by section. */
  questionIds: string[];
}

/**
 * The shell for an assembled exam: the same subjects, in the
 * same order, with the same questions in the same order — ids
 * only. The assembly (batch, group, shuffle) has already run
 * by the time this is called; this only strips the stems off
 * what it produced.
 */
export function shellFromAssembledExam(exam: AssembledExam): ExamShell {
  return {
    mode: exam.mode,
    title: exam.title,
    durationMin: exam.durationMin,
    sections: exam.sections.map((s) => ({
      subject: s.subject,
      questionIds: s.questions.map((q) => q.id),
    })),
    questionIds: exam.questions.map((q) => q.id),
  };
}

/** The shell for a client-safe exam (a saved session from
 * before this fix, or a test build): same ids, no stems. */
export function shellFromClientExam(exam: ClientExam): ExamShell {
  return {
    mode: exam.mode,
    title: exam.title,
    durationMin: exam.durationMin,
    sections: exam.sections.map((s) => ({
      subject: s.subject,
      questionIds: s.questions.map((q) => q.id),
    })),
    questionIds: exam.questions.map((q) => q.id),
  };
}

/** How many questions the shell holds, across all sections. */
export function shellTotalQuestions(shell: ExamShell): number {
  return shell.questionIds.length;
}

/** One section's run inside the flat question list: its
 * subject, where its questions start, and how many it holds. */
export interface ShellSectionRange {
  subject: SubjectSlug;
  start: number;
  length: number;
}

export function shellSectionRanges(shell: ExamShell): ShellSectionRange[] {
  let start = 0;
  return shell.sections.map((section) => {
    const range = { subject: section.subject, start, length: section.questionIds.length };
    start += section.questionIds.length;
    return range;
  });
}

/**
 * Is this value a usable shell? Used where a shell arrives
 * from outside this process — a saved in-progress session, or
 * a pinned exam read back from the database — so a bad value
 * is rejected instead of trusted. A shell is valid only when
 * its sections are real subjects with non-empty id lists, its
 * flat list is exactly the sections joined in order, and no id
 * appears twice: a duplicated id would answer one question
 * twice and drop another.
 */
export function shellIsValid(value: unknown): value is ExamShell {
  if (!value || typeof value !== "object") return false;
  const s = value as Partial<ExamShell>;
  if (s.mode !== "mock" && s.mode !== "practice") return false;
  if (typeof s.title !== "string" || !s.title.trim()) return false;
  if (
    s.durationMin !== null &&
    (typeof s.durationMin !== "number" || !Number.isFinite(s.durationMin) || s.durationMin < 0)
  ) {
    return false;
  }
  if (!Array.isArray(s.sections) || s.sections.length === 0) return false;
  if (!Array.isArray(s.questionIds) || s.questionIds.length === 0) return false;
  const seen = new Set<string>();
  const flat: string[] = [];
  for (const section of s.sections) {
    if (!section || typeof section !== "object") return false;
    const sec = section as Partial<ExamShellSection>;
    if (typeof sec.subject !== "string" || practiceSubjectBySlug(sec.subject) === undefined) {
      return false;
    }
    if (!Array.isArray(sec.questionIds) || sec.questionIds.length === 0) return false;
    for (const id of sec.questionIds) {
      if (typeof id !== "string" || !id.trim()) return false;
      if (seen.has(id)) return false;
      seen.add(id);
      flat.push(id);
    }
  }
  if (flat.length !== s.questionIds.length) return false;
  return flat.every((id, i) => id === s.questionIds![i]);
}
