import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  LEVEL_CHECK_QUESTIONS,
  LEVEL_DIAGNOSTIC_INDICES,
  LEVEL_DIAGNOSTIC_ORDER,
  assembleLevelMock,
  diagnoseLevel,
  levelCheckVisibility,
  levelSessionKey,
  parseLevelSubmission,
  type LevelAnswerResult,
} from "./levelCheck";
import { FREE_ANSWERS, type SubjectSlug } from "./jamb";
import { loadAllBanks } from "./questions";
import { getOrCreateExamPin } from "./examSession";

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

beforeEach(() => {
  mocks.findUnique.mockClear();
  mocks.create.mockClear();
  mocks.update.mockClear();
  mocks.captureMessage.mockClear();
  mocks.count.mockClear();
  mocks.count.mockResolvedValue(0);
  mocks.findUnique.mockResolvedValue(null);
});

const CHOSEN: SubjectSlug[] = ["biology", "chemistry", "physics"];

function fixedRandom(): () => number {
  let n = 0;
  const seq = [0.11, 0.73, 0.29, 0.58, 0.94, 0.37, 0.62, 0.05, 0.81, 0.44];
  return () => seq[n++ % seq.length];
}

describe("assembleLevelMock", () => {
  it("assembles a full 180-question mock with the designed first 10 at fixed indices", async () => {
    const banks = await loadAllBanks(1);
    const { exam, diagnostic } = assembleLevelMock(CHOSEN, banks, fixedRandom(), 1);
    expect(exam.mode).toBe("mock");
    expect(exam.questions).toHaveLength(180);
    expect(exam.sections.map((s) => s.questions.length)).toEqual([60, 40, 40, 40]);
    expect(new Set(exam.questions.map((q) => q.id)).size).toBe(180);
    // The diagnostic is exactly the free answers — no 11th free question.
    expect(LEVEL_CHECK_QUESTIONS).toBe(FREE_ANSWERS);
    expect(diagnostic).toHaveLength(10);
    expect(diagnostic.map((d) => d.index)).toEqual([...LEVEL_DIAGNOSTIC_ORDER]);
    expect(new Set(diagnostic.map((d) => d.index))).toEqual(
      new Set(LEVEL_DIAGNOSTIC_INDICES),
    );
    // 4 English + 2 per chosen subject, interleaved.
    expect(diagnostic.map((d) => d.subject)).toEqual([
      "english",
      "biology",
      "chemistry",
      "physics",
      "english",
      "biology",
      "chemistry",
      "physics",
      "english",
      "english",
    ]);
    // Each diagnostic question is the question at that index of the mock.
    for (const d of diagnostic) {
      expect(exam.questions[d.index].subject).toBe(d.subject);
      expect(exam.questions[d.index].topic).toBe(d.topic);
    }
  });

  it("designs the English 4 from the blueprint topics, one per topic", async () => {
    const banks = await loadAllBanks(1);
    const { diagnostic } = assembleLevelMock(CHOSEN, banks, fixedRandom(), 2);
    const englishTopics = diagnostic
      .filter((d) => d.subject === "english")
      .map((d) => d.topic);
    expect(englishTopics).toEqual([
      "Comprehension",
      "Basic grammar",
      "Prescribed reading text (novel)",
      "Synonyms",
    ]);
  });

  it("takes each other subject's pair from two different topics", async () => {
    const banks = await loadAllBanks(2);
    const { diagnostic } = assembleLevelMock(CHOSEN, banks, fixedRandom(), 3);
    for (const slug of CHOSEN) {
      const topics = diagnostic.filter((d) => d.subject === slug).map((d) => d.topic);
      expect(topics).toHaveLength(2);
      expect(new Set(topics).size).toBe(2);
    }
  });

  it("rejects bad subject choices like the ordinary mock", async () => {
    const banks = await loadAllBanks(1);
    expect(() => assembleLevelMock(["biology"], banks)).toThrow();
    expect(() =>
      assembleLevelMock(["english", "biology", "chemistry"], banks),
    ).toThrow();
    expect(() =>
      assembleLevelMock(["biology", "biology", "chemistry"], banks),
    ).toThrow();
    expect(() =>
      assembleLevelMock(["wounds-to-wings", "biology", "chemistry"], banks),
    ).toThrow();
  });

  it("has its own session key, distinct from the ordinary mock key", () => {
    const key = levelSessionKey(CHOSEN, 1, 1);
    expect(key).toBe("level:mock:biology,chemistry,physics:batch=1:group=1");
    expect(key).not.toBe(
      `mock:${CHOSEN.join(",")}:shuffle=1:batch=1:group=1`,
    );
  });
});

