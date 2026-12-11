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
 *
 * Since the delivery fix, a new save holds the exam SHELL, not
 * the questions: the subjects and the question ids, in exam
 * order, with no stems (see src/lib/examDelivery). The stems
 * are fetched again from the pinned exam on the server when the
 * student resumes, so the save never hands the browser the
 * questions it has not opened yet. A save written before the
 * fix still holds the full client-safe exam, and still loads —
 * see loadInProgress — so a test in progress when the fix
 * lands resumes exactly as before, stems and all.
 */

import { toClientExam, type ClientExam } from "./jamb";
import { shellIsValid, type ExamShell } from "./examDelivery";

export interface InProgressSession {
  /**
   * The exam as the student is taking it — client-safe, with no
   * correct answers and no explanations (see toClientExam). The
   * answers the student gave are what is saved, never the answer
   * key: a saved session a student reads back from storage must
   * not hand them the answers to the questions they have not
   * answered yet.
   *
   * Only on saves written before the delivery fix: new saves
   * carry `shell` instead, and leave this out. When both are
   * present the shell wins and the exam is dropped on load.
   */
  exam?: ClientExam;
  /**
   * The exam shell for a save written after the delivery fix:
   * the subjects and the question ids, in exam order, with no
   * stems (see src/lib/examDelivery). The stems are fetched
   * again from the pinned exam when the student resumes, so a
   * saved session never holds the questions the student has
   * not opened yet.
   */
  shell?: ExamShell;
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
    // New saves carry the shell (ids only); old saves carry the
    // full client-safe exam. The shell wins when both are
    // present — a save with both cannot come from this code, and
    // the exam half would hand the room stems it did not fetch.
    // Either way the rest of the session is validated against
    // the question count that shape holds.
    if (s.shell !== undefined) {
      if (!shellIsValid(s.shell)) return null;
      return finishLoad(s, {
        shell: s.shell,
        total: s.shell.questionIds.length,
        sectionCount: s.shell.sections.length,
      });
    }
    if (!s.exam || !Array.isArray(s.exam.questions) || s.exam.questions.length === 0) {
      return null;
    }
    // The exam is re-stripped on load: a save written before the
    // answers were kept server-side still carries the answer key,
    // and loading it as-is would hand the student the answers to
    // the questions they have not answered yet. Stripping is
    // harmless on a save that is already client-safe.
    const exam = toClientExam(s.exam);
    return finishLoad(s, {
      exam,
      total: exam.questions.length,
      sectionCount: exam.sections.length,
    });
  } catch {
    return null;
  }
}

/**
 * Validate the rest of a saved session — answers, order,
 * position, start time, section progress — against the
 * question count and section count of the exam shape it
 * carries, and return the session, or null when it does not
 * fit. Section progress is new: a save from before it exists
 * loads with nothing finished and no active section recorded
 * (the room resumes in the section the student was on). A bad
 * value here never nukes the whole save, it just falls back.
 */
function finishLoad(
  s: Partial<InProgressSession>,
  shape: { shell: ExamShell; total: number; sectionCount: number } | { exam: ClientExam; total: number; sectionCount: number },
): InProgressSession | null {
  const { total, sectionCount } = shape;
  if (!Array.isArray(s.answers) || s.answers.length !== total) return null;
  if (!Array.isArray(s.order) || s.order.length !== total) return null;
  if (typeof s.current !== "number" || s.current < 0 || s.current >= total) return null;
  if (typeof s.startedAt !== "number") return null;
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
  return {
    ...(s as InProgressSession),
    ...("shell" in shape ? { shell: shape.shell, exam: undefined } : { exam: shape.exam }),
    finishedSections,
    activeSection,
  };
}

/** Drop the saved session — called when the test is submitted, so a later visit starts fresh. */
export function clearInProgress(storage: Storage, sessionKey: string): void {
  try {
    storage.removeItem(inProgressKey(sessionKey));
  } catch {
    // Nothing to clear, or the store is unavailable.
  }
}

/**
 * The leave auto-submit marker: closing, minimising or leaving
 * a timed mock submits the answers given so far, but the saved
 * session above is NOT dropped then — a refresh fires the same
 * leave handlers as a close, and the refresh must come back to
 * the same test, same place, answers kept. So the leave submit
 * leaves this marker behind instead, naming the sitting it
 * submitted (its start time — the same value the saved session
 * carries, and the same value the final submit sends the
 * server, so the two submits are one saved attempt, never
 * two). On the next visit the room reads it: a refresh resumes
 * the saved session regardless, but a fresh visit back to this
 * test (the back button from the results, a link) with a
 * marker for the saved sitting means that sitting was already
 * submitted — the save is dropped and the student starts
 * again, never continuing a submitted test. A marker for a
 * different sitting (the same test taken again later starts at
 * a different time) never blocks the new sitting's resume, and
 * finishing a test clears the marker with the save.
 */
export function leaveSubmittedKey(sessionKey: string): string {
  return `tg-jamb-leave-submitted:${sessionKey}`;
}

/**
 * Record that this sitting of the test was auto-submitted on
 * leaving. Never throws: a full or unavailable store just
 * means the next visit decides from the saved session alone.
 */
export function markLeaveSubmitted(
  storage: Storage,
  sessionKey: string,
  startedAt: number,
): void {
  try {
    storage.setItem(leaveSubmittedKey(sessionKey), JSON.stringify({ startedAt }));
  } catch {
    // sessionStorage full or unavailable — nothing to record.
  }
}

/**
 * The start time of the sitting the leave auto-submit last
 * submitted for this test, or null when there is no marker or
 * it is not readable.
 */
export function loadLeaveSubmitted(
  storage: Storage,
  sessionKey: string,
): number | null {
  let raw: string | null;
  try {
    raw = storage.getItem(leaveSubmittedKey(sessionKey));
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as unknown;
    if (!data || typeof data !== "object") return null;
    const startedAt = (data as { startedAt?: unknown }).startedAt;
    return typeof startedAt === "number" && Number.isFinite(startedAt)
      ? startedAt
      : null;
  } catch {
    return null;
  }
}

/** Drop the leave auto-submit marker — the test is finished, or a new sitting has taken its place. */
export function clearLeaveSubmitted(storage: Storage, sessionKey: string): void {
  try {
    storage.removeItem(leaveSubmittedKey(sessionKey));
  } catch {
    // Nothing to clear, or the store is unavailable.
  }
}

/**
 * The session key of the previous mock group — the same mock
 * (same subjects, shuffle and batch) one group earlier in the
 * 1..7 cycle — or null when the key is not a mock key with a
 * group. A refresh fires the leave auto-submit, which saves
 * an attempt; the mock group counts saved attempts, so when
 * that save lands before the reloaded page reads the group,
 * the page is served under the NEXT group's key and the
 * in-progress save under this sitting's key is invisible to
 * it. The room looks here on a reload (and only on a reload:
 * a fresh visit after minimising must start the next group,
 * never resume the submitted sitting).
 */
export function previousGroupSessionKey(sessionKey: string): string | null {
  const match = /^(mock:.*:group=)(\d+)$/.exec(sessionKey);
  if (!match) return null;
  const group = Number(match[2]);
  if (!Number.isInteger(group) || group < 1 || group > 7) return null;
  return `${match[1]}${group === 1 ? 7 : group - 1}`;
}
