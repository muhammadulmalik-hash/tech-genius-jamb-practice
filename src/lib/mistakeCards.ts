/**
 * Mistake Cards (strategy §2.6) — flashcards auto-generated from
 * the student's OWN wrong answers: question on the front, correct
 * answer + the bank's explanation ("why") on the back, resurfaced
 * on a spaced-repetition ladder, know / don't-know.
 *
 * Where cards come from — and the leak rule:
 *  - A card exists only for a question the student actually
 *    ANSWERED and got wrong in a saved mock/practice attempt.
 *    Unanswered questions never become cards: showing their
 *    correct answer would hand over questions the student never
 *    reached.
 *  - For a student WITHOUT an active subscription, only the
 *    first FREE_ANSWERS answered questions of each attempt count
 *    — the same cap the results review and retry room enforce
 *    (see freeRetryQuestions in src/lib/mistakes.ts). This matters
 *    most for a lapsed subscriber: their history holds full
 *    180-question attempts, and cards must not become a back door
 *    to every answer in them. Subscribers' whole history counts.
 *  - The most recent answer to a question decides: get it right
 *    in a later test and the card retires (the gap is closed);
 *    get it wrong again and it returns. One card per question,
 *    however many times it was missed.
 *
 * Curated decks (novel facts, synonyms, formulae — §2.6) are NOT
 * built here, deliberately: the only structured question data
 * for those is the exam bank itself, and turning bank questions
 * the student never answered into cards would leak answers past
 * the free cap. The Wounds to Wings retelling is prose, not
 * fact/answer pairs; authoring a deck from it is content work
 * for its own slice. Mistake-only is the honest v1.
 *
 * Scheduling: a simple, explainable ladder rather than SM-2
 * ease factors — "know" moves the card to the next interval
 * (1, 3, 7, 16, 35, then 75 days, where it stays), "don't know"
 * resets it to tomorrow and counts a lapse. Students can be told
 * exactly when a card returns; nothing is a black box.
 *
 * Daily session: due cards first (most overdue first), then
 * never-reviewed cards (most recently missed first — fresh gaps
 * while the test is still in mind), capped at
 * DAILY_SESSION_LIMIT so a session is ~5 minutes, not a second
 * exam. Cards not yet due are not shown early: spacing is the
 * point.
 *
 * Pure: no database, no React. The page/API load attempts and
 * saved card states and hand plain data in.
 */

import { FREE_ANSWERS } from "./jamb";

/** Cards in one daily session (~5 minutes at ~15s a card). */
export const DAILY_SESSION_LIMIT = 20;

/** Spaced-repetition ladder, in days, indexed by consecutive
 * "know" reviews. The last interval repeats. */
export const REVIEW_INTERVALS_DAYS = [1, 3, 7, 16, 35, 75] as const;

const DAY_MS = 24 * 60 * 60 * 1000;

/** One mistake card: the question as the student last missed it. */
export interface MistakeCard {
  questionId: string;
  subject: string;
  topic: string;
  question: string;
  options: string[];
  /** Index of the correct option. */
  answer: number;
  /** Index the student chose when they last missed it. */
  chosen: number;
  /** The bank's explanation, when the saved question carries
   * one; null otherwise (the back then shows the answer only —
   * never an invented "why"). */
  explanation: string | null;
  image: string | null;
  /** When the student last missed it (epoch ms; 0 unknown). */
  lastMissedAt: number;
  /** How many saved attempts they have missed it in. */
  timesMissed: number;
}

/** Saved scheduling state for one card (one row per student +
 * question; see MistakeCardState in prisma/schema.prisma). */
export interface CardReviewState {
  questionId: string;
  /** Consecutive "know" reviews; indexes the ladder. */
  repetitions: number;
  /** Interval applied at the last review, in days. */
  intervalDays: number;
  /** Times the student said "don't know". */
  lapses: number;
  /** When the card next becomes due (epoch ms). */
  dueAt: number;
  lastReviewedAt: number | null;
}

