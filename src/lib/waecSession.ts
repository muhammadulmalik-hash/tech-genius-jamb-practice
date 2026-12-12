/**
 * The pinned WAEC test — server only.
 *
 * When a WAEC paper first starts, the test page shuffles the
 * paper's usable question ids once (see shuffleWaecQuestionIds)
 * and PINS them: the shuffled ids, the paper, and the timed /
 * untimed choice are written to one WaecSession row for this
 * student and this paper. Every later visit to the same paper
 * — a refresh, or the return from paying — reads the pin back
 * instead of shuffling again, so the student always gets the
 * same shuffled order and the same timed mode: the pin records
 * what the first visit produced, it never re-runs it.
 *
 * The exam room then fetches question stems from
 * GET /api/waec/questions by their indices into the pin — one
 * at a time to record a view, or a run at once so moving
 * through the run never waits on the network. The fetch can
 * only ever serve questions from this student's own pinned
 * test, at indices inside it — there is no way to ask for a
 * question by id, so the endpoint cannot be used to enumerate
 * the bank, and a question from another paper is never served.
 *
 * This is the WAEC counterpart of src/lib/examSession, on its
 * OWN table (WaecSession) on purpose: the WAEC free-test limit
 * counts WaecSession rows, the JAMB limit counts ExamSession
 * rows, so a WAEC start can never change the JAMB free-start
 * count and a JAMB start can never change the WAEC one. The
 * two trial budgets are separate by construction, not by a
 * filter a later edit could drop. Nothing here reads or writes
 * ExamSession, and nothing in the JAMB code reads or writes
 * WaecSession.
 *
 * Pins live 30 days (one subscription month, one sign-in
 * session). An expired pin is treated as no pin: the next visit
 * pins a fresh test, exactly as a first visit does.
 */

import type { Prisma } from "@prisma/client";
import * as Sentry from "@sentry/nextjs";
import { prisma } from "./prisma";
import { withDbRetry } from "./dbRetry";
import type { WaecSubmittedAnswer } from "./waec";

/** A pinned WAEC test lives 30 days from when the test starts. */
export const WAEC_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * How many distinct questions a student WITHOUT an active
 * subscription may open in one WAEC test. The budget is counted
 * in DISPLAY-order indices — the indices the exam room actually
 * fetches, into the pinned test — never in paper-order numbers:
 * the test shows questions in shuffled order, so paper number 1
 * is almost never the first question shown, and a cap on paper
 * numbers 1–10 would block the very first question a free user
 * opens. A subscriber has no budget at all. Re-opening a
 * question already viewed costs nothing. The budget is separate
 * from the 5-free-STARTS limit (see WAEC_FREE_TEST_LIMIT):
 * the start limit stops a free user starting a sixth test, the
 * view budget stops them opening an 11th distinct question
 * inside a test they did start.
 */
export const WAEC_FREE_VIEW_LIMIT = 10;

/** How many WAEC tests a student WITHOUT an active subscription
 * may start, in total — the WAEC counterpart of FREE_TEST_LIMIT
 * in ./freeTestLimit, counted from WaecSession rows only (see
 * countWaecFreeTestStarts). Subscribers are never capped. */
export const WAEC_FREE_TEST_LIMIT = 5;

/** The session key for one paper: `waec:<subject-slug>:<year>`. */
export function waecSessionKey(subjectSlug: string, year: number): string {
  return `waec:${subjectSlug}:${year}`;
}

/**
 * Shuffle question ids once, for one test — Fisher-Yates, in
 * place on a copy, so the paper itself is never reordered.
 * Pure: `random` is Math.random in production and a fixed
 * sequence in tests. Every id comes back exactly once, in a
 * new order; scoring and the review map by id, so the shuffle
 * can never break them.
 */
