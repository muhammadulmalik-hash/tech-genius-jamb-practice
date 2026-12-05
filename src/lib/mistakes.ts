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
 *
 * The shuffled order matters everywhere here. The student sees
 * the questions in a mixed-up order (shuffled inside each
 * subject), and the review must show them in THAT order, numbered
 * the way the student saw them — "Question 3" in the review is
 * the question the student saw as Question 3 in that subject,
 * not the third question of the assembled exam. So every function
 * here takes the display order the exam room recorded
 * (order[pos] = assembled index shown at display position pos)
 * and returns questions in display order; a missing or unusable
 * order falls back to the assembled order, so an old result
 * without one still reviews.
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
  /** Position in the exam (0-based): the answer lookup. */
  index: number;
  /** The number the student saw on this question: 1..N inside its subject, in the order they saw. */
  displayNumber: number;
}

/**
 * The assembled indexes in the order the student saw them. A
 * display order is only trusted when it is a full permutation of
 * the exam — the right length, every index in range, no repeats —
 * otherwise the assembled order is used, so a bad value never
 * drops or doubles a question. Exported for the server review
 * builder (src/lib/scoring.ts), which numbers the review the
 * same way — one rule, in one place.
 */
export function displayPositions(exam: AssembledExam, order?: number[] | null): number[] {
  const identity = exam.questions.map((_, i) => i);
  if (!Array.isArray(order) || order.length !== exam.questions.length) return identity;
  const seen = new Set<number>();
  for (const i of order) {
    if (!Number.isInteger(i) || i < 0 || i >= exam.questions.length || seen.has(i)) {
      return identity;
    }
    seen.add(i);
  }
  return order;
}

/**
 * The number the student saw on the question at display position
 * pos: 1..N inside its subject, counting from the start of that
 * subject's run — the same number the exam room shows while the
 * test is running. Exported with displayPositions (see above).
 */
export function displayNumberFor(exam: AssembledExam, displayPos: number): number {
  let start = 0;
  for (const section of exam.sections) {
    if (displayPos >= start && displayPos < start + section.questions.length) {
      return displayPos - start + 1;
    }
    start += section.questions.length;
  }
  return displayPos + 1;
}

/**
 * The questions a student got wrong or left unanswered in a
 * finished exam: every question whose chosen option is not the
 * correct one, including null (unanswered) and a missing answer.
 * The returned questions keep their subject tags and come back in
 * the order the student saw them. Pure — it reads nothing and
 * writes nothing.
 */
export function wrongQuestions(
  exam: AssembledExam,
  answers: (number | null)[],
  order?: number[] | null,
): ExamQuestion[] {
  return displayPositions(exam, order)
    .filter((i) => answers[i] !== exam.questions[i].answer)
    .map((i) => exam.questions[i]);
}

/**
 * The retry list for a student WITHOUT an active subscription:
 * the questions they got wrong among the first FREE_ANSWERS
 * questions they actually answered, in the order they saw them.
 * Unanswered (null or missing) questions are never included, and
 * anything beyond the first 10 answered is ignored — so a
 * non-subscriber whose session auto-submitted after 9 answers
 * retries at most the wrong ones from those 9, never the 171 they
 * never saw. Subscribers use wrongQuestions instead (the full
 * retry). One exception: when nothing was answered at all — the
 * student submitted with no option selected anywhere — there are
 * no wrong answers to retry, so the first FREE_ANSWERS questions
 * the student saw are returned instead: the free retry is 10
 * questions, never the whole exam. Pure — it reads nothing and
 * writes nothing.
 */
export function freeRetryQuestions(
  exam: AssembledExam,
  answers: (number | null)[],
  order?: number[] | null,
): ExamQuestion[] {
  const positions = displayPositions(exam, order);
  const wrong: ExamQuestion[] = [];
  let answered = 0;
  for (const i of positions) {
    if (answered >= FREE_ANSWERS) break;
    const chosen = answers[i];
    if (chosen === null || chosen === undefined) continue;
    answered++;
    if (chosen !== exam.questions[i].answer) wrong.push(exam.questions[i]);
  }
  if (answered === 0) {
    return positions.slice(0, FREE_ANSWERS).map((i) => exam.questions[i]);
  }
  return wrong;
}

/**
 * The questions shown in the results review: subscribers see the
 * whole exam; anyone else sees only their free retry set — the
 * questions they got wrong among their first 10 free answers (or
 * the first 10 questions when nothing was answered). The review
 * shows the correct answer and the explanation, so showing the
 * whole exam would give away the rest of the test for free.
 * Every entry is numbered the way the student saw it — the number
 * inside its subject, in the order the questions were shown — so
 * the review tallies with the exam room. Pure — it reads nothing
 * and writes nothing.
 */
export function reviewQuestions(
  exam: AssembledExam,
  answers: (number | null)[],
  subscribed: boolean,
  order?: number[] | null,
): ReviewEntry[] {
  const positions = displayPositions(exam, order);
  // Display position of each assembled question, for its number.
  const displayPosOf = new Map<number, number>(
    positions.map((assembled, displayPos) => [assembled, displayPos]),
  );
  const entry = (assembled: number): ReviewEntry => ({
    question: exam.questions[assembled],
    index: assembled,
    displayNumber: displayNumberFor(exam, displayPosOf.get(assembled) ?? assembled),
  });
  if (subscribed) {
    return positions.map(entry);
  }
  return freeRetryQuestions(exam, answers, order).map((question) =>
    entry(exam.questions.indexOf(question)),
  );
}
