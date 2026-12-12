import { describe, expect, it } from "vitest";
import {
  MIN_ANSWERS_PER_SUBJECT,
  buildForecast,
  marksPerQuestion,
  projectWaecGrades,
  roundTo5,
  timedAnswersFromAttempts,
  waecGradeForPercent,
  wilsonInterval,
  type TimedAnswer,
} from "./forecast";

const SUBJECTS = ["english", "biology", "chemistry", "physics"];
const NOW = Date.UTC(2026, 11, 12);
const DAY = 24 * 60 * 60 * 1000;

/** n distinct answers in a subject, `correct` of them right. */
function answers(
  subject: string,
  n: number,
  correct: number,
  at: number = NOW - DAY,
  topic = "Topic A",
  idPrefix = subject,
): TimedAnswer[] {
  return Array.from({ length: n }, (_, i) => ({
    questionId: `${idPrefix}-${i}`,
    subject,
    topic,
    correct: i < correct,
    at,
  }));
}

function fullHistory(perSubject: [number, number][], at = NOW - DAY): TimedAnswer[] {
  return SUBJECTS.flatMap((s, i) => answers(s, perSubject[i][0], perSubject[i][1], at));
}

describe("wilsonInterval", () => {
  it("is the whole range with no answers", () => {
    expect(wilsonInterval(0, 0)).toEqual([0, 1]);
  });
  it("narrows as the sample grows and always contains the accuracy", () => {
    const [loS, hiS] = wilsonInterval(15, 20);
    const [loL, hiL] = wilsonInterval(150, 200);
    expect(loS).toBeLessThan(0.75);
    expect(hiS).toBeGreaterThan(0.75);
    expect(hiL - loL).toBeLessThan(hiS - loS);
  });
  it("never leaves 0..1 at the extremes", () => {
    expect(wilsonInterval(20, 20)[1]).toBeLessThanOrEqual(1);
    expect(wilsonInterval(0, 20)[0]).toBeGreaterThanOrEqual(0);
  });
});

describe("buildForecast insufficient data", () => {
  it("refuses to project from a handful of answers and says what is needed", () => {
    const f = buildForecast(SUBJECTS, answers("english", 10, 9), { now: NOW });
    expect(f.status).toBe("insufficient-data");
    expect(f.projected).toBeNull();
    expect(f.low).toBeNull();
    expect(f.confidence).toBeNull();
    expect(f.subjects[0].answersNeeded).toBe(MIN_ANSWERS_PER_SUBJECT - 10);
    expect(f.subjects[1].answersNeeded).toBe(MIN_ANSWERS_PER_SUBJECT);
  });

  it("one thin subject blocks the whole projection (no guessing the fourth)", () => {
    const history = [
      ...answers("english", 60, 45),
      ...answers("biology", 40, 30),
      ...answers("chemistry", 40, 30),
      ...answers("physics", 19, 19),
    ];
    const f = buildForecast(SUBJECTS, history, { now: NOW });
    expect(f.status).toBe("insufficient-data");
    expect(f.subjects[3].projected).toBeNull();
    expect(f.subjects[0].projected).toBe(75);
  });

  it("still reports the marks-lost ledger while insufficient", () => {
    const f = buildForecast(SUBJECTS, answers("biology", 8, 3, NOW - DAY, "Ecology"), {
      now: NOW,
    });
    expect(f.marksLost).toEqual([
      { subject: "biology", topic: "Ecology", answered: 8, wrong: 5, marksLost: 13 },
    ]);
    expect(f.totalMarksLost).toBe(13);
  });
});

describe("buildForecast ready", () => {
  it("projects /400 rounded to nearest 5 with a containing range", () => {
    // 75% everywhere -> 75 x4 = 300.
    const f = buildForecast(SUBJECTS, fullHistory([[60, 45], [40, 30], [40, 30], [40, 30]]), {
      now: NOW,
    });
    expect(f.status).toBe("ready");
    expect(f.projected).toBe(300);
    expect(f.low!).toBeLessThan(300);
    expect(f.high!).toBeGreaterThan(300);
    expect(f.low! % 5).toBe(0);
    expect(f.high! % 5).toBe(0);
  });

  it("range narrows with more evidence at the same accuracy", () => {
    const small = buildForecast(SUBJECTS, fullHistory([[20, 15], [20, 15], [20, 15], [20, 15]]), {
      now: NOW,
    });
    const large = buildForecast(
      SUBJECTS,
      fullHistory([[200, 150], [200, 150], [200, 150], [200, 150]]),
      { now: NOW },
    );
    expect(large.high! - large.low!).toBeLessThan(small.high! - small.low!);
    expect(small.confidence).toBe("low");
    expect(large.confidence).toBe("high");
  });

  it("counts only the latest answer per distinct question", () => {
    const history = fullHistory([[20, 10], [20, 10], [20, 10], [20, 10]]);
    // Re-answer every question correctly later: accuracy -> 100%.
    const redo = history.map((a) => ({ ...a, correct: true, at: NOW }));
    const f = buildForecast(SUBJECTS, [...history, ...redo], { now: NOW });
    expect(f.subjects[0].answered).toBe(20);
    expect(f.projected).toBe(400);
    // And the reverse: a later wrong answer replaces a right one.
    const slip = history.map((a) => ({ ...a, correct: false, at: NOW }));
    expect(buildForecast(SUBJECTS, [...history, ...slip], { now: NOW }).projected).toBe(0);
  });

  it("ignores answers in subjects outside the four", () => {
    const history = [
      ...fullHistory([[20, 20], [20, 20], [20, 20], [20, 20]]),
      ...answers("government", 40, 0),
    ];
    expect(buildForecast(SUBJECTS, history, { now: NOW }).projected).toBe(400);
  });

  it("flags imbalance and names weakest/strongest", () => {
    const f = buildForecast(SUBJECTS, fullHistory([[60, 57], [40, 36], [40, 32], [40, 16]]), {
      now: NOW,
    });
    expect(f.balance).toEqual({
      weakest: "physics",
      strongest: "english",
      gap: 55,
      imbalanced: true,
    });
  });

  it("topic coverage caps confidence: deep but narrow is not high", () => {
    const history = fullHistory([[100, 80], [100, 80], [100, 80], [100, 80]]);
    const narrow = buildForecast(SUBJECTS, history, {
      now: NOW,
      bankTopicCounts: { english: 40, biology: 40, chemistry: 40, physics: 40 },
    });
    expect(narrow.confidence).toBe("low"); // 1 of 40 topics each
    expect(narrow.subjects[0].topicCoverage).toBeCloseTo(1 / 40);
  });
});