export function shuffleWaecQuestionIds(
  ids: string[],
  random: () => number = Math.random,
): string[] {
  const shuffled = [...ids];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

/** What the view budget says about opening one question. */
export interface WaecViewBudgetDecision {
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
export function parseWaecViewedIndices(value: unknown): number[] {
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
 * than WAEC_FREE_VIEW_LIMIT distinct questions have been viewed.
 */
export function checkWaecViewBudget(
  viewed: number[],
  index: number,
): WaecViewBudgetDecision {
  const alreadyViewed = viewed.includes(index);
  return {
    allowed: alreadyViewed || viewed.length < WAEC_FREE_VIEW_LIMIT,
    alreadyViewed,
  };
}

/**
 * The budget decisions for a RUN of WAEC questions — the stems
 * the exam room fetches in one request so moving through them
 * never waits on the network (see the run fetch on
 * GET /api/waec/questions). Pure — no database. The decisions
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
export function checkWaecRunBudget(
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
    if (viewed.length + allowedNew.size < WAEC_FREE_VIEW_LIMIT) {
      allowedNew.add(index);
      return { index, allowed: true, alreadyViewed: false };
    }
    return { index, allowed: false, alreadyViewed: false };
  });
}

/** The viewed list with one more index recorded. Pure: a
 * re-open changes nothing, a new view is added (sorted). */
export function addWaecViewedIndex(viewed: number[], index: number): number[] {
  if (viewed.includes(index)) return [...viewed];
  return [...viewed, index].sort((a, b) => a - b);
}

/**
 * The student's picked answers so far, read back from the
 * stored value into the pinned order. Pure — no database. The
 * stored value is either the plain [{id, chosen}] list the
 * first persistence build wrote, or the { answers, current }
 * object the position build writes — both read the same way,
 * so rows written before the position build still restore
 * their answers. The stored list is never trusted blindly: an
 * entry with an unknown id, a duplicate id, or a chosen value
 * that is neither null nor a string reads back as unanswered,
 * and a stored value that is neither a list nor an object
 * carrying a list — including the pre-migration case, where
 * the column does not exist yet — reads back as no answers at
 * all. A stored answer for a question the student has not
 * opened yet just sits in the returned array until that
 * question is legitimately opened: restoring answers can
 * never render a stem by itself — stems still come only from
 * GET /api/waec/questions, under the view budget.
 */
export function parseWaecStoredAnswers(
  value: unknown,
  questionIds: string[],
): (string | null)[] {
  const answers: (string | null)[] = questionIds.map(() => null);
  const list = Array.isArray(value)
    ? value
    : value && typeof value === "object"
      ? (value as { answers?: unknown }).answers
      : undefined;
  if (!Array.isArray(list)) return answers;
  const byId = new Map<string, string | null>();
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const { id, chosen } = entry as { id?: unknown; chosen?: unknown };
    if (typeof id !== "string" || !id) continue;
    if (byId.has(id)) continue;
    if (chosen !== null && typeof chosen !== "string") continue;
    byId.set(id, chosen);
  }
  questionIds.forEach((id, i) => {
    if (byId.has(id)) answers[i] = byId.get(id) ?? null;
  });
  return answers;
}

/** The student's saved test state: their picks so far, and
 * the display index they were on when the state was saved. */
export interface WaecStoredState {
  /** The picked answers so far, in pinned order. */
  answers: (string | null)[];
  /** The display index the student was on — 0 when unknown,
   * missing, or outside the paper. */
  current: number;
}

/**
 * The student's saved test state, read back from the stored
 * value. Pure — no database. The answers come from
 * parseWaecStoredAnswers, so a plain list and the
 * { answers, current } object both read; the position comes
 * from the object's `current` only when it is an integer
 * inside this paper — anything else (a plain list, a missing
 * or out-of-range position, a stale position from a paper
 * that has since shrunk) reads back as 0, the first question.
 */
export function parseWaecStoredState(
  value: unknown,
  questionIds: string[],
): WaecStoredState {
  const answers = parseWaecStoredAnswers(value, questionIds);
  let current = 0;
  if (value && typeof value === "object" && !Array.isArray(value)) {
    // The position is trusted only with a readable answers
    // list: a corrupt stored value reads back as a fresh test,
    // position included, never half-restored.
    const list = (value as { answers?: unknown }).answers;
    const raw = (value as { current?: unknown }).current;
    if (
      Array.isArray(list) &&
      typeof raw === "number" &&
      Number.isInteger(raw) &&
      raw >= 0 &&
      raw < questionIds.length
    ) {
      current = raw;
    }
  }
  return { answers, current };
}

/**
 * The student's picked answers so far for this test, in pinned
 * order — or all unanswered when there is no pin, no stored
 * answers yet, or the row was pinned before the answers column
 * existed. Without a database there is nowhere to read from,
 * so the answer is always all unanswered.
 */
export async function getWaecStoredAnswers(
  userId: string,
  sessionKey: string,
  questionIds: string[],
): Promise<(string | null)[]> {
  return (await getWaecStoredState(userId, sessionKey, questionIds)).answers;
}

/**
 * The student's saved test state for this test — their picks
 * so far and the question they were on — or an empty state
 * when there is no pin, nothing stored yet, or the row was
 * pinned before the answers column existed. Without a
 * database there is nowhere to read from, so the answer is
 * always the empty state.
 */
export async function getWaecStoredState(
  userId: string,
  sessionKey: string,
  questionIds: string[],
): Promise<WaecStoredState> {
  const none: WaecStoredState = { answers: questionIds.map(() => null), current: 0 };
  if (!prisma) return none;
  const db = prisma;
  const row = await withDbRetry(() =>
    db.waecSession.findUnique({
      where: { userId_sessionKey: { userId, sessionKey } },
      select: { answers: true },
    }),
  );
  if (!row) return none;
  return parseWaecStoredState(row.answers, questionIds);
}

/**
 * Store the student's picked answers so far for this test —
 * the full [{id, chosen}] list in pinned order, as the room
 * sends it — together with the display index they were on.
 * The caller has already validated every id against the pin,
 * every letter against the paper, and the position against
 * the paper's length; this only writes. The stored value is
 * the { answers, current } object, in the same `answers`
 * column — no new column, no new migration. Returns false
 * when there is no pin for this test — the row vanished
 * between the read and the write. The write is idempotent:
 * storing the same state twice writes the same value, so a
 * retried save is harmless.
 */
export async function saveWaecAnswers(
  userId: string,
  sessionKey: string,
  answers: WaecSubmittedAnswer[],
  current = 0,
): Promise<boolean> {
  if (!prisma) return false;
  const db = prisma;
  const position = Number.isInteger(current) && current >= 0 ? current : 0;
  const updated = await withDbRetry(() =>
    db.waecSession.updateMany({
      // Only a live pin: a save racing in after submission must
      // never resurrect or overwrite the closed session.
      where: { userId, sessionKey, expiresAt: { gt: new Date() } },
      data: { answers: { answers, current: position } as unknown as Prisma.InputJsonValue },
    }),
  );
  return updated.count > 0;
}

/**
 * The budget decision for opening one question, WITHOUT
 * recording anything — the read-only check a PREFETCH makes
 * (mirroring checkQuestionView from PR #62 on the JAMB side).
 * A prefetch only checks the budget, it never records a view,
 * so a prefetched question the student never opens costs
 * nothing: the view is recorded by the display fetch when the
 * student opens it. Returns null when there is no pin for this
 * test — the caller has already checked the pin, so that means
 * the row vanished between the two reads.
 */
export async function checkWaecQuestionView(
  userId: string,
  sessionKey: string,
  index: number,
): Promise<WaecViewBudgetDecision | null> {
  if (!prisma) return null;
  if (!Number.isInteger(index) || index < 0) return null;
  const db = prisma;
  // One retry when the connection died (see ./dbRetry), exactly
  // like the JAMB prefetch check: a prefetch is the read a flaky
  // free-tier connection most often kills, and a failed prefetch
  // only falls back to fetching on display.
  return withDbRetry(async () => {
    const row = await db.waecSession.findUnique({
      where: { userId_sessionKey: { userId, sessionKey } },
      select: { viewedIndices: true },
    });
    if (!row) return null;
    return checkWaecViewBudget(parseWaecViewedIndices(row.viewedIndices), index);
  });
}

/**
 * The budget decisions for a run of WAEC questions, WITHOUT
 * recording anything — for a run fetch (see
 * GET /api/waec/questions with indices=...). Fetching a run
 * records no views, exactly like a prefetch: the budget counts
 * questions actually opened, so the run only checks which of
 * its stems the student may be sent. Each stem's view is
 * recorded by the display fetch when the student opens that
 * question. Returns null when there is no pin for this test.
 * Read-only: the row is never written, so a run can never
 * spend a view on a question the student never opens — and
 * the stems past the budget are withheld from the response,
 * so a free user can never see an 11th stem by way of a run.
 */
/**
 * Record a RUN fetch's served stems as viewed, and return the
 * budget decisions. A run sends real stems to the browser, so
 * check-only accounting leaked (2026-12-12: viewedIndices stayed
 * 0 while a free student answered 15 — each new run checked
 * against an empty viewed list and passed). Served = viewed:
 * the allowed new indices are written to the row under an
 * advisory lock, so two racing runs cannot both spend the same
 * budget. Refused indices are never recorded. Returns null
 * when there is no pin.
 */
export async function recordWaecQuestionRun(
  userId: string,
  sessionKey: string,
  indices: number[],
): Promise<{ index: number; allowed: boolean; alreadyViewed: boolean }[] | null> {
  if (!prisma) return null;
  if (indices.some((index) => !Number.isInteger(index) || index < 0)) return null;
  const db = prisma;
  return withDbRetry(() =>
    db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`waec-view:${userId}:${sessionKey}`}))`;
      const row = await tx.waecSession.findUnique({
        where: { userId_sessionKey: { userId, sessionKey } },
        select: { viewedIndices: true },
      });
      if (!row) return null;
      const viewed = parseWaecViewedIndices(row.viewedIndices);
      const decisions = checkWaecRunBudget(viewed, indices);
      const next = [...viewed];
      for (const d of decisions) {
        if (d.allowed && !next.includes(d.index)) next.push(d.index);
      }
      next.sort((a, b) => a - b);
      if (next.length !== viewed.length) {
        await tx.waecSession.update({
          where: { userId_sessionKey: { userId, sessionKey } },
          data: { viewedIndices: next },
        });
      }
      return decisions;
    }),
  );
}

export async function checkWaecQuestionRun(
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
    const row = await db.waecSession.findUnique({
      where: { userId_sessionKey: { userId, sessionKey } },
      select: { viewedIndices: true },
    });
    if (!row) return null;
    return checkWaecRunBudget(parseWaecViewedIndices(row.viewedIndices), indices);
  });
}

/**
 * Record that this student opened one question of this test,
 * and say whether the view budget allows it — for a student
 * WITHOUT an active subscription (subscribers never call this:
 * the budget does not apply to them, and nothing is recorded).
 *
 * The viewed indices live on the WaecSession row, so the budget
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
 * the overspend would be one extra stem, not the whole paper.
 */
export async function recordWaecQuestionView(
  userId: string,
  sessionKey: string,
  index: number,
): Promise<WaecViewBudgetDecision | null> {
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
    const row = await db.waecSession.findUnique({
      where: { userId_sessionKey: { userId, sessionKey } },
      select: { viewedIndices: true },
    });
    if (!row) return null;
    const viewed = parseWaecViewedIndices(row.viewedIndices);
    const decision = checkWaecViewBudget(viewed, index);
    if (!decision.allowed || decision.alreadyViewed) return decision;
    await db.waecSession.update({
      where: { userId_sessionKey: { userId, sessionKey } },
      data: { viewedIndices: addWaecViewedIndex(viewed, index) },
    });
    return decision;
  });
}

/** The pinned WAEC test, as the server holds it. */
export interface WaecPin {
  userId: string;
  sessionKey: string;
  subjectSlug: string;
  year: number;
  /** The usable question ids, in the shuffled order this
   * student was given when the test started. */
  questionIds: string[];
  /** Timed or untimed, chosen before the test started. */
  timed: boolean;
  /** When a timed test ends (start + the paper's duration).
   * Null for an untimed test. */
  deadline: Date | null;
  /** The paper's timed-test length in minutes. */
  durationMin: number;
  expiresAt: Date;
}

/**
 * The pin for a WAEC test. Pure — no database, no re-shuffle:
 * it only records the shuffled ids the caller produced, the
 * timed choice, and the deadline for a timed test (start +
 * duration, so a slow tab or a refresh cannot stretch the
 * time). An untimed test has no deadline.
 */
export function waecPinFromTest(
  userId: string,
  sessionKey: string,
  subjectSlug: string,
  year: number,
  questionIds: string[],
  timed: boolean,
  durationMin: number,
  now = new Date(),
): WaecPin {
  return {
    userId,
    sessionKey,
    subjectSlug,
    year,
    questionIds: [...questionIds],
    timed,
    deadline: timed ? new Date(now.getTime() + durationMin * 60 * 1000) : null,
    durationMin,
    expiresAt: new Date(now.getTime() + WAEC_SESSION_TTL_MS),
  };
}

/**
 * Read a stored pin back into shape, or null when the row is
 * missing, expired, or does not hold a usable pin. A stored pin
 * is never trusted blindly: the question ids must be a
 * non-empty list of distinct strings, the timed flag a boolean,
 * and a timed pin must carry a deadline — otherwise the row is
 * treated as no pin at all.
 */
export function waecPinFromRow(
  row: {
    userId: unknown;
    sessionKey: unknown;
    subjectSlug: unknown;
    year: unknown;
    questionIds: unknown;
    timed: unknown;
    deadline: unknown;
    durationMin: unknown;
    expiresAt: unknown;
  },
  now = new Date(),
): WaecPin | null {
  if (typeof row.userId !== "string" || !row.userId) return null;
  if (typeof row.sessionKey !== "string" || !row.sessionKey) return null;
  if (typeof row.subjectSlug !== "string" || !row.subjectSlug) return null;
  if (typeof row.year !== "number" || !Number.isInteger(row.year)) return null;
  if (!(row.expiresAt instanceof Date) || row.expiresAt.getTime() <= now.getTime()) return null;
  if (!Array.isArray(row.questionIds) || row.questionIds.length === 0) return null;
  const seen = new Set<string>();
  for (const id of row.questionIds) {
    if (typeof id !== "string" || !id.trim() || seen.has(id)) return null;
    seen.add(id);
  }
  if (typeof row.timed !== "boolean") return null;
  if (row.timed) {
    if (!(row.deadline instanceof Date)) return null;
  } else if (row.deadline !== null && row.deadline !== undefined) {
    return null;
  }
  if (
    typeof row.durationMin !== "number" ||
    !Number.isInteger(row.durationMin) ||
    row.durationMin < 1
  ) {
    return null;
  }
  return {
    userId: row.userId,
    sessionKey: row.sessionKey,
    subjectSlug: row.subjectSlug,
    year: row.year,
    questionIds: row.questionIds as string[],
    timed: row.timed,
    deadline: (row.deadline as Date | null) ?? null,
    durationMin: row.durationMin,
    expiresAt: row.expiresAt,
  };
}

/** The stored row for this student and paper, valid or not. */
async function readWaecSessionRow(userId: string, sessionKey: string) {
  if (!prisma) return null;
  const db = prisma;
  // One retry when the connection died (see ./dbRetry): the pin
  // read is the first database call of every question fetch, so
  // it is the one a flaky free-tier connection most often kills.
  return withDbRetry(() =>
    db.waecSession.findUnique({
      where: { userId_sessionKey: { userId, sessionKey } },
    }),
  );
}

/** The live pin for this student and paper, or null when there
 * is none (first visit) or it has expired. Without a database
 * there is nowhere to pin to, so the answer is always null. */
export async function getWaecSession(
  userId: string,
  sessionKey: string,
  now = new Date(),
): Promise<WaecPin | null> {
  const row = await readWaecSessionRow(userId, sessionKey);
  if (!row) return null;
  return waecPinFromRow(row, now);
}

/**
 * Report a stored pin row that had to be replaced because it
 * was expired or did not hold a usable pin — the WAEC twin of
 * the ExamSession capture (see src/lib/examSession): the
 * question endpoint's deliberate 404 never alerts anyone, so
 * this capture is what makes a stuck account visible.
 */
function reportReplacedWaecPin(
  sessionKey: string,
  row: { expiresAt: unknown },
  now: Date,
  staleQuestionIds = 0,
): void {
  Sentry.captureMessage(
    "WaecSession pin row was expired or invalid and has been replaced",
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
 * The pinned ids that are no longer usable questions of the
 * current paper. A pin can be well-formed and unexpired yet
 * point at questions a corrected paper no longer holds, and
 * every stem fetch for such a pin 404s at the found-check.
 * Pure: the caller passes the paper's current usable ids —
 * the same list it would pin for a new test.
 */
export function waecPinStaleQuestionIds(
  pin: WaecPin,
  currentQuestionIds: string[],
): string[] {
  const current = new Set(currentQuestionIds);
  return pin.questionIds.filter((id) => !current.has(id));
}

/**
 * The pin for this test: the stored one when there is one,
 * otherwise a new pin from the shuffled ids just produced —
 * written first, then returned. The shuffle happens once, by
 * the caller, before this is called; this only records it. A
 * second visit pins nothing new: the stored pin wins, so the
 * shuffled order, the timed choice and the deadline never
 * change mid-test. Two visits racing to pin the same test both
 * get the one row that lands first (the unique key rejects the
 * second write, and the stored pin is read back instead) —
 * never two different tests for one paper. A stored row that
 * has expired or no longer holds a usable pin is REPLACED in
 * place (and reported to Sentry), exactly as the JAMB pin is
 * (see getOrCreateExamPin). The row records
 * whether the start was free (see freeStart in the schema): a
 * test started while subscribed is not a free start and never
 * counts towards the WAEC free-test limit (see
 * WAEC_FREE_TEST_LIMIT). Without a database the pin cannot be
 * stored, so the in-memory pin is returned and the question
 * fetches will report the test as unavailable (see
 * GET /api/waec/questions).
 */
export async function getOrCreateWaecSession(
  userId: string,
  sessionKey: string,
  subjectSlug: string,
  year: number,
  questionIds: string[],
  timed: boolean,
  durationMin: number,
  now = new Date(),
  subscribed = false,
): Promise<WaecPin | null> {
  const pin = waecPinFromTest(
    userId,
    sessionKey,
    subjectSlug,
    year,
    questionIds,
    timed,
    durationMin,
    now,
  );
  if (!prisma) return pin;
  const db = prisma;
  const data = {
    userId: pin.userId,
    sessionKey: pin.sessionKey,
    subjectSlug: pin.subjectSlug,
    year: pin.year,
    questionIds: pin.questionIds as unknown as Prisma.InputJsonValue,
    viewedIndices: [] as unknown as Prisma.InputJsonValue,
    answers: [] as unknown as Prisma.InputJsonValue,
    timed: pin.timed,
    deadline: pin.deadline,
    durationMin: pin.durationMin,
    expiresAt: pin.expiresAt,
    freeStart: !subscribed,
  };
  // A stored row that waecPinFromRow rejects — expired, or not
  // a usable pin — still holds the unique key, so creating a
  // fresh pin beside it can only fail, and returning the
  // in-memory pin would serve a test whose stems the question
  // endpoint can never find (every fetch 404s, instantly, for
  // that account and paper only). Replace the row in place
  // instead, exactly as the JAMB pin does (see
  // getOrCreateExamPin): the viewed indices and saved answers
  // reset with the pin — it is a new test.
  const replaceRow = async (
    row: { expiresAt: unknown; answers?: unknown },
    staleQuestionIds = 0,
  ): Promise<WaecPin> => {
    // A closed (submitted) session being replaced by a fresh
    // attempt is the normal retake path, not a fault.
    if (!isWaecSessionClosed(row.answers)) {
      reportReplacedWaecPin(sessionKey, row, now, staleQuestionIds);
    }
    const updated = await withDbRetry(() =>
      db.waecSession.update({
        where: { userId_sessionKey: { userId, sessionKey } },
        data,
      }),
    );
    return waecPinFromRow(updated, now) ?? pin;
  };
  // A stored pin is only reused when every id it holds is
  // still a usable question of the current paper: a
  // well-formed, unexpired pin pointing at questions the
  // paper no longer holds 404s every stem fetch, so it is
  // replaced exactly like an expired or invalid row.
  const reusablePin = (row: { expiresAt: unknown }): WaecPin | null => {
    const existing = waecPinFromRow(
      row as Parameters<typeof waecPinFromRow>[0],
      now,
    );
    if (!existing) return null;
    return waecPinStaleQuestionIds(existing, questionIds).length === 0
      ? existing
      : null;
  };
  const staleCount = (row: { expiresAt: unknown }): number => {
    const existing = waecPinFromRow(
      row as Parameters<typeof waecPinFromRow>[0],
      now,
    );
    return existing
      ? waecPinStaleQuestionIds(existing, questionIds).length
      : 0;
  };
  // Free-start race fix: same serialized count+write as the
  // JAMB pin (see getOrCreateExamPin), on the WAEC counter.
  if (!subscribed) {
    try {
      return await withDbRetry(() =>
        db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`free-start:waec:${userId}`}))`;
        const row = await tx.waecSession.findUnique({
          where: { userId_sessionKey: { userId, sessionKey } },
        });
        if (row) {
          const existing = reusablePin(row);
          if (existing) return existing;
          if ((row as { freeStart?: unknown }).freeStart !== true) {
            const count = await tx.waecSession.count({
              where: { userId, freeStart: true },
            });
            if (count >= WAEC_FREE_TEST_LIMIT) return null;
          }
          if (!isWaecSessionClosed(row.answers)) {
            reportReplacedWaecPin(sessionKey, row, now, staleCount(row));
          }
          const updated = await tx.waecSession.update({
            where: { userId_sessionKey: { userId, sessionKey } },
            data,
          });
          return waecPinFromRow(updated, now) ?? pin;
        }
        const count = await tx.waecSession.count({
          where: { userId, freeStart: true },
        });
        if (count >= WAEC_FREE_TEST_LIMIT) return null;
          await tx.waecSession.create({ data });
          return pin;
        }),
      );
    } catch (err) {
      if ((err as { code?: string })?.code !== "P2002") throw err;
      const raced = await readWaecSessionRow(userId, sessionKey);
      if (!raced) return pin;
      const existing = reusablePin(raced);
      return existing ?? replaceRow(raced, staleCount(raced));
    }
  }
  const row = await readWaecSessionRow(userId, sessionKey);
  if (row) {
    const existing = reusablePin(row);
    if (existing) return existing;
    return replaceRow(row, staleCount(row));
  }
  try {
    await db.waecSession.create({ data });
  } catch (err) {
    // The unique key fired: another visit pinned this test
    // first. The stored pin is the test for this paper — read
    // it back instead of failing. If even that row is expired
    // or invalid, replace it as above rather than returning a
    // pin that was never stored.
    if ((err as { code?: string })?.code === "P2002") {
      const raced = await readWaecSessionRow(userId, sessionKey);
      if (!raced) return pin;
      const existing = reusablePin(raced);
      return existing ?? replaceRow(raced, staleCount(raced));
    }
    throw err;
  }
  return pin;
}

