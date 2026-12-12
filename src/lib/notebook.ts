/**
 * My Notebook — bookmarks and report-a-question: pure
 * validation logic, no I/O. The API routes
 * (src/app/api/bookmarks, src/app/api/question-reports) own
 * the database; everything decidable without it lives here.
 *
 * A question is named by (subject, batch, questionId): ids are
 * unique inside one subject's one set, but the same id can
 * exist in another set, so the batch is part of the name.
 * A report from the exam room may not know its batch (the room
 * never receives it); the server resolves it, and stores null
 * when the id exists in more than one set — the stem snapshot
 * then says which question the student meant.
 */

import { practiceSubjectBySlug, type SubjectSlug } from "./jamb";

export const BOOKMARK_LIMIT = 500;
export const REPORT_NOTE_MAX = 500;
export const QUESTION_ID_MAX = 64;
/** Reports one student may file per day (spam brake; the
 * quality queue is read by a human). */
export const REPORT_DAILY_LIMIT = 20;

export const REPORT_REASONS = [
  { value: "wrong-answer", label: "The correct answer looks wrong" },
  { value: "wrong-explanation", label: "The explanation looks wrong" },
  { value: "typo", label: "Typo or unclear wording" },
  { value: "missing-diagram", label: "Diagram/image missing or broken" },
  { value: "duplicate", label: "I have seen this question before" },
  { value: "other", label: "Something else" },
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number]["value"];

export function isReportReason(value: unknown): value is ReportReason {
  return REPORT_REASONS.some((r) => r.value === value);
}

export interface QuestionRef {
  subject: SubjectSlug;
  /** Null only for a report whose set the server could not pin. */
  batch: number | null;
  questionId: string;
}

type Validation<T> = { ok: true; value: T } | { ok: false; error: string };

function parseSubject(value: unknown): SubjectSlug | null {
  if (typeof value !== "string") return null;
  return practiceSubjectBySlug(value.trim())?.slug ?? null;
}

function parseQuestionId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim();
  if (!id || id.length > QUESTION_ID_MAX) return null;
  // Bank ids are slugs like "bio-002" / "bio-tp-077".
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id)) return null;
  return id;
}

// Sanity bound only: the API verifies the question really
// exists in the named set, which is the real range check.
// (This module stays client-safe — no server imports — so the
// report/bookmark buttons can share the reason list.)
function parseBatch(value: unknown, required: boolean): number | null | "invalid" {
  if (value === undefined || value === null) return required ? "invalid" : null;
  if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 20) {
    return "invalid";
  }
  return value as number;
}

/** Validate a bookmark create/remove body. Batch is required:
 * a bookmark must name one exact question to reopen later. */
export function validateBookmarkInput(body: unknown): Validation<QuestionRef & { batch: number }> {
  const data = (body ?? {}) as Record<string, unknown>;
  const subject = parseSubject(data.subject);
  if (!subject) return { ok: false, error: "Unknown subject." };
  const questionId = parseQuestionId(data.questionId);
  if (!questionId) return { ok: false, error: "Invalid question." };
  const batch = parseBatch(data.batch, true);
  if (batch === "invalid" || batch === null) return { ok: false, error: "Invalid question set." };
  return { ok: true, value: { subject, batch, questionId } };
}

export interface ReportInput extends QuestionRef {
  reason: ReportReason;
  note: string | null;
}

/**
 * Validate a report-a-question body. A report NEVER hides or
 * changes the question — it only joins the review queue (see
 * the QuestionReport model). "other" needs a note, so the
 * queue never holds a report nobody can act on.
 */
export function validateReportInput(body: unknown): Validation<ReportInput> {
  const data = (body ?? {}) as Record<string, unknown>;
  const subject = parseSubject(data.subject);
  if (!subject) return { ok: false, error: "Unknown subject." };
  const questionId = parseQuestionId(data.questionId);
  if (!questionId) return { ok: false, error: "Invalid question." };
  const batch = parseBatch(data.batch, false);
  if (batch === "invalid") return { ok: false, error: "Invalid question set." };
  if (!isReportReason(data.reason)) return { ok: false, error: "Pick a reason for the report." };
  let note: string | null = null;
  if (data.note !== undefined && data.note !== null && data.note !== "") {
    if (typeof data.note !== "string") return { ok: false, error: "Invalid note." };
    note = data.note.trim().replace(/\s+/g, " ");
    if (note.length > REPORT_NOTE_MAX) {
      return { ok: false, error: `Note is too long (max ${REPORT_NOTE_MAX} characters).` };
    }
    if (!note) note = null;
  }
  if (data.reason === "other" && !note) {
    return { ok: false, error: "Tell us what is wrong with this question." };
  }
  return { ok: true, value: { subject, batch, questionId, reason: data.reason, note } };
}

/** May this student add another bookmark? (Cap check kept pure
 * so the route and its tests share one rule.) */
export function bookmarkLimitReached(existingCount: number, alreadyBookmarked: boolean): boolean {
  return !alreadyBookmarked && existingCount >= BOOKMARK_LIMIT;
}