describe("movement", () => {
  it("reports change vs the projection from before the window", () => {
    const old = fullHistory([[20, 10], [20, 10], [20, 10], [20, 10]], NOW - 14 * DAY);
    // This week: 20 fresh questions per subject, all correct.
    const fresh = SUBJECTS.flatMap((s) =>
      answers(s, 20, 20, NOW - DAY, "Topic A", `${s}-new`),
    );
    const f = buildForecast(SUBJECTS, [...old, ...fresh], { now: NOW });
    // Before: 50% -> 200. Now: 75% -> 300. Movement +100.
    expect(f.movement).toBe(100);
  });

  it("is null without enough older history — no manufactured progress", () => {
    const f = buildForecast(SUBJECTS, fullHistory([[40, 30], [40, 30], [40, 30], [40, 30]]), {
      now: NOW,
    });
    expect(f.movement).toBeNull();
  });
});

describe("marks-lost ledger", () => {
  it("ranks topics by marks lost, English questions worth less", () => {
    const history = [
      ...answers("english", 12, 0, NOW - DAY, "Antonyms"), // 12 x 1.67 = 20
      ...answers("biology", 10, 1, NOW - DAY, "Ecology"), // 9 x 2.5 = 23 (rounded)
      ...answers("chemistry", 10, 8, NOW - DAY, "Acids"), // 2 x 2.5 = 5
    ];
    const f = buildForecast(SUBJECTS, history, { now: NOW });
    expect(f.marksLost.map((e) => e.topic)).toEqual(["Ecology", "Antonyms", "Acids"]);
    expect(f.totalMarksLost).toBe(23 + 20 + 5);
    expect(marksPerQuestion("english")).toBeCloseTo(100 / 60);
    expect(marksPerQuestion("biology")).toBe(2.5);
  });
});

describe("timedAnswersFromAttempts", () => {
  it("extracts answered questions oldest first, skipping unanswered/malformed", () => {
    const out = timedAnswersFromAttempts([
      {
        createdAt: new Date(NOW),
        questions: [
          { id: "b1", subject: "biology", topic: "Ecology", answer: 1 },
          { id: "b2", subject: "biology", topic: "Cells", answer: 0 },
          { id: "bad", answer: 0 },
          "junk",
        ],
        answers: [1, null, 0, 0],
      },
      {
        createdAt: new Date(NOW - DAY),
        questions: [{ id: "e1", subject: "english", answer: 2 }],
        answers: [0],
      },
      { questions: "nope", answers: [] },
    ]);
    expect(out.map((a) => a.questionId)).toEqual(["e1", "b1"]);
    expect(out[0]).toMatchObject({ correct: false, topic: "General", at: NOW - DAY });
    expect(out[1].correct).toBe(true);
  });
});

describe("WAEC grade projection (pure, not yet fed)", () => {
  it("bands percentages A1-F9", () => {
    expect(waecGradeForPercent(75)).toBe("A1");
    expect(waecGradeForPercent(74)).toBe("B2");
    expect(waecGradeForPercent(50)).toBe("C6");
    expect(waecGradeForPercent(39)).toBe("F9");
    expect(waecGradeForPercent(100)).toBe("A1");
  });
  it("refuses below the evidence minimum, ranges above it", () => {
    const [thin, ready] = projectWaecGrades(
      ["biology", "chemistry"],
      [...answers("biology", 10, 10), ...answers("chemistry", 40, 30)],
    );
    expect(thin.grade).toBeNull();
    expect(thin.answersNeeded).toBe(10);
    expect(ready.grade).toBe("A1");
    expect(ready.gradeRange![0]).toBe("A1");
  });
});

describe("roundTo5", () => {
  it("rounds to the nearest five", () => {
    expect(roundTo5(287)).toBe(285);
    expect(roundTo5(288)).toBe(290);
    expect(roundTo5(0)).toBe(0);
  });
});
