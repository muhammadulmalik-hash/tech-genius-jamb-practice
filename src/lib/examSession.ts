/**
 * The pinned exam — server only.
 *
 * When a mock or practice test first starts, the page assembles
 * the exam exactly as it always has (see src/lib/jamb:
 * assembleMockAvailable / assemblePractice, with the batch
 * rotation, the group cycling and the shuffle inside each
 * subject — none of that is changed here) and then PINS it: the
 * ordered question ids, per section, with the batch they came
 * from, are written to one ExamSession row for this student and
 * this sessionKey. Every later visit to the same test — a
 * refresh, or the return from paying — reads the pin back
 * instead of assembling again, so the student always gets the
 * same batch, the same group and the same shuffled order: the
 * pin records what the assembly produced, it never re-runs it.
 *
 * The exam room then fetches each question's stem from
 * GET /api/exam-questions by its index into the pin. The fetch
 * can only ever serve a question from this student's own pinned
 * exam, at an index inside it — there is no way to ask for a
 * question by id, so the endpoint cannot be used to enumerate
 * the bank, and a question from another set, group or test is
 * never served.
 *
 * Pins live 30 days (one subscription month, one sign-in
 * session). An expired pin is treated as no pin: the next visit
 * pins a fresh exam, exactly as a first visit does.
 */

import type { Prisma } from "@prisma/client";
import * as Sentry from "@sentry/nextjs";
import { prisma } from "./prisma";
import { withDbRetry } from "./dbRetry";
import { FREE_TEST_LIMIT } from "./freeTestLimit";
import type { AssembledExam, SubjectSlug } from "./jamb";
import {
  shellFromAssembledExam,
  shellIsValid,
  shellTotalQuestions,
  type ExamShell,
  type ExamShellSection,
} from "./examDelivery";

/** A pinned exam lives 30 days from when the test starts. */
export const EXAM_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * How many distinct questions a student WITHOUT an active
 * subscription may open in one test. The budget is counted in
 * DISPLAY-order indices — the indices the exam room actually
 * fetches, into the pinned exam — never in stored/assembled
 * indices: the exam shows questions in shuffled display order,
 * so stored index 0 is almost never the first question shown,
 * and a cap on stored indices 0–9 would block the very first
 * question a free user opens. A subscriber has no budget at
 * all. Re-opening a question already viewed costs nothing.
 * The budget is separate from the 10-free-ANSWERS paywall (see
 * FREE_ANSWERS in ./jamb): a free user may open 10 questions
 * and answer 10 questions, and either limit stops them — the
 * view budget stops them opening an 11th distinct stem, the
 * answer paywall stops them answering an 11th question.
 */
export const FREE_VIEW_LIMIT = 10;

/** What the view budget says about opening one question. */
export interface ViewBudgetDecision {
  /** False only when this is a new question and the budget is spent. */
  allowed: boolean;
  /** True when this question was already opened in this test. */
  alreadyViewed: boolean;
}

/**
 * Read the stored viewed indices back into shape. Pure: a
 * stored value that is not a list of non-negative integers is
 * treated as no views yet, and duplicates are dropped — the
 * stored list is never trusted blindly, exactly like a stored
 * pin. Sorted ascending, so the stored list is canonical.
 */
export function parseViewedIndices(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<number>();
  for (const item of value) {
    if (typeof item === "number" && Number.isInteger(item) && item >= 0) {
      seen.add(item);
    }
  }
  return [...seen].sort((a, b) => a - b);
}

/**
 * The budget decision for opening one question, from the
 * indices already viewed in this test. Pure — no database.
 * A question already viewed is always allowed, however full
 * the budget is; a new question is allowed only while fewer
 * than FREE_VIEW_LIMIT distinct questions have been viewed.
 */
export function checkViewBudget(viewed: number[], index: number): ViewBudgetDecision {
  const alreadyViewed = viewed.includes(index);
  return {
    allowed: alreadyViewed || viewed.length < FREE_VIEW_LIMIT,
    alreadyViewed,
  };
}

/** The viewed list with one more index recorded. Pure: a
 * re-open changes nothing, a new view is added (sorted). */
export function addViewedIndex(viewed: number[], index: number): number[] {
  if (viewed.includes(index)) return [...viewed];
  return [...viewed, index].sort((a, b) => a - b);
}

