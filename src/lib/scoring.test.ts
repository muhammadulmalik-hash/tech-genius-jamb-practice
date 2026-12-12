import { describe, expect, it, vi } from "vitest";
import { buildReview, scoreSubmission, ScoringError } from "./scoring";
import {
  type AssembledExam,
  type PracticeQuestion,
  type ScoreSubmission,
} from "./jamb";

/**
 * Server-side scoring tests. The question banks are faked here —
 * small banks with known answers — so the scoring logic is tested
 * without reading the real bank files. The real banks are covered
 * by the route test (src/app/api/attempts/route.test.ts), which
 * submits real question ids end to end.
 */
const mocks = vi.hoisted(() => {
  function makeBank(prefix: string, n: number) {
    return Array.from({ length: n }, (_, i) => ({
      id: `${prefix}-${i + 1}`,
      topic: "Test Topic",
      question: `Question ${prefix}-${i + 1}?`,
      options: ["A", "B", "C", "D"] as [string, string, string, string],
      answer: i % 4,
      explanation: "Because.",
    }));
  }
  return {
    banks: {
      english: makeBank("eng", 120),
      mathematics: makeBank("mat", 80),
      physics: makeBank("phy", 80),
      chemistry: makeBank("che", 80),
    } as Record<string, PracticeQuestion[]>,
    banks2: {
      english: makeBank("eng-b2", 120),
      mathematics: makeBank("mat-b2", 80),
      physics: makeBank("phy-b2", 80),
      chemistry: makeBank("che-b2", 80),
    } as Record<string, PracticeQuestion[]>,
  };
});

vi.mock("./questions", () => ({
  QUESTION_BATCH_COUNT: 2,
  loadQuestionBank: vi.fn(async (slug: string, batch: number) => {
    const bank = batch === 2 ? mocks.banks2[slug] : mocks.banks[slug];
    if (!bank) throw new Error(`No bank for ${slug}.`);
    return bank;
  }),
}));

const MOCK_SUBJECTS = ["english", "mathematics", "physics", "chemistry"] as const;
const MOCK_COUNTS: Record<string, number> = {
  english: 60,
  mathematics: 40,
  physics: 40,
  chemistry: 40,
};

/** A full mock submission: `choose` picks the option for each question. */
function mockSubmission(
  choose: (q: PracticeQuestion) => number | null,
  extra: Partial<ScoreSubmission> = {},
): ScoreSubmission {
  const answers = [];
  for (const slug of MOCK_SUBJECTS) {
    const bank = mocks.banks[slug];
    for (let i = 0; i < MOCK_COUNTS[slug]; i += 1) {
      answers.push({ id: bank[i].id, chosen: choose(bank[i]) });
    }
  }
  return {
    mode: "mock",
    title: "JAMB Mock Exam",
    durationMin: 120,
    subjects: [...MOCK_SUBJECTS],
    answers,
    ...extra,
  };
}

