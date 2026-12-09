/**
 * Content helpers for the /subjects landing pages.
 *
 * The pages describe the bank — they never show bank questions,
 * so the free-trial protections are not bypassed — and they carry
 * no prices and no subscription mentions: nothing about
 * subscription appears on the public site, and these pages are
 * the public front door.
 */

import type { PracticeQuestion, Subject } from "./jamb";

/**
 * Words the subject pages must never carry, in titles,
 * descriptions or body copy. Checked by subjectPages.test.ts.
 */
export const SUBJECT_PAGE_FORBIDDEN_WORDS = [
  "₦",
  "subscription",
  "subscribe",
  "pay",
  "price",
  "cost",
  "free",
  "trial",
  "premium",
] as const;

/** One syllabus topic in a subject's bank, with how many questions it holds. */
export interface SubjectTopic {
  topic: string;
  /** Questions on this topic across every set in the bank. */
  count: number;
}

/**
 * The syllabus topics a bank covers, in the order they first
 * appear, with the question count per topic across all sets.
 * The topics come from the bank files themselves — never a
 * hand-written list — so a topic can never be listed that the
 * bank does not actually cover. Sets use slightly different
 * topic names for the same syllabus area in a few subjects, so
 * the counts are combined across sets rather than per set.
 */
export function topicsFromBank(
  questions: Pick<PracticeQuestion, "topic">[],
): SubjectTopic[] {
  const counts = new Map<string, number>();
  for (const question of questions) {
    counts.set(question.topic, (counts.get(question.topic) ?? 0) + 1);
  }
  return [...counts.entries()].map(([topic, count]) => ({ topic, count }));
}

/**
 * The opening paragraph of a subject page: what the bank holds
 * and how the subject is examined. `setCounts` is the question
 * count of each set, in set order. Built from the numbers, not
 * written by hand, so the page can never claim a bank size the
 * files do not hold.
 */
export function subjectPageIntro(subject: Subject, setCounts: number[]): string {
  const total = setCounts.reduce((sum, count) => sum + count, 0);
  const setText =
    setCounts.length > 1 && setCounts.every((count) => count === setCounts[0])
      ? `${setCounts.length} sets of ${setCounts[0]}`
      : setCounts.join(" and ");
  return (
    `Practise ${subject.name} with real JAMB past questions. ` +
    `The question bank holds ${total} questions in ${setText}, drawn from real UTME papers, ` +
    `and every question carries an answer and an explanation. ` +
    `In a full mock you meet ${subject.mockCount} ${subject.name} questions, scored out of 100 ` +
    `like the real JAMB — or practise this subject on its own, untimed or timed.`
  );
}
