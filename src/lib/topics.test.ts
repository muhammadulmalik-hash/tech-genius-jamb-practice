import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  assembleTopicPractice,
  questionsForTopic,
  topicDrillCount,
  topicDrillPath,
  topicListPath,
  topicSessionKey,
  topicSummaries,
} from "./topics";
import { FREE_ANSWERS, paywallReached, type PracticeQuestion } from "./jamb";
import { getOrCreateExamPin } from "./examSession";
import { loadAllBanks, loadQuestionBank } from "./questions";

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

function q(id: string, topic: string): PracticeQuestion {
  return {
    id,
    topic,
    question: `Question ${id}?`,
    options: ["A", "B", "C", "D"],
    answer: 0,
    explanation: "Because.",
  };
}

/** 12 Ecology + 7 Genetics + 1 Evolution, interleaved like a real bank. */
function makeBank(): PracticeQuestion[] {
  const bank: PracticeQuestion[] = [];
  for (let i = 1; i <= 12; i += 1) bank.push(q(`eco-${i}`, "Ecology"));
  for (let i = 1; i <= 7; i += 1) bank.push(q(`gen-${i}`, "Genetics"));
  bank.push(q("evo-1", "Evolution"));
  return bank;
}

function fixedRandom(): () => number {
  let n = 0;
  const seq = [0.11, 0.73, 0.29, 0.58, 0.94, 0.37, 0.62, 0.05, 0.81, 0.44];
  return () => seq[n++ % seq.length];
}

beforeEach(() => {
  mocks.findUnique.mockClear();
  mocks.create.mockClear();
  mocks.update.mockClear();
  mocks.captureMessage.mockClear();
  mocks.count.mockClear();
  mocks.count.mockResolvedValue(0);
  mocks.findUnique.mockResolvedValue(null);
  mocks.create.mockResolvedValue({ id: "pin-1" });
  mocks.update.mockResolvedValue({ id: "pin-1" });
});

describe("topicSummaries", () => {
  it("groups by topic with counts, alphabetical, adding up to the bank size", () => {
    const bank = makeBank();
    const summaries = topicSummaries(bank);
    expect(summaries).toEqual([
      { topic: "Ecology", count: 12 },
      { topic: "Evolution", count: 1 },
      { topic: "Genetics", count: 7 },
    ]);
    expect(summaries.reduce((sum, s) => sum + s.count, 0)).toBe(bank.length);
  });

  it("an empty bank has no topics", () => {
    expect(topicSummaries([])).toEqual([]);
  });
});

describe("questionsForTopic", () => {
  it("returns only that topic's questions, in bank order", () => {
    const picked = questionsForTopic(makeBank(), "Genetics");
    expect(picked.map((x) => x.id)).toEqual([
      "gen-1",
      "gen-2",
      "gen-3",
      "gen-4",
      "gen-5",
      "gen-6",
      "gen-7",
    ]);
  });

  it("an unknown topic gives no questions — never the whole bank", () => {
    expect(questionsForTopic(makeBank(), "Botany")).toEqual([]);
    expect(questionsForTopic(makeBank(), "")).toEqual([]);
  });
});

describe("topicDrillCount", () => {
  it("defaults to the whole topic — no size chooser", () => {
    expect(topicDrillCount(56)).toBe(56);
    expect(topicDrillCount(7)).toBe(7);
    expect(topicDrillCount(1)).toBe(1);
  });

  it("honours a valid count already in the address, so that drill resumes", () => {
    expect(topicDrillCount(56, "10")).toBe(10);
    expect(topicDrillCount(56, "20")).toBe(20);
  });

  it("falls back to the whole topic for an invalid count", () => {
    expect(topicDrillCount(56, "0")).toBe(56);
    expect(topicDrillCount(56, "57")).toBe(56);
    expect(topicDrillCount(56, "abc")).toBe(56);
    expect(topicDrillCount(56, "2.5")).toBe(56);
  });
});

describe("assembleTopicPractice", () => {
  it("builds an untimed practice drill from the one topic only", () => {
    const exam = assembleTopicPractice("biology", makeBank(), "Ecology", {
      count: 10,
      shuffle: true,
    }, fixedRandom());
    expect(exam.mode).toBe("practice");
    expect(exam.durationMin).toBeNull();
    expect(exam.title).toBe("Biology — Ecology");
    expect(exam.questions).toHaveLength(10);
    expect(exam.questions.every((x) => x.topic === "Ecology")).toBe(true);
    expect(exam.questions.every((x) => x.subject === "biology")).toBe(true);
    expect(exam.sections).toHaveLength(1);
    expect(exam.sections[0].subject).toBe("biology");
    // No question twice.
    expect(new Set(exam.questions.map((x) => x.id)).size).toBe(10);
  });

  it("defaults to the whole topic and clamps an oversized count to the topic", () => {
    const whole = assembleTopicPractice("biology", makeBank(), "Genetics", {});
    expect(whole.questions).toHaveLength(7);
    const clamped = assembleTopicPractice("biology", makeBank(), "Genetics", {
      count: 999,
    });
    expect(clamped.questions).toHaveLength(7);
    expect(clamped.questions.every((x) => x.topic === "Genetics")).toBe(true);
  });

  it("refuses a topic the bank does not carry", () => {
    expect(() =>
      assembleTopicPractice("biology", makeBank(), "Botany", { count: 5 }),
    ).toThrow(/no questions/);
  });

  it("a drill longer than the free answers still hits the same paywall", () => {
    const exam = assembleTopicPractice("biology", makeBank(), "Ecology", {
      count: 12,
    });
    expect(exam.questions.length).toBeGreaterThan(FREE_ANSWERS);
    // The exam room stops an unpaid student at FREE_ANSWERS
    // answered, whatever the drill's length — topic practice
    // gets no extra free answers.
    expect(paywallReached(FREE_ANSWERS, false)).toBe(true);
    expect(paywallReached(FREE_ANSWERS, true)).toBe(false);
  });
});