describe("scoreSubmission", () => {
  it("scores a perfect mock 400/400 from the answers alone", async () => {
    const scored = await scoreSubmission(mockSubmission((q) => q.answer), true);
    expect(scored.result.totalScore).toBe(400);
    expect(scored.result.totalPossible).toBe(400);
    expect(scored.result.subjects.map((s) => [s.subject, s.correct, s.score])).toEqual([
      ["english", 60, 100],
      ["mathematics", 40, 100],
      ["physics", 40, 100],
      ["chemistry", 40, 100],
    ]);
    // The saved exam is the server-looked-up one, with answers.
    expect(scored.exam.questions).toHaveLength(180);
    expect(scored.exam.questions[0].answer).toBe(0);
  });

  it("scores an all-wrong mock 0/400, and never trusts a client-sent score", async () => {
    // Every answer wrong — but the submission carries a fake
    // 400/400 with it, the way a tampered client would. The
    // server must return its own score, not the client's.
    const submission = mockSubmission((q) => (q.answer + 1) % 4);
    (submission as unknown as Record<string, unknown>).totalScore = 400;
    (submission as unknown as Record<string, unknown>).result = {
      totalScore: 400,
      subjects: [
        { subject: "english", correct: 60, total: 60, score: 100 },
        { subject: "mathematics", correct: 40, total: 40, score: 100 },
        { subject: "physics", correct: 40, total: 40, score: 100 },
        { subject: "chemistry", correct: 40, total: 40, score: 100 },
      ],
    };
    const scored = await scoreSubmission(submission, true);
    expect(scored.result.totalScore).toBe(0);
    expect(scored.result.subjects.every((s) => s.correct === 0)).toBe(true);
  });

  it("scores a half-right mock from the server's own banks", async () => {
    // English all right, the other three all wrong.
    const scored = await scoreSubmission(
      mockSubmission((q) => (q.id.startsWith("eng-") ? q.answer : (q.answer + 1) % 4)),
      true,
    );
    expect(scored.result.totalScore).toBe(100);
    expect(scored.result.subjects.map((s) => s.score)).toEqual([100, 0, 0, 0]);
  });

  it("rejects an unknown question id", async () => {
    const submission = mockSubmission((q) => q.answer);
    submission.answers[0] = { id: "eng-999", chosen: 0 };
    await expect(scoreSubmission(submission, true)).rejects.toThrow(ScoringError);
    await expect(scoreSubmission(submission, true)).rejects.toThrow("Unknown question");
  });

  it("rejects a repeated question id", async () => {
    const submission = mockSubmission((q) => q.answer);
    submission.answers[1] = { ...submission.answers[0] };
    await expect(scoreSubmission(submission, true)).rejects.toThrow(ScoringError);
    await expect(scoreSubmission(submission, true)).rejects.toThrow("submitted twice");
  });

  it("rejects an out-of-range chosen option", async () => {
    const submission = mockSubmission((q) => q.answer);
    submission.answers[0] = { id: submission.answers[0].id, chosen: 4 };
    await expect(scoreSubmission(submission, true)).rejects.toThrow(ScoringError);
  });

  it("rejects a mock that is not the full 180 — a degenerate exam cannot pad a score", async () => {
    // One question per subject, all answered correctly: a
    // tampered client fishing for a lucky 400/400 on four
    // guesses. A real mock is always the full 180.
    const submission: ScoreSubmission = {
      mode: "mock",
      title: "JAMB Mock Exam",
      durationMin: 120,
      subjects: [...MOCK_SUBJECTS],
      answers: MOCK_SUBJECTS.map((slug) => ({
        id: mocks.banks[slug][0].id,
        chosen: mocks.banks[slug][0].answer,
      })),
    };
    await expect(scoreSubmission(submission, true)).rejects.toThrow(ScoringError);
    await expect(scoreSubmission(submission, true)).rejects.toThrow("60");
  });

  it("rejects questions that do not match the declared subjects", async () => {
    // A Mathematics question in the English block — and not one
    // already in the submission, so the duplicate check is not
    // what fires.
    const submission = mockSubmission((q) => q.answer);
    const matExtra = mocks.banks.mathematics[40]; // mat-41
    submission.answers[0] = { id: matExtra.id, chosen: matExtra.answer };
    await expect(scoreSubmission(submission, true)).rejects.toThrow(ScoringError);
    await expect(scoreSubmission(submission, true)).rejects.toThrow("do not match");
  });

  it("rejects a mock without English first, and a practice-only subject in a mock", async () => {
    const noEnglish: ScoreSubmission = {
      mode: "mock",
      title: "JAMB Mock Exam",
      durationMin: 120,
      subjects: ["mathematics", "physics", "chemistry", "biology"],
      answers: [{ id: "mat-1", chosen: 0 }],
    };
    await expect(scoreSubmission(noEnglish, true)).rejects.toThrow(ScoringError);
  });

  it("scores a practice session from one subject, including set-2 ids", async () => {
    // Set 2: the ids are unique across sets, so the same lookup
    // finds them.
    const bank = mocks.banks2.physics;
    const submission: ScoreSubmission = {
      mode: "practice",
      title: "Physics Practice",
      durationMin: null,
      subjects: ["physics"],
      answers: bank.slice(0, 5).map((q, i) => ({
        id: q.id,
        chosen: i < 3 ? q.answer : (q.answer + 1) % 4,
      })),
    };
    const scored = await scoreSubmission(submission, true);
    expect(scored.result.totalScore).toBe(60); // 3 of 5 right, out of 100
    expect(scored.result.subjects).toEqual([
      { subject: "physics", correct: 3, total: 5, score: 60 },
    ]);
    expect(scored.exam.questions.every((q) => q.subject === "physics")).toBe(true);
  });

  it("scores a multi-subject practice drill, section by section", async () => {
    // The weak-topic daily drill spans the subjects its weakest
    // topics live in. Each section is scored out of 100 and the
    // questions must run subject by subject in declared order.
    const submission: ScoreSubmission = {
      mode: "practice",
      title: "Today's weak-topic drill",
      durationMin: null,
      subjects: ["english", "physics", "chemistry"],
      answers: [
        ...mocks.banks.english.slice(0, 5).map((q) => ({ id: q.id, chosen: q.answer })),
        ...mocks.banks.physics
          .slice(0, 5)
          .map((q, i) => ({ id: q.id, chosen: i < 2 ? q.answer : (q.answer + 1) % 4 })),
        ...mocks.banks.chemistry.slice(0, 5).map((q) => ({ id: q.id, chosen: q.answer })),
      ],
    };
    const scored = await scoreSubmission(submission, true);
    expect(scored.result.subjects).toEqual([
      { subject: "english", correct: 5, total: 5, score: 100 },
      { subject: "physics", correct: 2, total: 5, score: 40 },
      { subject: "chemistry", correct: 5, total: 5, score: 100 },
    ]);
    // Out-of-order sections are still refused.
    const shuffled: ScoreSubmission = {
      ...submission,
      answers: [...submission.answers].reverse(),
    };
    await expect(scoreSubmission(shuffled, true)).rejects.toThrow(ScoringError);
  });

  it("accepts a practice session spanning both sets, up to the whole bank", async () => {
    // Both sets together hold 160 unique Physics questions; a
    // session of all 160 is legitimate (the whole bank).
    const bank = mocks.banks.physics;
    const submission: ScoreSubmission = {
      mode: "practice",
      title: "Physics Practice",
      durationMin: null,
      subjects: ["physics"],
      answers: [
        ...bank.map((q) => ({ id: q.id, chosen: q.answer })),
        ...mocks.banks2.physics.map((q) => ({ id: q.id, chosen: q.answer })),
      ],
    };
    const scored = await scoreSubmission(submission, true);
    expect(scored.result.subjects[0].total).toBe(160);
    expect(scored.result.totalScore).toBe(100);
  });
});

