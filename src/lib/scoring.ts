/**
 * Server-side scoring — the fix for the answer key reaching the
 * browser.
 *
 * The problem: the mock and practice pages assembled the full exam
 * (questions WITH their correct option and explanation) and passed
 * it to the client exam room, so the answer key sat in the page
 * the student was reading — View Source or DevTools showed every
 * correct answer before a single question was answered. And POST
 * /api/attempts saved whatever score the client sent, so a
 * tampered client could record a 400/400 it never earned.
 *
 * The fix, here and in POST /api/attempts:
 *
 * - The browser only ever receives the client-safe exam (see
 *   toClientExam in ./jamb): questions without answers.
 * - When a test is finished, the browser sends back ONLY question
 *   ids + chosen answers (see ScoreSubmission). This module looks
 *   every question up by id in the server's own banks — ids are
 *   unique across both sets, so an id names exactly one question
 *   — and scores with the existing scoreExam logic. A score the
 *   client sends is never read at all, so there is nothing to
 *   inflate.
 * - The review is built here too, with the same visibility rule
 *   as the free retry (see ./mistakes): subscribers unlock every
 *   question; anyone else unlocks only the wrong ones from their
 *   first 10 free answers. A question outside that set is not in
 *   the review at all — no stem, no options, no image — so a
 *   free-trial user cannot copy the whole exam out of the review
 *   and get the answers elsewhere. The data never reaches the
 *   browser, it is not merely hidden by the UI.
 *
 * Server only: this module reads the question bank files from
 * disk (see ./questions), so it must never be imported from a
 * browser component. The scoring itself is pure once the banks
 * are loaded, which is what makes it testable.
 */

import { QUESTION_BATCH_COUNT, loadQuestionBank } from "./questions";
import {
  practiceSubjectBySlug,
  scoreExam,
  subjectBySlug,
  type AssembledExam,
  type ExamQuestion,
  type ExamResult,
  type ReviewItem,
  type ScoreSubmission,
  type SubjectSlug,
} from "./jamb";
import { displayNumberFor, displayPositions, reviewQuestions } from "./mistakes";

/**
 * Thrown when a submission is malformed or names questions that
 * do not exist — the route turns this into a 400. Anything else
 * thrown here is a server fault, not a bad submission.
 */
export class ScoringError extends Error {}

/**
 * The review for a finished attempt, in the order the student
 * saw the questions: every question the student may review, with
 * the student's answer, the correct answer and the explanation.
 * For a subscriber that is the whole exam. For anyone else it is
 * only the free-review set (see ./mistakes) — the questions they
 * got wrong among their first 10 free answers, or the first 10
 * questions when nothing was answered. Every other question is
 * left out entirely — no stem, no options, no image — so the
 * review can never be used to copy the whole exam. Built from the
 * server-side exam, so it can only ever contain questions the
 * student is allowed to review.
 */
export function buildReview(
  exam: AssembledExam,
  answers: (number | null)[],
  subscribed: boolean,
  order?: number[] | null,
): ReviewItem[] {
  // The questions the student may see the answers for: everything
  // for a subscriber, only the free-retry set for anyone else —
  // the same rule as the results review (see reviewQuestions in
  // ./mistakes), so the review and the retry always agree.
  // The unlock decision uses the ASSEMBLED order (the order the
  // server scored in), never the client-supplied display order:
  // a tampered client could otherwise reorder `order` to choose
  // which 10 answers get unlocked — putting the questions it
  // wants revealed first. The display order is still used below,
  // only for the numbering the student saw.
  const unlocked = new Set(
    reviewQuestions(exam, answers, subscribed, null).map((e) => e.question.id),
  );
  const positions = displayPositions(exam, order);
  // Only the reviewable questions are returned at all: the whole
  // exam for a subscriber, the free-review set for anyone else.
  // The display position is kept from the full order, so the
  // numbering still matches what the student saw in the exam room.
  return positions
    .map((assembled, displayPos) => ({ assembled, displayPos }))
    .filter(
      ({ assembled }) =>
        subscribed || unlocked.has(exam.questions[assembled].id),
    )
    .map(({ assembled, displayPos }) => {
      const q = exam.questions[assembled];
      const item: ReviewItem = {
        id: q.id,
        subject: q.subject,
        topic: q.topic,
        question: q.question,
        options: q.options,
        chosen: answers[assembled] ?? null,
        displayNumber: displayNumberFor(exam, displayPos),
        // Every entry returned here is unlocked — locked entries
        // no longer exist: a question outside the free-review set
        // is omitted, not sent locked. The flag stays for results
        // stored before this change (see src/app/results/page.tsx).
        locked: false,
        correctAnswer: q.answer,
      };
      if (q.image !== undefined) item.image = q.image;
      if (q.explanation !== undefined) item.explanation = q.explanation;
      return item;
    });
}