describe("level mock pinning and the free limits", () => {
  it("counts as a free start for an unpaid student and is refused at the limit", async () => {
    const banks = await loadAllBanks(1);
    const { exam } = assembleLevelMock(CHOSEN, banks, fixedRandom(), 1);
    const key = levelSessionKey(CHOSEN, 1, 1);
    const pin = await getOrCreateExamPin(
      "user-1",
      key,
      exam,
      1,
      new Date(),
      false,
    );
    expect(pin).not.toBeNull();
    expect(mocks.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ sessionKey: key, freeStart: true }),
    });

    // At 5 free starts a new level check is refused, nothing created.
    mocks.create.mockClear();
    mocks.count.mockResolvedValue(5);
    const refused = await getOrCreateExamPin(
      "user-1",
      levelSessionKey(["biology", "chemistry", "mathematics"], 1, 1),
      exam,
      1,
      new Date(),
      false,
    );
    expect(refused).toBeNull();
    expect(mocks.create).not.toHaveBeenCalled();
  });
});

describe("levelCheckVisibility", () => {
  it("never shows the hook to a subscriber", () => {
    expect(
      levelCheckVisibility({ subscribed: true, hasPin: false, viewedCount: 0 }),
    ).toBe("hidden-subscriber");
    expect(
      levelCheckVisibility({ subscribed: true, hasPin: true, viewedCount: 10 }),
    ).toBe("hidden-subscriber");
  });

  it("offers the check to a non-subscriber who has not started", () => {
    expect(
      levelCheckVisibility({ subscribed: false, hasPin: false, viewedCount: 0 }),
    ).toBe("start");
  });

  it("resumes the questions for a non-subscriber mid-check", () => {
    expect(
      levelCheckVisibility({ subscribed: false, hasPin: true, viewedCount: 4 }),
    ).toBe("resume-questions");
  });

  it("resumes at the paywall — never a fresh start — once the 10 are viewed", () => {
    expect(
      levelCheckVisibility({ subscribed: false, hasPin: true, viewedCount: 10 }),
    ).toBe("resume-paywall");
  });
});

function result(
  subject: SubjectSlug,
  topic: string,
  correct: boolean,
  marksAtStake: number | null = null,
): LevelAnswerResult {
  return { index: 0, subject, topic, correct, marksAtStake };
}