/**
 * The question at one index of this student's pinned WAEC test,
 * or null when there is no pin, the pin has expired, or the
 * index is outside it. The caller looks the stem up by this id
 * in the bank — the index is the only thing the browser ever
 * sends, so no question outside the pinned test can be asked for.
 */
export async function getWaecPinnedQuestion(
  userId: string,
  sessionKey: string,
  index: number,
  now = new Date(),
): Promise<{
  id: string;
  subjectSlug: string;
  year: number;
} | null> {
  if (!Number.isInteger(index) || index < 0) return null;
  const pin = await getWaecSession(userId, sessionKey, now);
  if (!pin) return null;
  if (index >= pin.questionIds.length) return null;
  return {
    id: pin.questionIds[index],
    subjectSlug: pin.subjectSlug,
    year: pin.year,
  };
}

/**
 * The questions at a run of indices of this student's pinned
 * WAEC test — the run fetch (see GET /api/waec/questions with
 * indices=...), resolved against the pin in one read. Each
 * entry names the question id at that index, in request order,
 * with the paper they came from; the caller looks the stems up
 * by id in the paper. Null when there is no pin, the pin has
 * expired, or ANY index is outside the test: a run is served
 * whole or not at all, and the response never says which index
 * was wrong — the same one-message rule as the single-question
 * fetch above. The indices are the only thing the browser
 * sends, so no question outside the pinned test can be asked
 * for, in a run any more than one at a time.
 */