/**
 * Load the banks for the given subjects — every set that exists
 * — and index every question by id. Question ids are unique
 * across both sets (eng-001… vs eng-b2-001…), so one map covers
 * them all and an id names exactly one question. The subject of
 * each question is the bank it came from. Also counts the unique
 * questions per subject, which caps a practice session (a
 * practice holds at most the whole bank).
 */
async function loadQuestionIndex(subjects: SubjectSlug[]): Promise<{
  byId: Map<string, ExamQuestion>;
  uniqueIdsPerSubject: Map<SubjectSlug, number>;
}> {
  const byId = new Map<string, ExamQuestion>();
  const uniqueIdsPerSubject = new Map<SubjectSlug, number>();
  const batches = Array.from({ length: QUESTION_BATCH_COUNT }, (_, i) => i + 1);
  await Promise.all(
    subjects.map(async (slug) => {
      const seen = new Set<string>();
      for (const batch of batches) {
        const bank = await loadQuestionBank(slug, batch);
        for (const q of bank) {
          seen.add(q.id);
          // A later set never reuses an id, so first-seen wins;
          // the same id in two sets would be a bank error, and
          // the first copy is the one the student was given.
          if (!byId.has(q.id)) byId.set(q.id, { ...q, subject: slug });
        }
      }
      uniqueIdsPerSubject.set(slug, seen.size);
    }),
  );
  return { byId, uniqueIdsPerSubject };
}

/** A submission scored by the server, ready to return and save. */
export interface ScoredSubmission {
  result: ExamResult;
  review: ReviewItem[];
  /**
   * The exam as the server looked it up — full questions, with
   * answers — for saving to the account. This is the student's
   * own saved attempt, served server-side; it never goes to the
   * browser as an exam.
   */
  exam: AssembledExam;
  /** Chosen option index per question, in exam order. */
  answers: (number | null)[];
}

/**
 * Score a finished test from question ids + chosen answers.
 * Looks every question up in the server's banks, checks the
 * submission is a real exam of its type, scores it with the
 * existing scoreExam logic, and builds the review. Throws
 * ScoringError on anything that is not a real attempt — an
 * unknown question id, a repeated id, a mock that is not the
 * full 180, questions that do not match the subjects.
 */