/**
 * The budget decision for opening one question, WITHOUT
 * recording anything — for a prefetch (see
 * GET /api/exam-questions with prefetch=1). A prefetch asks
 * for the stem of the next question before the student opens
 * it, so the next question is already there when they move
 * on; the budget counts questions actually opened, so the
 * prefetch only checks whether the view WOULD be allowed. The
 * view is recorded by the display fetch when the student
 * opens the question. Returns null when there is no pin for
 * this test. Read-only: the row is never written, so a
 * prefetch can never spend a view on a question the student
 * never opens — and a prefetch that finds the budget spent
 * is refused without serving the stem.
 */
export async function checkQuestionView(
  userId: string,
  sessionKey: string,
  index: number,
): Promise<ViewBudgetDecision | null> {
  if (!prisma) return null;
  if (!Number.isInteger(index) || index < 0) return null;
  const db = prisma;
  // One retry when the connection died (see ./dbRetry), exactly
  // like the pin read above: a prefetch is the read a flaky
  // free-tier connection most often kills, and a failed
  // prefetch only falls back to fetching on display.
  return withDbRetry(async () => {
    const row = await db.examSession.findUnique({
      where: { userId_sessionKey: { userId, sessionKey } },
      select: { viewedIndices: true },
    });
    if (!row) return null;
    return checkViewBudget(parseViewedIndices(row.viewedIndices), index);
  });
}

/**
 * The budget decision for a RUN of questions — the stems the
 * exam room fetches in one request so moving through them
 * never waits on the network (see the run fetch on
 * GET /api/exam-questions). Pure — no database. The decisions
 * are made in request order, exactly as if the student opened
 * the questions one by one in that order: a question already
 * viewed is always allowed and costs nothing; a new question
 * is allowed only while the budget still has room for it,
 * counting the new stems already allowed earlier in this same
 * run. So a run response can never carry a stem beyond the
 * remaining budget — the stems past it are withheld, and the
 * paywall still meets the student on the 11th distinct
 * question they actually open. A repeated index in one run is
 * decided once: the second occurrence is the same stem, never
 * a second charge against the budget.
 */
export function checkRunBudget(
  viewed: number[],
  indices: number[],
): { index: number; allowed: boolean; alreadyViewed: boolean }[] {
  const viewedSet = new Set(viewed);
  const allowedNew = new Set<number>();
  return indices.map((index) => {
    const alreadyViewed = viewedSet.has(index);
    if (alreadyViewed || allowedNew.has(index)) {
      return { index, allowed: true, alreadyViewed };
    }
    if (viewed.length + allowedNew.size < FREE_VIEW_LIMIT) {
      allowedNew.add(index);
      return { index, allowed: true, alreadyViewed: false };
    }
    return { index, allowed: false, alreadyViewed: false };
  });
}

/**
 * The budget decisions for a run of questions, WITHOUT
 * recording anything — for a run fetch (see
 * GET /api/exam-questions with indices=...). Fetching a run
 * records no views, exactly like a prefetch: the budget
 * counts questions actually opened, so the run only checks
 * which of its stems the student may be sent. Each stem's
 * view is recorded by the display fetch when the student
 * opens that question. Returns null when there is no pin for
 * this test. Read-only: the row is never written, so a run
 * can never spend a view on a question the student never
 * opens — and the stems past the budget are withheld from
 * the response, so a free user can never see an 11th stem by
 * way of a run.
 */
export async function checkQuestionRun(
  userId: string,
  sessionKey: string,
  indices: number[],
): Promise<{ index: number; allowed: boolean; alreadyViewed: boolean }[] | null> {
  if (!prisma) return null;
  if (indices.some((index) => !Number.isInteger(index) || index < 0)) return null;
  const db = prisma;
  // One retry when the connection died (see ./dbRetry), exactly
  // like the single-question check above.
  return withDbRetry(async () => {
    const row = await db.examSession.findUnique({
      where: { userId_sessionKey: { userId, sessionKey } },
      select: { viewedIndices: true },
    });
    if (!row) return null;
    return checkRunBudget(parseViewedIndices(row.viewedIndices), indices);
  });
}

/**
 * Record that this student opened one question of this test,
 * and say whether the view budget allows it — for a student
 * WITHOUT an active subscription (subscribers never call this:
 * the budget does not apply to them, and nothing is recorded).
 *
 * The viewed indices live on the ExamSession row, so the budget
 * survives a reload and the return from paying: a free user who
 * opened 10 questions, paid, and comes back is a subscriber by
 * then and is uncapped; one who opened 10 and has NOT paid
 * still cannot open an 11th. Returns null when there is no pin
 * for this test — the caller has already checked the pin, so
 * that means the row vanished between the two reads.
 *
 * Two fetches for two different questions racing each other
 * could each read the same list and both land, spending one
 * view too many; the exam room fetches one question at a time,
 * in sequence, so that race does not happen in practice, and
 * the overspend would be one extra stem, not the whole exam.
 */