describe("buildReview", () => {
  function fakeExam(): AssembledExam {
    const questions = [
      { id: "eng-1", topic: "T", question: "Q1?", options: ["A", "B", "C", "D"] as [string, string, string, string], answer: 0, explanation: "Why 1.", image: "https://example.com/diagram.png", subject: "english" as const },
      { id: "eng-2", topic: "T", question: "Q2?", options: ["A", "B", "C", "D"] as [string, string, string, string], answer: 1, explanation: "Why 2.", image: "https://example.com/map.png", subject: "english" as const },
      { id: "mat-1", topic: "T", question: "Q3?", options: ["A", "B", "C", "D"] as [string, string, string, string], answer: 2, subject: "mathematics" as const },
      { id: "mat-2", topic: "T", question: "Q4?", options: ["A", "B", "C", "D"] as [string, string, string, string], answer: 3, explanation: "Why 4.", subject: "mathematics" as const },
    ];
    return {
      mode: "mock",
      title: "JAMB Mock Exam",
      durationMin: 120,
      sections: [
        { subject: "english", questions: questions.slice(0, 2) },
        { subject: "mathematics", questions: questions.slice(2) },
      ],
      questions,
    };
  }

  it("shows every question with its correct answer to a subscriber", () => {
    const exam = fakeExam();
    const review = buildReview(exam, [0, 0, 0, 0], true);
    expect(review).toHaveLength(4);
    expect(review.every((e) => e.locked === false)).toBe(true);
    expect(review.map((e) => e.correctAnswer)).toEqual([0, 1, 2, 3]);
    expect(review[0].explanation).toBe("Why 1.");
    // No explanation in the bank means no explanation in the review.
    expect(review[2].explanation).toBeUndefined();
    expect(review.map((e) => e.displayNumber)).toEqual([1, 2, 1, 2]);
  });

  it("carries the image onto every review entry", () => {
    const exam = fakeExam();
    // All 4 answered: eng-1 right (outside the free-review set),
    // the other three wrong (in it).
    const review = buildReview(exam, [0, 0, 0, 0], false);
    // eng-1 is not in the review at all — no stem, no options,
    // no image — so it cannot be copied out of it.
    expect(review.find((e) => e.id === "eng-1")).toBeUndefined();
    const unlocked = review.find((e) => e.id === "eng-2");
    // The image is part of the stem, so it is shown on the
    // entries that are returned.
    expect(unlocked?.image).toBe("https://example.com/map.png");
    expect(unlocked?.correctAnswer).toBe(1);
    // A question without an image carries no image key at all.
    expect(review.find((e) => e.id === "mat-1")?.image).toBeUndefined();
    expect("image" in (review.find((e) => e.id === "mat-1") ?? {})).toBe(false);
  });

  it("omits every question outside the free-review set for a non-subscriber", () => {
    const exam = fakeExam();
    // All 4 answered: eng-1 right, the other three wrong.
    const review = buildReview(exam, [0, 0, 0, 0], false);
    // eng-1 right, eng-2 wrong, mat-1 wrong, mat-2 wrong.
    expect(review.map((e) => e.id)).toEqual(["eng-2", "mat-1", "mat-2"]);
    for (const entry of review) {
      expect(entry.locked).toBe(false);
      expect(entry.correctAnswer).toBeDefined();
    }
    // Nothing about the omitted question is in the review — not
    // even serialised.
    const reviewJson = JSON.stringify(review);
    expect(reviewJson).not.toContain("Q1?");
    expect(reviewJson).not.toContain("diagram.png");
    expect(reviewJson).not.toContain("Why 1.");
  });

  it("shows only the first 10 answered for a non-subscriber on a long exam", async () => {
    // All 180 answered wrong: the free review is still only the
    // first 10 the student answered — the other 170 are not in
    // the review at all.
    const scored = await scoreSubmission(
      mockSubmission((q) => (q.answer + 1) % 4),
      false,
    );
    expect(scored.review).toHaveLength(10);
    expect(scored.review.every((e) => !e.locked)).toBe(true);
    expect(scored.review.map((e) => e.id)).toEqual(
      Array.from({ length: 10 }, (_, i) => `eng-${i + 1}`),
    );
    expect(JSON.stringify(scored.review)).not.toContain("eng-11");
  });

  it("numbers the review the way the student saw the questions", () => {
    const exam = fakeExam();
    // The student saw eng-2 first, then eng-1, then mat-2, then mat-1.
    const review = buildReview(exam, [0, 1, 2, 3], true, [1, 0, 3, 2]);
    expect(review.map((e) => [e.id, e.displayNumber])).toEqual([
      ["eng-2", 1],
      ["eng-1", 2],
      ["mat-2", 1],
      ["mat-1", 2],
    ]);
  });

  it("the free review follows the assembled order, not a reordered client order", () => {
    // 12 questions, all answered: the first 10 wrong, the last 2 right.
    const questions = Array.from({ length: 12 }, (_, i) => ({
      id: `eng-${i + 1}`,
      topic: "T",
      question: `Q${i + 1}?`,
      options: ["A", "B", "C", "D"] as [string, string, string, string],
      answer: 0,
      explanation: `Why ${i + 1}.`,
      subject: "english" as const,
    }));
    const exam: AssembledExam = {
      mode: "mock",
      title: "JAMB Mock Exam",
      durationMin: 120,
      sections: [{ subject: "english", questions }],
      questions,
    };
    const answers = questions.map((_, i) => (i < 10 ? 1 : 0));
    // The client claims it saw the exam backwards. Under the old
    // code that would unlock the wrong ones from the END of the
    // exam (eng-3..eng-10) — the client choosing which answers
    // get revealed. The review must come from the assembled
    // order, which the server scored in.
    const reversedOrder = questions.map((_, i) => questions.length - 1 - i);
    const review = buildReview(exam, answers, false, reversedOrder);
    expect(review).toHaveLength(10);
    const reviewIds = new Set(review.map((e) => e.id));
    for (let i = 1; i <= 10; i += 1) expect(reviewIds.has(`eng-${i}`)).toBe(true);
    expect(reviewIds.has("eng-11")).toBe(false);
    expect(reviewIds.has("eng-12")).toBe(false);
    // But the review is still numbered the way the student saw
    // it: the reversed display puts eng-12 first, so the first
    // returned entry is eng-10 (display position 3) and the
    // last is eng-1 (display position 12).
    expect(review[0].id).toBe("eng-10");
    expect(review[0].displayNumber).toBe(3);
    expect(review[9].id).toBe("eng-1");
    expect(review[9].displayNumber).toBe(12);
  });
});
