/**
 * The free-test limit — how many new tests a student WITHOUT
 * an active subscription may start, in total, before they must
 * subscribe.
 *
 * The rule (decided by the user): an unpaid account gets 5 free
 * test starts total. Every NEW test counts — a mock and a
 * practice-by-subject session both count as one. Resuming a
 * test already started does NOT count, and re-opening one
 * already viewed does not count. The count INCLUDES tests
 * started before this limit shipped — no grandfathering.
 * Subscribers are never capped.
 *
 * The count is the ExamSession rows flagged freeStart: one row
 * is written when a test is first pinned (see
 * getOrCreateExamPin), and rows are never deleted, so the count
 * covers every test the student ever started, including tests
 * started before this limit shipped. A test started while
 * subscribed is not a free start and is never counted — the
 * flag is set when the exam is pinned. Resuming a test creates
 * no new row, so it never counts. This is an additional limit
 * on top of the 10-free-ANSWERS paywall (FREE_ANSWERS in
 * ./jamb) and the 10-stem view budget (FREE_VIEW_LIMIT in
 * ./examSession): those still apply inside each test.
 *
 * Enforcement is server-side only: the mock and practice pages
 * refuse a new start once the limit is reached (see
 * freeTestLimitReached), and show the existing subscribe
 * prompt instead. Nothing the browser sends can start a test
 * past the limit — the pages pin the exam, and they check
 * before pinning.
 */

import { prisma } from "./prisma";

/** How many new tests an unpaid account may start, in total. */
export const FREE_TEST_LIMIT = 5;

/**
 * How many free tests this student has started: their
 * ExamSession rows flagged freeStart. Without a database there
 * is nowhere to count, so 0.
 */
export async function countFreeTestStarts(userId: string): Promise<number> {
  if (!prisma) return 0;
  return prisma.examSession.count({ where: { userId, freeStart: true } });
}

/**
 * Whether this student has used up their free tests: only an
 * unpaid account can be limited — a subscriber is never
 * refused — and only once they have already started
 * FREE_TEST_LIMIT free tests. The caller passes the
 * subscription the page already looked up, so no second
 * subscription read is needed. Two new tests started at the
 * same instant could both pass while the count sits at 4 — the
 * overspend is one extra test, and the next start is refused.
 */
export async function freeTestLimitReached(
  userId: string,
  subscribed: boolean,
): Promise<boolean> {
  if (subscribed) return false;
  return (await countFreeTestStarts(userId)) >= FREE_TEST_LIMIT;
}