export async function recordQuestionView(
  userId: string,
  sessionKey: string,
  index: number,
): Promise<ViewBudgetDecision | null> {
  if (!prisma) return null;
  if (!Number.isInteger(index) || index < 0) return null;
  const db = prisma;
  // One retry when the connection died (see ./dbRetry). The
  // whole read-then-write is retried as one unit, which is safe
  // because the write is idempotent: re-recording an index that
  // is already recorded writes the same list again, and when the
  // write landed but its response was lost, the retry's re-read
  // sees the index already there and returns alreadyViewed
  // without writing at all.
  return withDbRetry(async () => {
    const row = await db.examSession.findUnique({
      where: { userId_sessionKey: { userId, sessionKey } },
      select: { viewedIndices: true },
    });
    if (!row) return null;
    const viewed = parseViewedIndices(row.viewedIndices);
    const decision = checkViewBudget(viewed, index);
    if (!decision.allowed || decision.alreadyViewed) return decision;
    await db.examSession.update({
      where: { userId_sessionKey: { userId, sessionKey } },
      data: { viewedIndices: addViewedIndex(viewed, index) },
    });
    return decision;
  });
}

/** The pinned exam, as the server holds it. */
export interface ExamPin {
  userId: string;
  sessionKey: string;
  mode: "mock" | "practice";
  title: string;
  durationMin: number | null;
  subjects: SubjectSlug[];
  sections: ExamShellSection[];
  /** The question set (batch) the exam was assembled from. */
  batch: number;
  expiresAt: Date;
}

/** The shell the browser holds for a pinned exam: ids only. */
export function pinToShell(pin: ExamPin): ExamShell {
  return {
    mode: pin.mode,
    title: pin.title,
    durationMin: pin.durationMin,
    sections: pin.sections.map((s) => ({ subject: s.subject, questionIds: [...s.questionIds] })),
    questionIds: pin.sections.flatMap((s) => s.questionIds),
  };
}

/**
 * The pin for an assembled exam. Pure — no database, no
 * re-assembly: it only records what the assembly produced
 * (the ordered ids, per section) plus the batch they came
 * from, so the batch, the group and the shuffled order the
 * student was first given are exactly what later fetches
 * serve from.
 */
export function pinFromExam(
  userId: string,
  sessionKey: string,
  exam: AssembledExam,
  batch: number,
  now = new Date(),
): ExamPin {
  const shell = shellFromAssembledExam(exam);
  return {
    userId,
    sessionKey,
    mode: shell.mode,
    title: shell.title,
    durationMin: shell.durationMin,
    subjects: shell.sections.map((s) => s.subject),
    sections: shell.sections,
    batch,
    expiresAt: new Date(now.getTime() + EXAM_SESSION_TTL_MS),
  };
}

/**
 * Read a stored pin back into shape, or null when the row is
 * missing, expired, or does not hold a usable shell. A stored
 * pin is never trusted blindly: the sections are validated
 * exactly like a shell from anywhere else (see shellIsValid),
 * and the stored subjects must be the section subjects in
 * order — otherwise the row is treated as no pin at all.
 */
export function pinFromRow(
  row: {
    userId: unknown;
    sessionKey: unknown;
    mode: unknown;
    title: unknown;
    durationMin: unknown;
    subjects: unknown;
    sections: unknown;
    batch: unknown;
    expiresAt: unknown;
  },
  now = new Date(),
): ExamPin | null {
  if (typeof row.userId !== "string" || !row.userId) return null;
  if (typeof row.sessionKey !== "string" || !row.sessionKey) return null;
  if (!(row.expiresAt instanceof Date) || row.expiresAt.getTime() <= now.getTime()) return null;
  if (typeof row.batch !== "number" || !Number.isInteger(row.batch) || row.batch < 1) return null;
  if (!Array.isArray(row.subjects) || row.subjects.some((s) => typeof s !== "string")) {
    return null;
  }
  const shell = {
    mode: row.mode,
    title: row.title,
    durationMin: row.durationMin,
    sections: row.sections,
    questionIds: Array.isArray(row.sections)
      ? (row.sections as { questionIds?: unknown }[]).flatMap((s) =>
          Array.isArray(s?.questionIds) ? (s.questionIds as unknown[]) : [],
        )
      : [],
  };
  if (!shellIsValid(shell)) return null;
  if (
    shell.sections.length !== row.subjects.length ||
    shell.sections.some((s, i) => s.subject !== (row.subjects as string[])[i])
  ) {
    return null;
  }
  return {
    userId: row.userId,
    sessionKey: row.sessionKey,
    mode: shell.mode,
    title: shell.title,
    durationMin: shell.durationMin,
    subjects: shell.sections.map((s) => s.subject),
    sections: shell.sections,
    batch: row.batch,
    expiresAt: row.expiresAt,
  };
}

