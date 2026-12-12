import { describe, expect, it } from "vitest";
import {
  projectedMovement,
  summariseProgress,
  weakTopics,
  type AttemptLike,
} from "./progressSummary";

const at = (isoDay: string) => new Date(`${isoDay}T12:00:00Z`);
const NOW = at("2026-12-12");

function attempt(overrides: Partial<AttemptLike> = {}): AttemptLike {
  return {
    mode: "practice",
    title: "Biology practice",
    totalScore: 30,
    totalPossible: 100,
    correct: 12,
    total: 40,
    breakdown: [{ subject: "biology", correct: 12, total: 40, score: 30 }],
    answers: Array.from({ length: 40 }, (_, i) => i % 4),
    questions: Array.from({ length: 40 }, () => ({
      topic: "Ecology",
      subject: "biology",
      answer: 0,
      question: "SECRET STEM",
      options: ["a", "b", "c", "d"],
      explanation: "SECRET EXPLANATION",
    })),
    createdAt: at("2026-12-11"),
    ...overrides,
  };
}

describe("projectedMovement", () => {
  it("only mocks project; practice scores never dress up as a projection", () => {
    expect(projectedMovement([attempt()])).toBeNull();
  });

  it("latest vs previous mock, scaled to /400", () => {
    const movement = projectedMovement([
      attempt({ mode: "mock", totalScore: 220, totalPossible: 400, createdAt: at("2026-12-01") }),
      attempt({ mode: "mock", totalScore: 248, totalPossible: 400, createdAt: at("2026-12-10") }),
      attempt({ mode: "practice", totalScore: 99, totalPossible: 100, createdAt: at("2026-12-11") }),
    ]);
    expect(movement).toEqual({ latest: 248, previous: 220, delta: 28, mockCount: 2 });
  });

  it("one mock: movement is null, not zero", () => {
    const movement = projectedMovement([
      attempt({ mode: "mock", totalScore: 200, totalPossible: 400 }),
    ]);
    expect(movement?.delta).toBeNull();
    expect(movement?.previous).toBeNull();
  });
});

describe("weakTopics", () => {
  it("names weakest topics on evidence, with counts only", () => {
    const topics = weakTopics([attempt()]);
    // 40 Ecology questions, answers cycle 0..3, correct is 0 → 10/40.
    expect(topics).toEqual([
      { topic: "Ecology", subject: "biology", attempted: 40, correct: 10, accuracyPct: 25 },
    ]);
  });

  it("a topic needs at least 3 answered questions to be called weak", () => {
    const small = attempt({
      answers: [1, 1],
      questions: [
        { topic: "Genetics", subject: "biology", answer: 0 },
        { topic: "Genetics", subject: "biology", answer: 0 },
      ],
    });
    expect(weakTopics([small])).toEqual([]);
  });

  it("unanswered questions are not evidence", () => {
    const blank = attempt({
      answers: [null, null, null, null],
      questions: Array.from({ length: 4 }, () => ({
        topic: "Genetics",
        subject: "biology",
        answer: 0,
      })),
    });
    expect(weakTopics([blank])).toEqual([]);
  });
});

describe("summariseProgress privacy shape", () => {
  it("emits aggregates only — no stems, answers, explanations or emails", () => {
    const summary = summariseProgress(
      [
        attempt({ mode: "mock", totalScore: 248, totalPossible: 400, createdAt: at("2026-12-10") }),
        attempt({ createdAt: at("2026-12-11") }),
        attempt({ createdAt: at("2026-11-01") }),
      ],
      NOW,
      [{ kind: "waec", answeredCount: 30, at: at("2026-12-12") }],
    );
    expect(Object.keys(summary).sort()).toEqual(
      [
        "lastActiveAt",
        "projected",
        "sessionsLast28Days",
        "sessionsLast7Days",
        "streak",
        "totalSessions",
        "weakTopics",
      ].sort(),
    );
    const serialised = JSON.stringify(summary);
    expect(serialised).not.toContain("SECRET");
    expect(serialised).not.toContain("options");
    expect(serialised).not.toContain("explanation");
    expect(summary.sessionsLast7Days).toBe(3);
    expect(summary.sessionsLast28Days).toBe(3);
    expect(summary.totalSessions).toBe(4);
    expect(summary.streak.status).toBe("active-today"); // WAEC session today counts
    expect(summary.projected?.latest).toBe(248);
  });
});