describe("topicSessionKey", () => {
  it("is its own key — never the practice-by-subject key for the same slug and count", () => {
    const key = topicSessionKey("biology", "Ecology", 10, 1);
    expect(key).not.toBe("practice:biology:count=10:timed=0:shuffle=1:batch=1");
    expect(key).toContain("topic=Ecology");
  });

  it("differs by topic, count and set, and is stable for the same drill", () => {
    const base = topicSessionKey("biology", "Ecology", 10, 1);
    expect(topicSessionKey("biology", "Ecology", 10, 1)).toBe(base);
    expect(topicSessionKey("biology", "Genetics", 10, 1)).not.toBe(base);
    expect(topicSessionKey("biology", "Ecology", 12, 1)).not.toBe(base);
    expect(topicSessionKey("biology", "Ecology", 10, 2)).not.toBe(base);
    expect(topicSessionKey("chemistry", "Ecology", 10, 1)).not.toBe(base);
  });

  it("encodes a topic so it cannot forge another drill's key", () => {
    const forged = topicSessionKey("biology", "Ecology:count=1", 10, 1);
    expect(forged).not.toContain("Ecology:count=1");
    expect(forged).not.toBe(topicSessionKey("biology", "Ecology", 1, 1));
  });
});

describe("topic paths", () => {
  it("builds list and drill addresses, encoding the topic", () => {
    expect(topicListPath("biology")).toBe("/practice/topics?subject=biology");
    expect(topicDrillPath("biology", "Ecology")).toBe(
      "/practice/topics?subject=biology&topic=Ecology",
    );
    expect(topicDrillPath("biology", "Food & Nutrition", 10)).toBe(
      "/practice/topics?subject=biology&topic=Food%20%26%20Nutrition&count=10",
    );
  });
});

describe("a topic drill under the free-test limit", () => {
  const NOW = new Date("2026-12-12T12:00:00Z");

  function drill() {
    const exam = assembleTopicPractice("biology", makeBank(), "Ecology", {
      count: 10,
      shuffle: true,
    }, fixedRandom());
    const key = topicSessionKey("biology", "Ecology", 10, 1);
    return { exam, key };
  }

  it("an unpaid student's drill pins as a free start, under its own key", async () => {
    const { exam, key } = drill();
    const pin = await getOrCreateExamPin("user-1", key, exam, 1, NOW, false);
    expect(pin).not.toBeNull();
    expect(pin?.sessionKey).toBe(key);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    const data = mocks.create.mock.calls[0][0].data;
    expect(data.sessionKey).toBe(key);
    expect(data.freeStart).toBe(true);
    expect(data.mode).toBe("practice");
    expect(data.durationMin).toBeNull();
  });

  it("an unpaid student at 5 free starts is refused a new drill — nothing is pinned", async () => {
    mocks.count.mockResolvedValue(5);
    const { exam, key } = drill();
    const pin = await getOrCreateExamPin("user-1", key, exam, 1, NOW, false);
    expect(pin).toBeNull();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("a subscriber's drill is never a free start and never refused", async () => {
    mocks.count.mockResolvedValue(99);
    const { exam, key } = drill();
    const pin = await getOrCreateExamPin("user-1", key, exam, 1, NOW, true);
    expect(pin).not.toBeNull();
    const data = mocks.create.mock.calls[0][0].data;
    expect(data.freeStart).toBe(false);
  });
});

describe("the real bank's topic tags", () => {
  it("every subject, both sets: summaries cover the whole bank, no untagged question", async () => {
    for (const batch of [1, 2]) {
      const banks = await loadAllBanks(batch);
      for (const [slug, bank] of Object.entries(banks)) {
        const summaries = topicSummaries(bank);
        expect(summaries.length, `${slug} batch ${batch}`).toBeGreaterThan(1);
        expect(
          summaries.reduce((sum, s) => sum + s.count, 0),
          `${slug} batch ${batch}`,
        ).toBe(bank.length);
        expect(summaries.every((s) => s.topic.trim() && s.count >= 1)).toBe(true);
      }
      // The practice-only novel: topics are its chapters.
      const novel = await loadQuestionBank("wounds-to-wings", batch);
      const novelSummaries = topicSummaries(novel);
      expect(novelSummaries.reduce((sum, s) => sum + s.count, 0)).toBe(novel.length);
    }
  });

  it("a real topic drill draws only from that topic", async () => {
    const bank = await loadQuestionBank("biology", 1);
    const [first] = topicSummaries(bank);
    const exam = assembleTopicPractice("biology", bank, first.topic, {
      shuffle: true,
    }, fixedRandom());
    expect(exam.questions).toHaveLength(first.count);
    expect(exam.questions.every((x) => x.topic === first.topic)).toBe(true);
  });
});