export async function scoreSubmission(
  submission: ScoreSubmission,
  subscribed: boolean,
): Promise<ScoredSubmission> {
  const { mode, subjects, answers: submitted } = submission;
  // The shape: the client sends ids + choices, and nothing else
  // is read. There is no score field here to lie about — the
  // score is computed below, from the server's own banks.
  if (mode !== "mock" && mode !== "practice") {
    throw new ScoringError("Unknown test type.");
  }
  if (!Array.isArray(subjects) || subjects.length === 0) {
    throw new ScoringError("No subjects.");
  }
  const subjectDefs = subjects.map((slug) => {
    const def = practiceSubjectBySlug(slug);
    if (!def) throw new ScoringError(`Unknown subject: ${slug}.`);
    return def;
  });
  if (!Array.isArray(submitted) || submitted.length === 0) {
    throw new ScoringError("No questions submitted.");
  }
  const seenIds = new Set<string>();
  for (const a of submitted) {
    if (!a || typeof a !== "object" || typeof a.id !== "string" || !a.id) {
      throw new ScoringError("Every answer needs a question id.");
    }
    if (a.chosen !== null && (!Number.isInteger(a.chosen) || a.chosen < 0 || a.chosen > 3)) {
      throw new ScoringError(`Invalid answer for ${a.id}.`);
    }
    if (seenIds.has(a.id)) throw new ScoringError(`Question ${a.id} was submitted twice.`);
    seenIds.add(a.id);
  }
  // The shape of the exam itself: a mock is Use of English plus
  // three other subjects; a practice session covers one subject
  // — or, for the weak-topic daily drill, the few subjects its
  // weakest topics span (see ./weakTopics). A practice session
  // is still server-scored question by question, so spanning
  // subjects gives a tampered client nothing: every id must
  // exist, run subject by subject in the declared order, and
  // stay within each subject's bank, exactly as below.
  if (mode === "mock") {
    if (subjects.length !== 4 || subjects[0] !== "english") {
      throw new ScoringError("A mock is Use of English plus three other subjects.");
    }
    if (new Set(subjects).size !== subjects.length) {
      throw new ScoringError("A mock needs four different subjects.");
    }
    if (subjects.some((s) => subjectBySlug(s) === undefined)) {
      throw new ScoringError("A practice-only subject cannot be in a mock.");
    }
  } else if (new Set(subjects).size !== subjects.length) {
    throw new ScoringError("A practice session needs different subjects.");
  }
  // Look every question up by id in the server's own banks. An
  // id the banks do not hold is not a question from this test —
  // a tampered client inventing ids to pad its score.
  const { byId, uniqueIdsPerSubject } = await loadQuestionIndex(subjects);
  const questions: ExamQuestion[] = [];
  for (const a of submitted) {
    const q = byId.get(a.id);
    if (!q) throw new ScoringError(`Unknown question: ${a.id}.`);
    questions.push(q);
  }
  const answers: (number | null)[] = submitted.map((a) => a.chosen);
  // Group the questions into subject sections, in the order they
  // arrived: the questions must run subject by subject, matching
  // the sections the exam was assembled in.
  const sections: { subject: SubjectSlug; questions: ExamQuestion[] }[] = [];
  for (const q of questions) {
    const last = sections[sections.length - 1];
    if (last && last.subject === q.subject) last.questions.push(q);
    else sections.push({ subject: q.subject, questions: [q] });
  }
  if (
    sections.length !== subjects.length ||
    sections.some((s, i) => s.subject !== subjects[i])
  ) {
    throw new ScoringError("The questions do not match the subjects of this test.");
  }
  for (const section of sections) {
    const def = subjectDefs.find((d) => d.slug === section.subject)!;
    if (mode === "mock") {
      // The banks are full — every subject holds at least its
      // mock count in both sets — so a real mock is always
      // exactly 60 English + 40 each of the other three. A
      // submission with fewer questions per subject is not a
      // real mock: it is a degenerate exam a tampered client
      // could use to pad a lucky score, so it is rejected. If a
      // bank ever shrinks below its mock count, relax this to
      // min(mockCount, bankLength) for the student's set.
      if (section.questions.length !== def.mockCount) {
        throw new ScoringError(
          `A mock has ${def.mockCount} ${def.name} questions, not ${section.questions.length}.`,
        );
      }
    } else {
      // A practice session holds however many the student chose,
      // from 1 up to the whole bank — so only the ceiling is
      // checked: no more questions than the subject has.
      const available = uniqueIdsPerSubject.get(section.subject) ?? 0;
      if (section.questions.length > available) {
        throw new ScoringError(
          `That subject has ${available} questions, not ${section.questions.length}.`,
        );
      }
    }
  }
  const exam: AssembledExam = {
    mode,
    title: submission.title,
    durationMin: submission.durationMin,
    sections,
    questions,
  };
  const result = scoreExam(exam, answers);
  result.autoSubmitted = submission.autoSubmitted === true;
  const review = buildReview(exam, answers, subscribed, submission.order ?? null);
  return { result, review, exam, answers };
}
