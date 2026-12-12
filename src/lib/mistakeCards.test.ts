import { describe, expect, it } from "vitest";
import {
  DAILY_SESSION_LIMIT,
  REVIEW_INTERVALS_DAYS,
  buildDailySession,
  mistakeCardsFromAttempts,
  scheduleReview,
  type CardAttemptLike,
  type CardReviewState,
  type MistakeCard,
} from "./mistakeCards";

const NOW = Date.UTC(2026, 11, 12);
const DAY = 24 * 60 * 60 * 1000;

function q(id: string, answer = 1, extra: Record<string, unknown> = {}) {
  return {
    id,
    subject: "biology",
    topic: "Ecology",
    question: `Question ${id}?`,
    options: ["a", "b", "c", "d"],
    answer,
    explanation: `Why ${id}`,
    ...extra,
  };
}

function attempt(
  questions: unknown[],
  answers: (number | null)[],
  at: number = NOW - DAY,
): CardAttemptLike {
  return { questions, answers, createdAt: new Date(at) };
}

describe("mistakeCardsFromAttempts", () => {
  it("makes cards only from answered-and-wrong questions", () => {
    const cards = mistakeCardsFromAttempts(
      [attempt([q("a"), q("b"), q("c")], [0, 1, null])], // wrong, right, unanswered
      { subscribed: true },
    );
    expect(cards.map((c) => c.questionId)).toEqual(["a"]);
    expect(cards[0]).toMatchObject({ answer: 1, chosen: 0, explanation: "Why a" });
  });

  it("retires a card when the question is later answered correctly", () => {
    const cards = mistakeCardsFromAttempts(
      [attempt([q("a")], [0], NOW - 2 * DAY), attempt([q("a")], [1], NOW - DAY)],
      { subscribed: true },
    );
    expect(cards).toEqual([]);
  });

  it("one card per question, counting repeat misses, latest miss wins", () => {
    const cards = mistakeCardsFromAttempts(
      [
        attempt([q("a")], [0], NOW - 3 * DAY),
        attempt([q("a")], [1], NOW - 2 * DAY),
        attempt([q("a")], [2], NOW - DAY),
      ],
      { subscribed: true },
    );
    expect(cards).toHaveLength(1);
    expect(cards[0].timesMissed).toBe(2);
    expect(cards[0].chosen).toBe(2);
    expect(cards[0].lastMissedAt).toBe(NOW - DAY);
  });

  it("free cap: an unpaid student gets cards only from their first 10 answered per attempt", () => {
    // A lapsed subscriber's full attempt: 15 answered, all wrong.
    const questions = Array.from({ length: 15 }, (_, i) => q(`q${i}`));
    const answers = Array.from({ length: 15 }, () => 0);
    const unpaid = mistakeCardsFromAttempts([attempt(questions, answers)], {
      subscribed: false,
    });
    expect(unpaid).toHaveLength(10);
    expect(unpaid.map((c) => c.questionId)).not.toContain("q10");
    const paid = mistakeCardsFromAttempts([attempt(questions, answers)], {
      subscribed: true,
    });
    expect(paid).toHaveLength(15);
  });

  it("unanswered questions do not consume the free cap", () => {
    const questions = [q("skip"), ...Array.from({ length: 10 }, (_, i) => q(`q${i}`))];
    const answers = [null, ...Array.from({ length: 10 }, () => 0)];
    const cards = mistakeCardsFromAttempts([attempt(questions, answers)], {
      subscribed: false,
    });
    expect(cards).toHaveLength(10);
  });

  it("skips malformed saved questions instead of making untrustworthy cards", () => {
    const cards = mistakeCardsFromAttempts(
      [
        attempt(
          [
            q("ok"),
            q("bad-answer", 9),
            { id: "no-options", subject: "biology", question: "?", answer: 0 },
            "junk",
          ],
          [0, 0, 0, 0],
        ),
        { questions: "nope", answers: [] },
      ],
      { subscribed: true },
    );
    expect(cards.map((c) => c.questionId)).toEqual(["ok"]);
  });

  it("a card without an explanation says so (null), never invents a why", () => {
    const cards = mistakeCardsFromAttempts(
      [attempt([q("a", 1, { explanation: undefined })], [0])],
      { subscribed: true },
    );
    expect(cards[0].explanation).toBeNull();
  });
});

describe("scheduleReview", () => {
  it("know climbs the ladder and stays at the top interval", () => {
    let state: CardReviewState | null = null;
    const intervals: number[] = [];
    for (let i = 0; i < REVIEW_INTERVALS_DAYS.length + 2; i++) {
      state = scheduleReview(state, "a", true, NOW);
      intervals.push(state.intervalDays);
    }
    expect(intervals).toEqual([...REVIEW_INTERVALS_DAYS, 75, 75]);
    expect(state!.dueAt).toBe(NOW + 75 * DAY);
  });

  it("don't know resets to tomorrow and counts a lapse", () => {
    const climbed = scheduleReview(scheduleReview(null, "a", true, NOW), "a", true, NOW);
    const reset = scheduleReview(climbed, "a", false, NOW);
    expect(reset).toMatchObject({ repetitions: 0, intervalDays: 1, lapses: 1 });
    expect(reset.dueAt).toBe(NOW + DAY);
    // Climbing again starts from the first interval.
    expect(scheduleReview(reset, "a", true, NOW).intervalDays).toBe(1);
  });
});

function card(id: string, lastMissedAt: number): MistakeCard {
  return {
    questionId: id,
    subject: "biology",
    topic: "Ecology",
    question: `Question ${id}?`,
    options: ["a", "b"],
    answer: 1,
    chosen: 0,
    explanation: null,
    image: null,
    lastMissedAt,
    timesMissed: 1,
  };
}

describe("buildDailySession", () => {
  it("due cards first (most overdue first), then new, future cards held back", () => {
    const cards = [card("new1", NOW - DAY), card("due1", NOW - 9 * DAY), card("due2", NOW - 9 * DAY), card("future", NOW - 9 * DAY)];
    const states: CardReviewState[] = [
      { questionId: "due1", repetitions: 1, intervalDays: 1, lapses: 0, dueAt: NOW - DAY, lastReviewedAt: NOW - 2 * DAY },
      { questionId: "due2", repetitions: 2, intervalDays: 3, lapses: 0, dueAt: NOW - 3 * DAY, lastReviewedAt: NOW - 6 * DAY },
      { questionId: "future", repetitions: 3, intervalDays: 7, lapses: 0, dueAt: NOW + 4 * DAY, lastReviewedAt: NOW - 3 * DAY },
    ];
    const s = buildDailySession(cards, states, NOW);
    expect(s.session.map((c) => c.questionId)).toEqual(["due2", "due1", "new1"]);
    expect(s).toMatchObject({ totalCards: 4, dueCount: 2, newCount: 1, upcomingCount: 1, waitingBeyondToday: 0 });
  });

  it("caps the session and reports what waits beyond today", () => {
    const cards = Array.from({ length: 35 }, (_, i) => card(`c${i}`, NOW - i * 1000));
    const s = buildDailySession(cards, [], NOW);
    expect(s.session).toHaveLength(DAILY_SESSION_LIMIT);
    expect(s.waitingBeyondToday).toBe(35 - DAILY_SESSION_LIMIT);
    // Most recently missed first among new cards.
    expect(s.session[0].questionId).toBe("c0");
  });

  it("empty deck is an empty session, not an error", () => {
    const s = buildDailySession([], [], NOW);
    expect(s.session).toEqual([]);
    expect(s.totalCards).toBe(0);
  });
});
