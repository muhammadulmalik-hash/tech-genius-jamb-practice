import type { AssembledExam, ExamQuestion } from "./jamb";

/**
 * Retry your mistakes — the review room, not a new attempt.
 *
 * After a mock or practice session, the questions the student got
 * wrong (or left unanswered) are stored in sessionStorage under
 * this key, so the retry room can read them without a server round
 * trip and without writing anything to the account. The review is
 * free: no timer, no paywall, no auto-submit, no DB write.
 */

/** sessionStorage key for the questions to retry. */
export const MISTAKES_STORAGE_KEY = "tg-jamb-mistakes";

/** What the retry room reads from sessionStorage. */
export interface StoredMistakes {
  /** The questions the student got wrong or left unanswered. */
  questions: ExamQuestion[];
  /** The title of the session they came from, for display. */
  attemptTitle: string;
}

/**
 * The questions a student got wrong or left unanswered in a
 * finished exam: every question whose chosen option is not the
 * correct one, including null (unanswered) and a missing answer.
 * The returned questions keep their subject tags and their order
 * in the exam. Pure — it reads nothing and writes nothing.
 */
export function wrongQuestions(
  exam: AssembledExam,
  answers: (number | null)[],
): ExamQuestion[] {
  return exam.questions.filter((q, i) => answers[i] !== q.answer);
}