/** The stored row for this student and test, valid or not. */
async function readExamSessionRow(userId: string, sessionKey: string) {
  if (!prisma) return null;
  const db = prisma;
  // One retry when the connection died (see ./dbRetry): the pin
  // read is the first database call of every question fetch, so
  // it is the one a flaky free-tier connection most often kills.
  return withDbRetry(() =>
    db.examSession.findUnique({
      where: { userId_sessionKey: { userId, sessionKey } },
    }),
  );
}

/** The live pin for this student and test, or null when there
 * is none (first visit) or it has expired. Without a database
 * there is nowhere to pin to, so the answer is always null. */
export async function getExamPin(
  userId: string,
  sessionKey: string,
  now = new Date(),
): Promise<ExamPin | null> {
  const row = await readExamSessionRow(userId, sessionKey);
  if (!row) return null;
  return pinFromRow(row, now);
}

/**
 * How many distinct questions of this test the student has
 * opened — the view-budget record on the pin row. The
 * level-check page reads it to tell a started check from a
 * paywalled one (see levelCheckVisibility in ./levelCheck).
 * Null when there is no pin row at all.
 */
export async function getExamPinViewedCount(
  userId: string,
  sessionKey: string,
): Promise<number | null> {
  const row = await readExamSessionRow(userId, sessionKey);
  if (!row) return null;
  return parseViewedIndices(
    (row as { viewedIndices?: unknown }).viewedIndices,
  ).length;
}

/**
 * Report a stored pin row that had to be replaced because it
 * was expired or did not hold a usable shell. The question
 * endpoint answers a deliberate 404 for such a test, which is
 * a handled response, not an exception — so without this
 * capture nothing ever alerts anyone that an account is stuck
 * (the oldest accounts, whose session keys recycle onto rows
 * pinned a month earlier, are the ones that hit it).
 */
function reportReplacedPin(
  sessionKey: string,
  row: { expiresAt: unknown },
  now: Date,
  staleQuestionIds = 0,
): void {
  Sentry.captureMessage(
    "ExamSession pin row was expired or invalid and has been replaced",
    {
      level: "warning",
      extra: {
        sessionKey,
        expired:
          row.expiresAt instanceof Date && row.expiresAt.getTime() <= now.getTime(),
        staleQuestionIds,
      },
    },
  );
}

/**
 * The pinned ids that no longer exist in the current bank, by
 * subject. A pin can be perfectly well-formed and unexpired
 * yet point at questions the bank no longer holds — the bank
 * was rebuilt or corrected after the pin was written — and
 * every stem fetch for such a pin 404s at the found-check,
 * instantly, for that account and test only. Pure: the caller
 * passes the current bank ids per subject (the banks it
 * already loaded to assemble the exam).
 */
export function pinStaleQuestionIds(
  pin: ExamPin,
  validQuestionIds: Partial<Record<SubjectSlug, ReadonlySet<string>>>,
): string[] {
  const stale: string[] = [];
  for (const section of pin.sections) {
    const valid = validQuestionIds[section.subject];
    for (const id of section.questionIds) {
      if (!valid || !valid.has(id)) stale.push(id);
    }
  }
  return stale;
}

/**
 * The pin for this test: the stored one when there is one,
 * otherwise a new pin from the exam just assembled — written
 * first, then returned. The exam is assembled by the caller
 * with the existing assembly (batch, group, shuffle all
 * intact); this only records it. A second visit pins nothing
 * new: the stored pin wins, so the batch, group and shuffled
 * order never change mid-test. Two visits racing to pin the
 * same test both get the one row that lands first (the unique
 * key rejects the second write, and the stored pin is read
 * back instead) — never two different exams for one test. A
 * stored row that has expired or no longer holds a usable
 * shell — or one whose ids no longer exist in the current
 * bank — is REPLACED in place (and reported to Sentry): it
 * still holds the unique key, so a fresh pin cannot be
 * created beside it, and an unstored pin would serve a shell
 * whose every stem fetch 404s.
 * The row records whether the start was free (see freeStart
 * in the schema): a test started while subscribed is not a
 * free start and never counts towards the free-test limit
 * (see FREE_TEST_LIMIT in ./freeTestLimit). Without a database
 * the pin cannot be stored, so the in-memory pin is returned
 * and the question fetches will report the exam as unavailable
 * (see GET /api/exam-questions).
 */
