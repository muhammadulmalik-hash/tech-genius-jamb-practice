/**
 * An in-progress mock or practice session, kept in the browser's
 * sessionStorage so a test survives the subscription round-trip:
 * the student answers 10 questions, goes to subscribe and pays,
 * and comes back to the SAME test — same questions, same order,
 * same answers, same timer start — from question 11.
 *
 * Why sessionStorage, and why the whole exam: the questions for a
 * shuffled test are picked at random when the page loads, so a
 * fresh visit would assemble a DIFFERENT test. Saving the assembled
 * exam (not just the answers) is what makes the resume exact.
 * sessionStorage is per-tab, and the whole pay-then-return flow
 * happens in the same tab, so it is always there on return.
 * Anything unreadable is treated as no saved session — the student
 * just starts a fresh test.
 */

import { toClientExam, type ClientExam } from "./jamb";

export interface InProgressSession {
  /**
   * The exam as the student is taking it — client-safe, with no
   * correct answers and no explanations (see toClientExam). The
   * answers the student gave are what is saved, never the answer
   * key: a saved session a student reads back from storage must
   * not hand them the answers to the questions they have not
   * answered yet.
   */
  exam: ClientExam;
  /** Chosen option index per question, null when unanswered. */
  answers: (number | null)[];
  /** Display order: order[pos] is the question shown at position pos + 1. */
  order: number[];
  /** Display position the student was on. */
  current: number;
  /** When the session started (ms since epoch) — the mock timer is a fixed deadline from here. */
  startedAt: number;
  /** Indexes of the subject sections the student has submitted (closed for good). */
  finishedSections?: number[];
  /** The section being worked on, or null while the student is choosing the next subject. */
  activeSection?: number | null;
}

export function inProgressKey(sessionKey: string): string {
  return `tg-jamb-in-progress:${sessionKey}`;
}

/** Save the session. Never throws: a full or unavailable store just means no resume. */
export function saveInProgress(
  storage: Storage,
  sessionKey: string,
  session: InProgressSession,
): void {
  try {
    storage.setItem(inProgressKey(sessionKey), JSON.stringify(session));
  } catch {
    // sessionStorage full or unavailable — the test continues, it just won't resume.
  }
}

/** The saved session for this test, or null when there is none or it is not usable. */
export function loadInProgress(
  storage: Storage,
  sessionKey: string,
): InProgressSession | null {
  let raw: string | null;
  try {
    raw = storage.getItem(inProgressKey(sessionKey));
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as unknown;
    if (!data || typeof data !== "object") return null;
    const s = data as Partial<InProgressSession>;
    if (!s.exam || !Array.isArray(s.exam.questions) || s.exam.questions.length === 0) return null;
    if (!Array.isArray(s.answers) || s.answers.length !== s.exam.questions.length) return null;
    if (!Array.isArray(s.order) || s.order.length !== s.exam.questions.length) return null;
    if (
      typeof s.current !== "number" ||
      s.current < 0 ||
      s.current >= s.exam.questions.length
    )
      return null;
    if (typeof s.startedAt !== "number") return null;
    // Section progress is new — a save from before it exists loads
    // with nothing finished and no active section recorded (the
    // room resumes in the section the student was on). A bad value
    // here never nukes the whole save, it just falls back.
    const sectionCount = s.exam.sections.length;
    const finishedSections = Array.isArray(s.finishedSections)
      ? s.finishedSections.filter(
          (i): i is number =>
            typeof i === "number" && Number.isInteger(i) && i >= 0 && i < sectionCount,
        )
      : [];
    const activeSection =
      typeof s.activeSection === "number" &&
      Number.isInteger(s.activeSection) &&
      s.activeSection >= 0 &&
      s.activeSection < sectionCount
        ? s.activeSection
        : s.activeSection === null
          ? null
          : undefined;
    // The exam is re-stripped on load: a save written before the
    // answers were kept server-side still carries the answer key,
    // and loading it as-is would hand the student the answers to
    // the questions they have not answered yet. Stripping is
    // harmless on a save that is already client-safe.
    const exam = toClientExam(s.exam);
    return { ...(s as InProgressSession), exam, finishedSections, activeSection };
  } catch {
    return null;
  }
}

/** Drop the saved session — called when the test is submitted, so a later visit starts fresh. */
export function clearInProgress(storage: Storage, sessionKey: string): void {
  try {
    storage.removeItem(inProgressKey(sessionKey));
  } catch {
    // Nothing to clear, or the store is unavailable.
  }
}