export async function getWaecPinnedQuestions(
  userId: string,
  sessionKey: string,
  indices: number[],
  now = new Date(),
): Promise<{
  subjectSlug: string;
  year: number;
  questions: { index: number; id: string }[];
} | null> {
  if (indices.some((index) => !Number.isInteger(index) || index < 0)) return null;
  const pin = await getWaecSession(userId, sessionKey, now);
  if (!pin) return null;
  if (indices.some((index) => index >= pin.questionIds.length)) return null;
  return {
    subjectSlug: pin.subjectSlug,
    year: pin.year,
    questions: indices.map((index) => ({ index, id: pin.questionIds[index] })),
  };
}


/**
 * Whether a stored answers value carries the closed marker
 * closeWaecSession writes. Pure.
 */
export function isWaecSessionClosed(value: unknown): boolean {
  return Boolean(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      (value as { submitted?: unknown }).submitted === true,
  );
}

/**
 * Close a WAEC session after submission: the attempt is over,
 * so the pin must never resume. The row is kept (it records
 * the free start for the limit) but expired at once and marked
 * submitted in the answers column, so getWaecSession reads it
 * as no pin, question fetches 404, saves cannot land, and the
 * next visit to the paper shows the Timed/Untimed choice and
 * pins a FRESH attempt with a new shuffle. Replacing a closed
 * row is normal, not a fault — getOrCreateWaecSession does it
 * silently, without the Sentry warning expired/invalid rows get.
 */
