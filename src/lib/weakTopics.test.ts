import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  assembleDailyDrill,
  computeTopicMastery,
  dailyDrillSessionKey,
  marksAtStake,
  parseAttemptHistoryItem,
  spacedRepetitionDue,
  topicBankSizes,
  weakestTopics,
  type AttemptHistoryItem,
} from "./weakTopics";
import { getOrCreateExamPin } from "./examSession";
import { loadQuestionBank } from "./questions";
import type { PracticeQuestion, SubjectSlug } from "./jamb";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  count: vi.fn(),
  captureMessage: vi.fn(),
}));

vi.mock("@sentry/nextjs", () => ({
  captureMessage: mocks.captureMessage,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    examSession: {
      findUnique: mocks.findUnique,
      create: mocks.create,
      update: mocks.update,
      count: mocks.count,
    },
    $transaction: async (fn: (tx: unknown) => unknown) =>
      fn({
        $executeRaw: async () => 1,
        examSession: {
          findUnique: mocks.findUnique,
          create: mocks.create,
          update: mocks.update,
          count: mocks.count,
        },
      }),
  },
}));

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-12T12:00:00Z");

function attempt(
  daysAgo: number,
  entries: {
    id: string;
    subject: SubjectSlug;
    topic: string;
    correct: boolean | null;
  }[],
): AttemptHistoryItem {
  return {
    createdAt: new Date(NOW.getTime() - daysAgo * DAY),
    answers: entries.map((e) => (e.correct === null ? null : e.correct ? 0 : 1)),
    questions: entries.map((e) => ({
      id: e.id,
      subject: e.subject,
      topic: e.topic,
      answer: 0,
    })),
  };
}

function bankQuestion(id: string, topic: string): PracticeQuestion {
  return {
    id,
    topic,
    question: `Question ${id}?`,
    options: ["A", "B", "C", "D"],
    answer: 0,
    explanation: "Because.",
  };
}

beforeEach(() => {
  mocks.findUnique.mockClear();
  mocks.create.mockClear();
  mocks.update.mockClear();
  mocks.captureMessage.mockClear();
  mocks.count.mockClear();
  mocks.count.mockResolvedValue(0);
  mocks.findUnique.mockResolvedValue(null);
});

describe("computeTopicMastery", () => {
  it("counts only answered questions — unanswered is no evidence", () => {
    const mastery = computeTopicMastery([
      attempt(1, [
        { id: "bio-1", subject: "biology", topic: "Ecology", correct: true },
        { id: "bio-2", subject: "biology", topic: "Ecology", correct: false },
        { id: "bio-3", subject: "biology", topic: "Ecology", correct: null },
        { id: "bio-4", subject: "biology", topic: "Genetics", correct: null },
      ]),
    ]);
    expect(mastery).toHaveLength(1);
    expect(mastery[0]).toMatchObject({
      subject: "biology",
      topic: "Ecology",
      answered: 2,
      correct: 1,
      masteryPct: 50,
    });
  });

  it("aggregates across attempts and tracks the last miss", () => {
    const mastery = computeTopicMastery([
      attempt(10, [
        { id: "bio-1", subject: "biology", topic: "Ecology", correct: false },
      ]),
      attempt(2, [
        { id: "bio-2", subject: "biology", topic: "Ecology", correct: true },
        { id: "bio-3", subject: "biology", topic: "Ecology", correct: true },
      ]),
    ]);
    expect(mastery[0].answered).toBe(3);
    expect(mastery[0].correct).toBe(2);
    expect(mastery[0].masteryPct).toBe(67);
    expect(mastery[0].lastWrongAt?.getTime()).toBe(NOW.getTime() - 10 * DAY);
    expect(mastery[0].lastAnsweredAt.getTime()).toBe(NOW.getTime() - 2 * DAY);
  });

  it("attaches marks at stake from bank shares", async () => {
    const english = await loadQuestionBank("english", 1);
    const sizes = topicBankSizes({ english });
    // Grammar is 70 of 420 bank questions and 10 of 60 in the mock.
    expect(marksAtStake(sizes, "english", "Basic grammar")).toBe(16.7);
    expect(marksAtStake(sizes, "english", "No such topic")).toBeNull();
    expect(marksAtStake(sizes, "biology", "Ecology")).toBeNull();
  });
});