describe("diagnoseLevel", () => {
  it("projects a range, not a single promised number", () => {
    const diagnosis = diagnoseLevel([
      result("english", "Comprehension", true),
      result("english", "Basic grammar", true),
      result("english", "Prescribed reading text (novel)", false, 16.7),
      result("english", "Synonyms", true),
      result("biology", "Ecology of Populations", false, 5),
      result("biology", "Nutrition", true),
      result("chemistry", "Organic Chemistry", true),
      result("chemistry", "Electrochemistry", false, 7.5),
      result("physics", "Mechanics", true),
      result("physics", "Optics", true),
    ]);
    expect(diagnosis.correct).toBe(7);
    expect(diagnosis.total).toBe(10);
    expect(diagnosis.projectedLow).toBeLessThan(diagnosis.projectedHigh);
    expect(diagnosis.projectedLow).toBeGreaterThanOrEqual(0);
    expect(diagnosis.projectedHigh).toBeLessThanOrEqual(400);
    // 7/10 right projects in a plausible band around 280.
    expect(diagnosis.projectedLow).toBeLessThan(280);
    expect(diagnosis.projectedHigh).toBeGreaterThan(280);
    expect(diagnosis.subjects).toContainEqual({
      subject: "english",
      correct: 3,
      total: 4,
    });
  });

  it("names the missed topic worth the most marks as weakest", () => {
    const diagnosis = diagnoseLevel([
      result("english", "Comprehension", true),
      result("english", "Basic grammar", true),
      result("english", "Prescribed reading text (novel)", false, 16.7),
      result("english", "Synonyms", true),
      result("biology", "Ecology of Populations", false, 5),
      result("biology", "Nutrition", true),
      result("chemistry", "Organic Chemistry", true),
      result("chemistry", "Electrochemistry", true),
      result("physics", "Mechanics", true),
      result("physics", "Optics", true),
    ]);
    expect(diagnosis.weakestTopic).toEqual({
      subject: "english",
      topic: "Prescribed reading text (novel)",
      marksAtStake: 16.7,
    });
  });

  it("has no weakest topic when nothing was missed, and still leaves room above", () => {
    const diagnosis = diagnoseLevel([
      result("english", "Comprehension", true),
      result("english", "Basic grammar", true),
      result("english", "Prescribed reading text (novel)", true),
      result("english", "Synonyms", true),
      result("biology", "Ecology of Populations", true),
      result("biology", "Nutrition", true),
      result("chemistry", "Organic Chemistry", true),
      result("chemistry", "Electrochemistry", true),
      result("physics", "Mechanics", true),
      result("physics", "Optics", true),
    ]);
    expect(diagnosis.weakestTopic).toBeNull();
    expect(diagnosis.projectedHigh).toBeLessThanOrEqual(400);
    expect(diagnosis.projectedLow).toBeGreaterThan(200);
  });

  it("does not write a blank check off at zero", () => {
    const diagnosis = diagnoseLevel([
      result("english", "Comprehension", false, 8.3),
      result("english", "Basic grammar", false, 16.7),
      result("english", "Prescribed reading text (novel)", false, 16.7),
      result("english", "Synonyms", false, 8.3),
      result("biology", "Ecology of Populations", false, 5),
      result("biology", "Nutrition", false, 7.5),
      result("chemistry", "Organic Chemistry", false, 10),
      result("chemistry", "Electrochemistry", false, 7.5),
      result("physics", "Mechanics", false, 10),
      result("physics", "Optics", false, 7.5),
    ]);
    expect(diagnosis.correct).toBe(0);
    expect(diagnosis.projectedLow).toBeGreaterThanOrEqual(0);
    expect(diagnosis.projectedHigh).toBeLessThan(200);
    expect(diagnosis.weakestTopic?.marksAtStake).toBe(16.7);
  });
});

describe("parseLevelSubmission", () => {
  const valid = LEVEL_DIAGNOSTIC_ORDER.map((index) => ({ index, chosen: 1 }));

  it("accepts exactly the diagnostic 10, in diagnostic order", () => {
    const parsed = parseLevelSubmission([...valid].reverse());
    expect(parsed?.map((a) => a.index)).toEqual([...LEVEL_DIAGNOSTIC_ORDER]);
  });

  it("refuses an 11th question, a swapped index, duplicates and blanks", () => {
    expect(parseLevelSubmission([...valid, { index: 4, chosen: 0 }])).toBeNull();
    expect(
      parseLevelSubmission(
        valid.map((a, i) => (i === 0 ? { index: 4, chosen: 0 } : a)),
      ),
    ).toBeNull();
    expect(
      parseLevelSubmission(
        valid.map((a, i) => (i === 1 ? { index: valid[0].index, chosen: 0 } : a)),
      ),
    ).toBeNull();
    expect(
      parseLevelSubmission(
        valid.map((a, i) => (i === 0 ? { index: a.index, chosen: null } : a)),
      ),
    ).toBeNull();
    expect(parseLevelSubmission(valid.slice(0, 9))).toBeNull();
    expect(parseLevelSubmission("nope")).toBeNull();
  });
});