export async function closeWaecSession(
  userId: string,
  sessionKey: string,
  now = new Date(),
): Promise<boolean> {
  if (!prisma) return false;
  const db = prisma;
  const row = await readWaecSessionRow(userId, sessionKey);
  if (!row) return false;
  const stored =
    row.answers && typeof row.answers === "object" && !Array.isArray(row.answers)
      ? (row.answers as Record<string, unknown>)
      : { answers: Array.isArray(row.answers) ? row.answers : [], current: 0 };
  const updated = await withDbRetry(() =>
    db.waecSession.updateMany({
      where: { userId, sessionKey },
      data: {
        expiresAt: now,
        answers: { ...stored, submitted: true } as unknown as Prisma.InputJsonValue,
      },
    }),
  );
  return updated.count > 0;
}

/**
 * How many free WAEC tests this student has started: their
 * WaecSession rows flagged freeStart — and ONLY WaecSession
 * rows. A JAMB ExamSession row is never counted here, and a
 * WaecSession row is never counted by the JAMB limit (see
 * countFreeTestStarts in ./freeTestLimit). Without a database
 * there is nowhere to count, so 0.
 */
export async function countWaecFreeTestStarts(userId: string): Promise<number> {
  if (!prisma) return 0;
  return prisma.waecSession.count({ where: { userId, freeStart: true } });
}

/**
 * Whether this student has used up their free WAEC tests: only
 * an unpaid account can be limited — a subscriber is never
 * refused — and only once they have already started
 * WAEC_FREE_TEST_LIMIT free WAEC tests. The caller passes the
 * subscription the page already looked up, so no second
 * subscription read is needed. Two new tests started at the
 * same instant could both pass while the count sits at 4 — the
 * overspend is one extra test, and the next start is refused.
 */
export async function waecFreeTestLimitReached(
  userId: string,
  subscribed: boolean,
): Promise<boolean> {
  if (subscribed) return false;
  return (await countWaecFreeTestStarts(userId)) >= WAEC_FREE_TEST_LIMIT;
}