describe("weakestTopics", () => {
  it("ranks by adjusted mastery, then marks at stake, inside chosen subjects", () => {
    const mastery = computeTopicMastery(
      [
        attempt(1, [
          // Ecology 1/5, Genetics 0/1 (thin evidence), Nutrition 4/5.
          ...[true, false, false, false, false].map((correct, i) => ({
            id: `eco-${i}`,
            subject: "biology" as SubjectSlug,
            topic: "Ecology",
            correct,
          })),
          { id: "gen-0", subject: "biology", topic: "Genetics", correct: false },
          ...[true, true, true, true, false].map((correct, i) => ({
            id: `nut-${i}`,
            subject: "biology" as SubjectSlug,
            topic: "Nutrition",
            correct,
          })),
          // A weak topic outside the chosen subjects never ranks.
          ...[false, false, false, false].map((correct, i) => ({
            id: `his-${i}`,
            subject: "history" as SubjectSlug,
            topic: "Empires",
            correct,
          })),
        ]),
      ],
      {
        biology: {
          total: 100,
          topics: new Map([
            ["Ecology", 6],
            ["Genetics", 20],
            ["Nutrition", 10],
          ]),
        },
      },
    );
    const weakest = weakestTopics(mastery, ["english", "biology"], 3);
    expect(weakest.map((t) => t.topic)).toEqual([
      "Ecology",
      "Genetics",
      "Nutrition",
    ]);
    expect(weakest[0].marksAtStake).toBe(6);
  });

  it("prefers topics with at least 3 answers when there are enough", () => {
    const entries: {
      id: string;
      subject: SubjectSlug;
      topic: string;
      correct: boolean;
    }[] = [];
    for (const topic of ["A", "B", "C"]) {
      for (let i = 0; i < 4; i += 1) {
        entries.push({
          id: `${topic}-${i}`,
          subject: "biology",
          topic,
          correct: i === 0,
        });
      }
    }
    entries.push({ id: "D-0", subject: "biology", topic: "D", correct: false });
    const mastery = computeTopicMastery([attempt(1, entries)]);
    const weakest = weakestTopics(mastery, ["biology"], 3);
    expect(weakest.map((t) => t.topic)).not.toContain("D");
  });
});

describe("spacedRepetitionDue", () => {
  it("brings a miss back after 3 days, not before", () => {
    const history = [
      attempt(2, [
        { id: "bio-1", subject: "biology", topic: "Ecology", correct: false },
      ]),
    ];
    expect(spacedRepetitionDue(history, NOW)).toHaveLength(0);
    const older = [
      attempt(3, [
        { id: "bio-1", subject: "biology", topic: "Ecology", correct: false },
      ]),
    ];
    const due = spacedRepetitionDue(older, NOW);
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ questionId: "bio-1", misses: 1 });
  });

  it("stretches to 7 then 14 days on repeated misses", () => {
    const twice = [
      attempt(10, [
        { id: "bio-1", subject: "biology", topic: "Ecology", correct: false },
      ]),
      attempt(6, [
        { id: "bio-1", subject: "biology", topic: "Ecology", correct: false },
      ]),
    ];
    // Second miss 6 days ago: due at 7, not yet.
    expect(spacedRepetitionDue(twice, NOW)).toHaveLength(0);
    const twiceDue = [
      attempt(14, [
        { id: "bio-1", subject: "biology", topic: "Ecology", correct: false },
      ]),
      attempt(7, [
        { id: "bio-1", subject: "biology", topic: "Ecology", correct: false },
      ]),
    ];
    expect(spacedRepetitionDue(twiceDue, NOW)[0].misses).toBe(2);
    const thrice = [
      attempt(30, [
        { id: "bio-1", subject: "biology", topic: "Ecology", correct: false },
      ]),
      attempt(23, [
        { id: "bio-1", subject: "biology", topic: "Ecology", correct: false },
      ]),
      attempt(13, [
        { id: "bio-1", subject: "biology", topic: "Ecology", correct: false },
      ]),
    ];
    // Third miss 13 days ago: due at 14, not yet.
    expect(spacedRepetitionDue(thrice, NOW)).toHaveLength(0);
  });

  it("graduates a question answered right, and restarts the cycle on a new miss", () => {
    const graduated = [
      attempt(10, [
        { id: "bio-1", subject: "biology", topic: "Ecology", correct: false },
      ]),
      attempt(5, [
        { id: "bio-1", subject: "biology", topic: "Ecology", correct: true },
      ]),
    ];
    expect(spacedRepetitionDue(graduated, NOW)).toHaveLength(0);
    const restarted = [
      ...graduated,
      attempt(4, [
        { id: "bio-1", subject: "biology", topic: "Ecology", correct: false },
      ]),
    ];
    const due = spacedRepetitionDue(restarted, NOW);
    expect(due).toHaveLength(1);
    expect(due[0].misses).toBe(1);
  });
});