export async function getOrCreateExamPin(
  userId: string,
  sessionKey: string,
  exam: AssembledExam,
  batch: number,
  now = new Date(),
  subscribed = false,
  options: {
    validQuestionIds?: Partial<Record<SubjectSlug, ReadonlySet<string>>>;
  } = {},
): Promise<ExamPin | null> {
  const pin = pinFromExam(userId, sessionKey, exam, batch, now);
  if (!prisma) return pin;
  const db = prisma;
  const data = {
    userId: pin.userId,
    sessionKey: pin.sessionKey,
    mode: pin.mode,
    title: pin.title,
    durationMin: pin.durationMin,
    subjects: pin.subjects,
    sections: pin.sections as unknown as Prisma.InputJsonValue,
    batch: pin.batch,
    expiresAt: pin.expiresAt,
    viewedIndices: [] as unknown as Prisma.InputJsonValue,
    freeStart: !subscribed,
  };
  // A stored row that pinFromRow rejects — expired, or not a
  // usable shell — still holds the unique key, so creating a
  // fresh pin beside it can only fail, and returning the
  // in-memory pin would serve a shell whose stems the question
  // endpoint can never find (every fetch 404s, instantly, for
  // that account and test only). Replace the row in place
  // instead: the pin the shell is served from is then the pin
  // the endpoint reads, and the account heals itself on this
  // visit. The viewed indices reset with the pin — it is a new
  // test, so the view budget starts again.
  const replaceRow = async (
    row: { expiresAt: unknown },
    staleQuestionIds = 0,
  ): Promise<ExamPin> => {
    reportReplacedPin(sessionKey, row, now, staleQuestionIds);
    const updated = await withDbRetry(() =>
      db.examSession.update({
        where: { userId_sessionKey: { userId, sessionKey } },
        data,
      }),
    );
    return pinFromRow(updated, now) ?? pin;
  };
  // A stored pin is only reused when every id it holds still
  // exists in the current bank (when the caller passes the
  // bank ids): a well-formed, unexpired pin pointing at
  // questions the bank no longer holds 404s every stem fetch,
  // so it is replaced exactly like an expired or invalid row.
  const reusablePin = (row: { expiresAt: unknown }): ExamPin | null => {
    const existing = pinFromRow(row as Parameters<typeof pinFromRow>[0], now);
    if (!existing) return null;
    if (!options.validQuestionIds) return existing;
    return pinStaleQuestionIds(existing, options.validQuestionIds).length === 0
      ? existing
      : null;
  };
  const staleCount = (row: { expiresAt: unknown }): number => {
    if (!options.validQuestionIds) return 0;
    const existing = pinFromRow(row as Parameters<typeof pinFromRow>[0], now);
    return existing
      ? pinStaleQuestionIds(existing, options.validQuestionIds).length
      : 0;
  };
  // Free-start race fix (2026-12-12: one unpaid user got 7
  // starts): for a non-subscriber the count check and the row
  // write happen in ONE transaction under a per-user advisory
  // lock, so parallel starts serialize and the 6th is refused
  // (null — the page shows the subscribe prompt). Resuming a
  // reusable pin never counts; replacing a row already flagged
  // freeStart does not increase the count.
  if (!subscribed) {
    try {
      return await withDbRetry(() =>
        db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`free-start:exam:${userId}`}))`;
        const row = await tx.examSession.findUnique({
          where: { userId_sessionKey: { userId, sessionKey } },
        });
        if (row) {
          const existing = reusablePin(row);
          if (existing) return existing;
          if ((row as { freeStart?: unknown }).freeStart !== true) {
            const count = await tx.examSession.count({
              where: { userId, freeStart: true },
            });
            if (count >= FREE_TEST_LIMIT) return null;
          }
          reportReplacedPin(sessionKey, row, now, staleCount(row));
          const updated = await tx.examSession.update({
            where: { userId_sessionKey: { userId, sessionKey } },
            data,
          });
          return pinFromRow(updated, now) ?? pin;
        }
        const count = await tx.examSession.count({
          where: { userId, freeStart: true },
        });
        if (count >= FREE_TEST_LIMIT) return null;
          await tx.examSession.create({ data });
          return pin;
        }),
      );
    } catch (err) {
      if ((err as { code?: string })?.code !== "P2002") throw err;
      const raced = await readExamSessionRow(userId, sessionKey);
      if (!raced) return pin;
      const existing = reusablePin(raced);
      return existing ?? replaceRow(raced, staleCount(raced));
    }
  }
  const row = await readExamSessionRow(userId, sessionKey);
  if (row) {
    const existing = reusablePin(row);
    if (existing) return existing;
    return replaceRow(row, staleCount(row));
  }
  try {
    await db.examSession.create({ data });
  } catch (err) {
    // The unique key fired: another visit pinned this test
    // first. The stored pin is the exam for this test — read
    // it back instead of failing. If even that row is expired
    // or invalid, replace it as above rather than returning a
    // pin that was never stored.
    if ((err as { code?: string })?.code === "P2002") {
      const raced = await readExamSessionRow(userId, sessionKey);
      if (!raced) return pin;
      const existing = reusablePin(raced);
      return existing ?? replaceRow(raced, staleCount(raced));
    }
    throw err;
  }
  return pin;
}

/**
 * The question at one index of this student's pinned exam, or
 * null when there is no pin, the pin has expired, or the index
 * is outside it. The caller looks the stem up by this id in
 * the pinned batch's bank — the index is the only thing the
 * browser ever sends, so no question outside the pinned exam
 * can be asked for.
 */
export async function getPinnedQuestion(
  userId: string,
  sessionKey: string,
  index: number,
  now = new Date(),
): Promise<{
  id: string;
  subject: SubjectSlug;
  batch: number;
  mode: "mock" | "practice";
  title: string;
  durationMin: number | null;
} | null> {
  if (!Number.isInteger(index) || index < 0) return null;
  const pin = await getExamPin(userId, sessionKey, now);
  if (!pin) return null;
  if (index >= shellTotalQuestions(pinToShell(pin))) return null;
  let start = 0;
  for (const section of pin.sections) {
    if (index >= start && index < start + section.questionIds.length) {
      return {
        id: section.questionIds[index - start],
        subject: section.subject,
        batch: pin.batch,
        mode: pin.mode,
        title: pin.title,
        durationMin: pin.durationMin,
      };
    }
    start += section.questionIds.length;
  }
  return null;
}

/**
 * The questions at a run of indices of this student's pinned
 * exam — the run fetch (see GET /api/exam-questions with
 * indices=...), resolved against the pin in one read. Each
 * entry names the question id and subject at that index, in
 * request order, with the batch they came from; the caller
 * looks the stems up by id in the pinned batch's banks. Null
 * when there is no pin, the pin has expired, or ANY index is
 * outside the exam: a run is served whole or not at all, and
 * the response never says which index was wrong — the same
 * one-message rule as the single-question fetch above. The
 * indices are the only thing the browser sends, so no
 * question outside the pinned exam can be asked for, in a run
 * any more than one at a time.
 */
export async function getPinnedQuestions(
  userId: string,
  sessionKey: string,
  indices: number[],
  now = new Date(),
): Promise<{
  batch: number;
  mode: "mock" | "practice";
  title: string;
  durationMin: number | null;
  questions: { index: number; id: string; subject: SubjectSlug }[];
} | null> {
  if (indices.some((index) => !Number.isInteger(index) || index < 0)) return null;
  const pin = await getExamPin(userId, sessionKey, now);
  if (!pin) return null;
  const total = shellTotalQuestions(pinToShell(pin));
  if (indices.some((index) => index >= total)) return null;
  // Section start offsets, so each index resolves to its
  // section and its place inside it.
  const starts: number[] = [];
  let start = 0;
  for (const section of pin.sections) {
    starts.push(start);
    start += section.questionIds.length;
  }
  const questions = indices.map((index) => {
    const sectionIndex = starts.findIndex(
      (s, i) => index >= s && index < s + pin.sections[i].questionIds.length,
    );
    const section = pin.sections[sectionIndex];
    return {
      index,
      id: section.questionIds[index - starts[sectionIndex]],
      subject: section.subject,
    };
  });
  return {
    batch: pin.batch,
    mode: pin.mode,
    title: pin.title,
    durationMin: pin.durationMin,
    questions,
  };
}