/** A card joined with its scheduling state for a session. */
export interface SessionCard extends MistakeCard {
  state: CardReviewState | null;
  /** True when never reviewed (no saved state). */
  isNew: boolean;
  /** True when due now (new cards count as due). */
  due: boolean;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function attemptTime(a: { createdAt?: Date | string | number | null }): number {
  if (a.createdAt instanceof Date) return a.createdAt.getTime();
  if (typeof a.createdAt === "number") return a.createdAt;
  if (typeof a.createdAt === "string") {
    const t = Date.parse(a.createdAt);
    return Number.isNaN(t) ? 0 : t;
  }
  return 0;
}

/** The slice of a saved Attempt row cards are derived from. */
export interface CardAttemptLike {
  questions: unknown;
  answers: unknown;
  createdAt?: Date | string | number | null;
}

interface SeenAnswer {
  card: Omit<MistakeCard, "timesMissed"> | null; // null = last answer was correct
  timesMissed: number;
}

/**
 * Derive the student's current mistake cards from saved
 * attempts, oldest first. `subscribed` applies the free cap per
 * attempt (see header). Malformed saved questions are skipped,
 * never thrown on; a question whose options/answer cannot be
 * trusted makes no card (a card with a wrong back is worse than
 * no card).
 */
export function mistakeCardsFromAttempts(
  attempts: CardAttemptLike[],
  options: { subscribed: boolean },
): MistakeCard[] {
  const ordered = attempts
    .map((a, i) => ({ a, i, t: attemptTime(a) }))
    .sort((x, y) => x.t - y.t || x.i - y.i);
  const seen = new Map<string, SeenAnswer>();

  for (const { a, t } of ordered) {
    if (!Array.isArray(a.questions) || !Array.isArray(a.answers)) continue;
    const answers: unknown[] = a.answers;
    let answeredCount = 0;
    a.questions.forEach((raw, i) => {
      if (!isRecord(raw)) return;
      const chosen = answers[i];
      // Only answered questions are evidence — and only they
      // consume the free cap, exactly as in the review room.
      if (typeof chosen !== "number" || !Number.isInteger(chosen)) return;
      answeredCount += 1;
      if (!options.subscribed && answeredCount > FREE_ANSWERS) return;

      const { id, answer, subject, topic, question, options: opts, explanation, image } = raw;
      if (typeof id !== "string" || !id) return;
      if (typeof answer !== "number" || !Number.isInteger(answer)) return;
      if (typeof subject !== "string" || !subject) return;
      if (typeof question !== "string" || !question.trim()) return;
      if (
        !Array.isArray(opts) ||
        opts.length < 2 ||
        !opts.every((o) => typeof o === "string") ||
        answer < 0 ||
        answer >= opts.length ||
        chosen < 0 ||
        chosen >= opts.length
      ) {
        return;
      }

      const prior = seen.get(id);
      if (chosen === answer) {
        // Gap closed: retire the card, keep the miss count in
        // case it is missed again later.
        seen.set(id, { card: null, timesMissed: prior?.timesMissed ?? 0 });
        return;
      }
      seen.set(id, {
        card: {
          questionId: id,
          subject,
          topic: typeof topic === "string" && topic.trim() ? topic : "General",
          question,
          options: [...(opts as string[])],
          answer,
          chosen,
          explanation:
            typeof explanation === "string" && explanation.trim() ? explanation : null,
          image: typeof image === "string" && image ? image : null,
          lastMissedAt: t,
        },
        timesMissed: (prior?.timesMissed ?? 0) + 1,
      });
    });
  }

  return [...seen.values()]
    .filter((s): s is { card: NonNullable<SeenAnswer["card"]>; timesMissed: number } => s.card !== null)
    .map((s) => ({ ...s.card, timesMissed: s.timesMissed }))
    .sort((x, y) => y.lastMissedAt - x.lastMissedAt || x.questionId.localeCompare(y.questionId));
}

/**
 * Apply one review to a card's state. "know" climbs the ladder;
 * "don't know" resets to the first interval (tomorrow) and adds
 * a lapse. Pure — the caller persists the returned state.
 */
export function scheduleReview(
  previous: CardReviewState | null,
  questionId: string,
  known: boolean,
  now: number,
): CardReviewState {
  if (!known) {
    return {
      questionId,
      repetitions: 0,
      intervalDays: REVIEW_INTERVALS_DAYS[0],
      lapses: (previous?.lapses ?? 0) + 1,
      dueAt: now + REVIEW_INTERVALS_DAYS[0] * DAY_MS,
      lastReviewedAt: now,
    };
  }
  const repetitions = (previous?.repetitions ?? 0) + 1;
  const intervalDays =
    REVIEW_INTERVALS_DAYS[Math.min(repetitions - 1, REVIEW_INTERVALS_DAYS.length - 1)];
  return {
    questionId,
    repetitions,
    intervalDays,
    lapses: previous?.lapses ?? 0,
    dueAt: now + intervalDays * DAY_MS,
    lastReviewedAt: now,
  };
}

/**
 * Build today's session: due reviewed cards (most overdue
 * first), then new cards (most recently missed first), capped
 * at `limit`. Also returns the counts the page needs to be
 * honest about what is waiting beyond today.
 */
export function buildDailySession(
  cards: MistakeCard[],
  states: CardReviewState[],
  now: number,
  limit: number = DAILY_SESSION_LIMIT,
): {
  session: SessionCard[];
  totalCards: number;
  dueCount: number;
  newCount: number;
  /** Cards scheduled for a future day (not shown early). */
  upcomingCount: number;
  /** Due/new cards beyond today's cap. */
  waitingBeyondToday: number;
} {
  const stateById = new Map(states.map((s) => [s.questionId, s]));
  const joined: SessionCard[] = cards.map((card) => {
    const state = stateById.get(card.questionId) ?? null;
    return { ...card, state, isNew: state === null, due: state === null || state.dueAt <= now };
  });
  const dueReviewed = joined
    .filter((c) => !c.isNew && c.due)
    .sort((x, y) => (x.state?.dueAt ?? 0) - (y.state?.dueAt ?? 0));
  const fresh = joined
    .filter((c) => c.isNew)
    .sort((x, y) => y.lastMissedAt - x.lastMissedAt || x.questionId.localeCompare(y.questionId));
  const queue = [...dueReviewed, ...fresh];
  return {
    session: queue.slice(0, Math.max(0, limit)),
    totalCards: joined.length,
    dueCount: dueReviewed.length,
    newCount: fresh.length,
    upcomingCount: joined.filter((c) => !c.due).length,
    waitingBeyondToday: Math.max(0, queue.length - limit),
  };
}