describe("assembleDailyDrill", () => {
  function banks() {
    const make = (prefix: string, topics: string[]) =>
      topics.flatMap((topic) =>
        Array.from({ length: 10 }, (_, i) =>
          bankQuestion(`${prefix}-${topic}-${i}`, topic),
        ),
      );
    return {
      english: make("eng", ["Grammar", "Synonyms"]),
      biology: make("bio", ["Ecology", "Genetics", "Nutrition"]),
      chemistry: make("che", ["Organic", "Electro"]),
    } satisfies Partial<Record<SubjectSlug, PracticeQuestion[]>>;
  }

  it("builds 15 questions from the 3 weakest topics plus due reviews, no repeats", () => {
    const mastery = computeTopicMastery([
      attempt(4, [
        { id: "bio-Ecology-0", subject: "biology", topic: "Ecology", correct: false },
        { id: "bio-Ecology-1", subject: "biology", topic: "Ecology", correct: false },
        { id: "bio-Ecology-2", subject: "biology", topic: "Ecology", correct: true },
        { id: "che-Organic-0", subject: "chemistry", topic: "Organic", correct: false },
        { id: "che-Organic-1", subject: "chemistry", topic: "Organic", correct: false },
        { id: "che-Organic-2", subject: "chemistry", topic: "Organic", correct: false },
        { id: "eng-Grammar-0", subject: "english", topic: "Grammar", correct: false },
        { id: "eng-Grammar-1", subject: "english", topic: "Grammar", correct: true },
        { id: "eng-Grammar-2", subject: "english", topic: "Grammar", correct: true },
      ]),
    ]);
    const subjects: SubjectSlug[] = ["english", "biology", "chemistry"];
    const weakest = weakestTopics(mastery, subjects, 3);
    const due = spacedRepetitionDue(
      [
        attempt(4, [
          { id: "bio-Ecology-0", subject: "biology", topic: "Ecology", correct: false },
        ]),
      ],
      NOW,
    );
    const { exam, plan } = assembleDailyDrill({
      weakest,
      due,
      banks: banks(),
      chosenSubjects: subjects,
      random: () => 0.5,
    });
    expect(exam.mode).toBe("practice");
    expect(exam.durationMin).toBeNull();
    expect(exam.questions).toHaveLength(15);
    expect(new Set(exam.questions.map((q) => q.id)).size).toBe(15);
    // The exact missed question is mixed back in.
    expect(exam.questions.map((q) => q.id)).toContain("bio-Ecology-0");
    expect(plan.reviewCount).toBe(1);
    expect(plan.starter).toBe(false);
    expect(plan.topics.map((t) => t.topic).sort()).toEqual([
      "Ecology",
      "Grammar",
      "Organic",
    ]);
    // Sections run subject by subject, in the student's order.
    expect(exam.sections.map((s) => s.subject)).toEqual([
      "english",
      "biology",
      "chemistry",
    ]);
    for (const section of exam.sections) {
      expect(section.questions.every((q) => q.subject === section.subject)).toBe(true);
    }
  });

  it("substitutes a same-topic question when the missed one left the set", () => {
    const { exam, plan } = assembleDailyDrill({
      weakest: [],
      due: [
        {
          questionId: "bio-gone-1",
          subject: "biology",
          topic: "Ecology",
          lastWrongAt: new Date(NOW.getTime() - 4 * DAY),
          misses: 1,
          dueAt: new Date(NOW.getTime() - DAY),
        },
      ],
      banks: banks(),
      chosenSubjects: ["english", "biology", "chemistry"],
      random: () => 0.5,
    });
    expect(plan.reviewCount).toBe(1);
    expect(
      exam.questions.some((q) => q.subject === "biology" && q.topic === "Ecology"),
    ).toBe(true);
  });

  it("builds a starter drill from the highest-marks topics with no history", () => {
    const { exam, plan } = assembleDailyDrill({
      weakest: [],
      due: [],
      banks: banks(),
      chosenSubjects: ["english", "biology", "chemistry"],
      random: () => 0.5,
    });
    expect(plan.starter).toBe(true);
    expect(plan.topics).toHaveLength(3);
    expect(exam.questions).toHaveLength(15);
  });

  it("has one session key per day, distinct from topic and subject practice", () => {
    const key = dailyDrillSessionKey(
      ["english", "biology", "chemistry", "physics"],
      1,
      NOW,
    );
    expect(key).toBe(
      "practice:weak-drill:date=2026-12-12:subjects=english,biology,chemistry,physics:batch=1",
    );
    const tomorrow = dailyDrillSessionKey(
      ["english", "biology", "chemistry", "physics"],
      1,
      new Date(NOW.getTime() + DAY),
    );
    expect(tomorrow).not.toBe(key);
  });

  it("counts as a free start for an unpaid student and is refused at the limit", async () => {
    const { exam } = assembleDailyDrill({
      weakest: [],
      due: [],
      banks: banks(),
      chosenSubjects: ["english", "biology", "chemistry"],
      random: () => 0.5,
    });
    const key = dailyDrillSessionKey(["english", "biology", "chemistry"], 1, NOW);
    const pin = await getOrCreateExamPin("user-1", key, exam, 1, NOW, false);
    expect(pin).not.toBeNull();
    expect(mocks.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ sessionKey: key, freeStart: true }),
    });

    // At 5 free starts the next day's drill is refused, nothing created.
    mocks.create.mockClear();
    mocks.count.mockResolvedValue(5);
    const refused = await getOrCreateExamPin(
      "user-1",
      dailyDrillSessionKey(
        ["english", "biology", "chemistry"],
        1,
        new Date(NOW.getTime() + DAY),
      ),
      exam,
      1,
      NOW,
      false,
    );
    expect(refused).toBeNull();
    expect(mocks.create).not.toHaveBeenCalled();

    // A subscriber's drill is never a free start.
    mocks.count.mockResolvedValue(0);
    await getOrCreateExamPin("user-1", `${key}:sub`, exam, 1, NOW, true);
    expect(mocks.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ freeStart: false }),
    });
  });
});

describe("parseAttemptHistoryItem", () => {
  it("reads a stored attempt and drops unreadable questions", () => {
    const parsed = parseAttemptHistoryItem({
      createdAt: NOW,
      answers: [0, null, 7],
      questions: [
        { id: "bio-1", subject: "biology", topic: "Ecology", answer: 0 },
        { id: "bio-2", subject: "biology", topic: "Ecology", answer: 1 },
        { id: "bio-3", subject: "biology", topic: "Ecology", answer: 2 },
        { broken: true },
      ],
    });
    expect(parsed?.questions).toHaveLength(3);
    // An out-of-range chosen option reads as unanswered, never as evidence.
    expect(parsed?.answers).toEqual([0, null, null]);
  });

  it("returns null for a row with nothing usable", () => {
    expect(
      parseAttemptHistoryItem({ createdAt: NOW, answers: "x", questions: [] }),
    ).toBeNull();
  });
});
