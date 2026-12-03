import { FREE_ANSWERS, type AssembledExam, type ExamQuestion } from "./jamb";

/**
 * Retry your mistakes — the review room, not a new attempt.
 *
 * After a mock or practice session, the questions the student got
 * wrong (or left unanswered) are stored in sessionStorage under
 * this key, so the retry room can read them without a server round
 * trip and without writing anything to the account. The review is
 * free: no timer, no paywall, no auto-submit, no DB write.
 *
 * Free and unlimited only for subscribers: a student without an
 * active subscription retries only the questions they got wrong
 * among their first 10 free answers (see freeRetryQuestions) —
 * the rest of the exam stays behind the subscription. One
 * exception: a student who submitted with nothing answered at all
 * retries the first 10 questions of the exam instead — still just
 * 10, never the whole exam. The results review follows the same
 * rule (see reviewQuestions): the correct answers and
 * explanations for the rest of the exam stay behind the
 * subscription too.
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

/** One question in the results review, with its position in the exam. */
export interface ReviewEntry {
  question: ExamQuestion;
  /** Position in the exam (0-based): the question number and the answer lookup. */
  index: number;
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

/**
 * The retry list for a student WITHOUT an active subscription:
 * the questions they got wrong among the first FREE_ANSWERS
 * questions they actually answered, in exam order. Unanswered
 * (null or missing) questions are never included, and anything
 * beyond the first 10 answered is ignored — so a non-subscriber
 * whose session auto-submitted after 9 answers retries at most
 * the wrong ones from those 9, never the 171 they never saw.
 * Subscribers use wrongQuestions instead (the full retry).
 * One exception: when nothing was answered at all — the student
 * submitted with no option selected anywhere — there are no wrong
 * answers to retry, so the first FREE_ANSWERS questions of the
 * exam are returned instead: the free retry is 10 questions,
 * never the whole exam. Pure — it reads nothing and writes nothing.
 */
export function freeRetryQuestions(
  exam: AssembledExam,
  answers: (number | null)[],
): ExamQuestion[] {
  const wrong: ExamQuestion[] = [];
  let answered = 0;
  for (let i = 0; i < exam.questions.length && answered < FREE_ANSWERS; i++) {
    const chosen = answers[i];
    if (chosen === null || chosen === undefined) continue;
    answered++;
    if (chosen !== exam.questions[i].answer) wrong.push(exam.questions[i]);
  }
  if (answered === 0) return exam.questions.slice(0, FREE_ANSWERS);
  return wrong;
}

/**
 * The questions shown in the results review: subscribers see the
 * whole exam; anyone else sees only their free retry set — the
 * questions they got wrong among their first 10 free answers (or
 * the first 10 questions when nothing was answered). The review
 * shows the correct answer and the explanation, so showing the
 * whole exam would give away the rest of the test for free.
 * Pure — it reads nothing and writes nothing.
 */
export function reviewQuestions(
  exam: AssembledExam,
  answers: (number | null)[],
  subscribed: boolean,
): ReviewEntry[] {
  if (subscribed) {
    return exam.questions.map((question, index) => ({ question, index }));
  }
  return freeRetryQuestions(exam, answers).map((question) => ({
    question,
    index: exam.questions.indexOf(question),
  }));
}
