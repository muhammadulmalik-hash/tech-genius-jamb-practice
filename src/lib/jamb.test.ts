import { describe, expect, it } from "vitest";
import {
  assembleMock,
  assembleMockAvailable,
  assemblePractice,
  createSubmitOnce,
  formatDuration,
  FREE_ANSWERS,
  groupForMockIndex,
  isPracticeOnlySubject,
  isReloadNavigation,
  WOUNDS_STORY_PATH,
  MOCK_DURATION_MIN,
  MOCK_GROUP_COUNT,
  MOCK_QUESTION_COUNT,
  MOCK_TOTAL_SCORE,
  paywallReached,
  pickBalancedQuestions,
  pickMockSectionQuestions,
  pickQuestions,
  practiceDurationMin,
  PRACTICE_ONLY_SUBJECTS,
  PRACTICE_SUBJECTS,
  practiceSubjectBySlug,
  questionDisplayOrder,
  questionNavigator,
  questionsInGroup,
  scoreExam,
  scoreSubject,
  shouldAutoSubmitOnLeave,
  SUBJECTS,
  subjectBySlug,
  storyPathForSubject,
  toClientExam,
  validateQuestion,
  validateQuestionBank,
  type AssembledExam,
  type ExamSection,
  type PracticeQuestion,
} from "./jamb";

function makeQuestion(id: string, answer = 0): PracticeQuestion {
  return {
    id,
    topic: "Test Topic",
    question: `Question ${id}?`,
    options: ["A", "B", "C", "D"],
    answer,
    explanation: "Because.",
  };
}

function makeBank(prefix: string, n: number): PracticeQuestion[] {
  return Array.from({ length: n }, (_, i) => makeQuestion(`${prefix}-${i + 1}`, i % 4));
}

function makeTopicQuestion(id: string, topic: string, answer = 0): PracticeQuestion {
  return {
    id,
    topic,
    question: `Question ${id}?`,
    options: ["A", "B", "C", "D"],
    answer,
    explanation: "Because.",
  };
}

/** A bank with `n` questions per topic, topics in the order listed. */
function makeTopicBank(prefix: string, counts: [string, number][]): PracticeQuestion[] {
  const bank: PracticeQuestion[] = [];
  for (const [topic, n] of counts) {
    for (let i = 0; i < n; i += 1) {
      bank.push(makeTopicQuestion(`${prefix}-${topic}-${i + 1}`, topic, bank.length % 4));
    }
  }
  return bank;
}

/** How many questions each topic got, from a picked list. */
function perTopic(picked: PracticeQuestion[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const q of picked) counts.set(q.topic, (counts.get(q.topic) ?? 0) + 1);
  return counts;
}

describe("subjects", () => {
  it("covers the 26 subjects with English first", () => {
    expect(SUBJECTS.map((s) => s.slug)).toEqual([
      "english",
      "mathematics",
      "physics",
      "chemistry",
      "biology",
      "economics",
      "government",
      "literature",
      "geography",
      "principles-of-accounts",
      "statistics",
      "agricultural-science",
      "arabic",
      "art",
      "commerce",
      "computer-studies",
      "crs",
      "french",
      "hausa",
      "history",
      "home-economics",
      "igbo",
      "islamic-studies",
      "music",
      "physical-and-health-education",
      "yoruba",
    ]);
  });

  it("targets 3000 questions per subject", () => {
    for (const s of SUBJECTS) expect(s.bankTarget).toBe(3000);
  });

  it("gives every non-English subject 40 questions in a mock", () => {
    for (const s of SUBJECTS.slice(1)) expect(s.mockCount).toBe(40);
    expect(SUBJECTS.find((s) => s.slug === "english")?.mockCount).toBe(60);
  });
});

describe("practice-only subject: Wounds to Wings", () => {
  it("lists the novel right after Use of English, for practice only", () => {
    expect(PRACTICE_ONLY_SUBJECTS.map((s) => s.slug)).toEqual(["wounds-to-wings"]);
    const novel = PRACTICE_ONLY_SUBJECTS[0];
    expect(novel.name).toBe("Wounds to Wings");
    // Never in a mock: 0 mock questions; the whole bank is 70.
    expect(novel.mockCount).toBe(0);
    expect(novel.bankTarget).toBe(70);
    expect(PRACTICE_SUBJECTS.map((s) => s.slug)).toEqual([
      "english",
      "wounds-to-wings",
      ...SUBJECTS.slice(1).map((s) => s.slug),
    ]);
  });

  it("is invisible to the mock and course lookups", () => {
    // subjectBySlug is what mocks and courses use — it must not
    // find the novel, so no mock or course combination can ever
    // include it.
    expect(subjectBySlug("wounds-to-wings")).toBeUndefined();
    expect(isPracticeOnlySubject("wounds-to-wings")).toBe(true);
    expect(isPracticeOnlySubject("physics")).toBe(false);
    // The practice lookup does find it — that is the only way in.
    expect(practiceSubjectBySlug("wounds-to-wings")?.name).toBe("Wounds to Wings");
    expect(practiceSubjectBySlug("physics")?.name).toBe("Physics");
  });

  it("can never be a course subject or alternative", async () => {
    const { hasQuestionBank, splitAvailableSubjects } = await import("./courses");
    expect(hasQuestionBank("wounds-to-wings")).toBe(false);
    const split = splitAvailableSubjects(["english", "wounds-to-wings", "physics", "chemistry"]);
    expect(split.available).toEqual(["english", "physics", "chemistry"]);
    expect(split.unavailable).toEqual(["wounds-to-wings"]);
  });

  it("can never enter a mock, even by a crafted choice", () => {
    const banks = {
      english: makeBank("eng", 120),
      mathematics: makeBank("mat", 80),
      physics: makeBank("phy", 80),
      chemistry: makeBank("che", 80),
    };
    expect(() =>
      assembleMock(["mathematics", "physics", "wounds-to-wings"], banks, false),
    ).toThrow("practice-only");
    expect(() =>
      assembleMockAvailable(["mathematics", "physics", "wounds-to-wings"], banks, false),
    ).toThrow("practice-only");
  });

  it("assembles a practice session from its bank", () => {
    const bank = makeBank("ww", 70);
    const exam = assemblePractice("wounds-to-wings", bank, { count: 10 });
    expect(exam.mode).toBe("practice");
    expect(exam.title).toBe("Wounds to Wings Practice");
    expect(exam.questions).toHaveLength(10);
    expect(exam.questions.every((q) => q.subject === "wounds-to-wings")).toBe(true);
  });

  it("has a story page only for the novel — the picker links there, other subjects start at once", () => {
    expect(WOUNDS_STORY_PATH).toBe("/practice/wounds-to-wings/story");
    expect(storyPathForSubject("wounds-to-wings")).toBe(WOUNDS_STORY_PATH);
    expect(storyPathForSubject("physics")).toBeNull();
    expect(storyPathForSubject("english")).toBeNull();
    expect(storyPathForSubject("literature")).toBeNull();
  });
});

describe("the real question banks", () => {
  it("loads all 26 subjects: 320 English, 280 per other subject (and growing)", async () => {
    const { loadAllBanks } = await import("./questions");
    const banks = await loadAllBanks();
    expect(Object.keys(banks).sort()).toEqual(SUBJECTS.map((s) => s.slug).sort());
    // At least the batch-002 size: the banks grow toward the 3000
    // target, so this asserts a floor, not an exact count, so the
    // next batch does not break it.
    expect(banks.english.length).toBeGreaterThanOrEqual(320);
    for (const slug of SUBJECTS.slice(1)) {
      expect(banks[slug.slug].length).toBeGreaterThanOrEqual(280);
    }
  });

  it("assembles a full mock with the new subjects", async () => {
    const { loadAllBanks } = await import("./questions");
    const banks = await loadAllBanks();
    const mock = assembleMock(["mathematics", "geography", "statistics"], banks, false);
    expect(mock.questions).toHaveLength(180);
    expect(mock.sections.map((s) => s.subject)).toEqual([
      "english",
      "mathematics",
      "geography",
      "statistics",
    ]);
    const practice = assemblePractice("principles-of-accounts", banks["principles-of-accounts"], {
      count: 40,
    });
    expect(practice.questions).toHaveLength(40);
  });

  it("assembles a full mock entirely from set 2", async () => {
    const { loadAllBanks } = await import("./questions");
    const banks = await loadAllBanks(2);
    const mock = assembleMock(["mathematics", "geography", "statistics"], banks, false);
    expect(mock.questions).toHaveLength(180);
    // Every question in the mock comes from the batch-2 files:
    // its text appears in the batch-2 bank for its subject. Ids
    // are not the check — the real past questions keep source ids
    // that repeat across sets, while the texts never do.
    const textsBySubject = new Map(
      Object.entries(banks).map(([slug, bank]) => [slug, new Set(bank.map((q) => q.question))]),
    );
    expect(mock.questions.every((q) => textsBySubject.get(q.subject)?.has(q.question))).toBe(
      true,
    );
    const practice = assemblePractice("physics", banks.physics, { count: 40 });
    expect(practice.questions).toHaveLength(40);
    expect(
      practice.questions.every((q) => banks.physics.some((bq) => bq.question === q.question)),
    ).toBe(true);
  });

  it("loads the Wounds to Wings bank: 70 questions across all 11 chapters", async () => {
    const { loadQuestionBank } = await import("./questions");
    const bank = await loadQuestionBank("wounds-to-wings");
    expect(bank).toHaveLength(70);
    const chapters = [
      "Reality Check",
      "Fragility",
      "Through the Tides",
      "Reasons and Reality",
      "Through the Milestone",
      "Gratitude",
      "The Verdict",
      "The Written Words",
      "The Four Letters of 'Love'",
      "The Cost of Freedom",
      "Collision",
    ];
    const perChapter = new Map<string, number>();
    for (const q of bank) perChapter.set(q.topic, (perChapter.get(q.topic) ?? 0) + 1);
    expect([...perChapter.keys()].sort()).toEqual([...chapters].sort());
    for (const chapter of chapters) {
      const n = perChapter.get(chapter) ?? 0;
      expect(n).toBeGreaterThanOrEqual(6);
      expect(n).toBeLessThanOrEqual(7);
    }
    // The correct answers are spread across all four options.
    const answers = new Set(bank.map((q) => q.answer));
    expect(answers).toEqual(new Set([0, 1, 2, 3]));
    // The practice page's path, end to end: load, then assemble.
    const practice = assemblePractice("wounds-to-wings", bank, { count: 10 });
    expect(practice.questions).toHaveLength(10);
    expect(practice.title).toBe("Wounds to Wings Practice");
  });

  it("a month-2 subscriber gets the novel's fresh batch-2 set of 70", async () => {
    const { loadQuestionBank } = await import("./questions");
    const batch1 = await loadQuestionBank("wounds-to-wings", 1);
    const batch2 = await loadQuestionBank("wounds-to-wings", 2);
    expect(batch2).toHaveLength(70);
    expect(batch2.every((q) => q.id.includes("-b2-"))).toBe(true);
    const ids1 = new Set(batch1.map((q) => q.id));
    for (const q of batch2) expect(ids1.has(q.id)).toBe(false);
  });
});

describe("validateQuestion", () => {
  it("accepts a well-formed question", () => {
    expect(() => validateQuestion(makeQuestion("x-1"), "x.json")).not.toThrow();
  });

  it("accepts a question with no explanation", () => {
    const q = makeQuestion("x-1");
    delete q.explanation;
    expect(() => validateQuestion(q, "x.json")).not.toThrow();
  });

  it("accepts a question with an image URL", () => {
    const q = { ...makeQuestion("x-1"), image: "https://example.com/diagram.png" };
    expect(() => validateQuestion(q, "x.json")).not.toThrow();
  });

  it("accepts a group from 1 to 7, and no group at all", () => {
    expect(() => validateQuestion({ ...makeQuestion("x-1"), group: 1 }, "x.json")).not.toThrow();
    expect(() => validateQuestion({ ...makeQuestion("x-1"), group: 7 }, "x.json")).not.toThrow();
    expect(() => validateQuestion(makeQuestion("x-1"), "x.json")).not.toThrow();
  });

  it("rejects a group of 0, 8, a fraction or a string", () => {
    for (const group of [0, 8, 1.5, "2"]) {
      expect(() =>
        validateQuestion({ ...makeQuestion("x-1"), group: group as unknown as number }, "x.json"),
      ).toThrow("group must be a whole number");
    }
  });

  it("rejects a non-string image value", () => {
    const q = { ...makeQuestion("x-1"), image: 42 as unknown as string };
    expect(() => validateQuestion(q, "x.json")).toThrow("image must be a URL string");
  });

  it("rejects fewer than four options", () => {
    const q = { ...makeQuestion("x-1"), options: ["A", "B", "C"] as unknown as [string, string, string, string] };
    expect(() => validateQuestion(q, "x.json")).toThrow("four options");
  });

  it("rejects an out-of-range answer index", () => {
    expect(() => validateQuestion({ ...makeQuestion("x-1"), answer: 4 }, "x.json")).toThrow(
      "one correct option",
    );
  });

  it("rejects a missing topic", () => {
    expect(() => validateQuestion({ ...makeQuestion("x-1"), topic: " " }, "x.json")).toThrow("topic");
  });
});

describe("validateQuestionBank", () => {
  it("rejects an empty bank and duplicate ids", () => {
    expect(() => validateQuestionBank([], "x.json")).toThrow("empty");
    expect(() => validateQuestionBank([makeQuestion("x-1"), makeQuestion("x-1")], "x.json")).toThrow(
      "duplicate",
    );
  });
});

describe("pickQuestions", () => {
  it("takes the first N in bank order when not shuffling", () => {
    const bank = makeBank("q", 10);
    expect(pickQuestions(bank, 3, false).map((q) => q.id)).toEqual(["q-1", "q-2", "q-3"]);
  });

  it("draws a random sample from the whole bank when shuffling, not just the first N", () => {
    const bank = makeBank("q", 10);
    const picked = pickQuestions(bank, 5, true, () => 0.5);
    expect(picked).toHaveLength(5);
    // All five are distinct questions.
    expect(new Set(picked.map((q) => q.id)).size).toBe(5);
    // The sample reaches beyond the first five in the bank — with a
    // 10-question bank and a 5-question draw, a first-N-only pick
    // could never include q-6..q-10.
    expect(picked.some((q) => Number(q.id.slice(2)) > 5)).toBe(true);
  });

  it("draws a different sample for a different shuffle", () => {
    const bank = makeBank("q", 10);
    const a = pickQuestions(bank, 5, true, () => 0.5).map((q) => q.id);
    const b = pickQuestions(bank, 5, true, () => 0.1).map((q) => q.id);
    expect(a).not.toEqual(b);
  });

  it("throws when the bank is too small", () => {
    expect(() => pickQuestions(makeBank("q", 2), 5, false)).toThrow("are needed");
  });
});

describe("pickBalancedQuestions", () => {
  it("covers every topic evenly when not shuffling", () => {
    const bank = makeTopicBank("q", [
      ["Algebra", 10],
      ["Geometry", 10],
      ["Trig", 10],
    ]);
    const picked = pickBalancedQuestions(bank, 10, false);
    expect(picked).toHaveLength(10);
    // 10 across 3 topics: 4, 3, 3 — every topic present, and no
    // topic is ever more than one question ahead of another.
    expect([...perTopic(picked).values()].sort((a, b) => b - a)).toEqual([4, 3, 3]);
  });

  it("draws from every topic in a mock, in every subject", () => {
    const banks = {
      english: makeTopicBank("eng", [
        ["Lexis", 20],
        ["Comprehension", 20],
        ["Oral", 20],
      ]),
      mathematics: makeTopicBank("mat", [
        ["Algebra", 20],
        ["Geometry", 20],
        ["Trig", 20],
      ]),
      physics: makeTopicBank("phy", [
        ["Mechanics", 20],
        ["Waves", 20],
        ["Electricity", 20],
      ]),
      chemistry: makeTopicBank("che", [
        ["Organic", 20],
        ["Inorganic", 20],
        ["Physical", 20],
      ]),
    };
    const mock = assembleMock(["mathematics", "physics", "chemistry"], banks, false);
    for (const section of mock.sections) {
      expect(new Set(section.questions.map((q) => q.topic)).size).toBe(3);
    }
  });

  it("never gives a topic more than ceil(count / T) + 1 questions", () => {
    const bank = makeTopicBank("q", [
      ["A", 10],
      ["B", 10],
      ["C", 10],
      ["D", 10],
    ]);
    for (const count of [1, 5, 10, 11, 15, 20, 39, 40]) {
      const picked = pickBalancedQuestions(bank, count, false);
      expect(picked).toHaveLength(count);
      const max = Math.max(...perTopic(picked).values());
      expect(max).toBeLessThanOrEqual(Math.ceil(count / 4) + 1);
    }
  });

  it("takes a short topic's questions and still reaches the count", () => {
    // Topic A holds only 2 questions but its even share would be 4;
    // the shortfall goes to B and C, and the total is still 12.
    const bank = makeTopicBank("q", [
      ["A", 2],
      ["B", 10],
      ["C", 10],
    ]);
    const picked = pickBalancedQuestions(bank, 12, false);
    expect(picked).toHaveLength(12);
    const counts = perTopic(picked);
    expect(counts.get("A")).toBe(2);
    expect(counts.get("B")).toBe(5);
    expect(counts.get("C")).toBe(5);
  });

  it("interleaves topics when shuffling, and is deterministic with a fixed random", () => {
    const bank = makeTopicBank("q", [
      ["A", 10],
      ["B", 10],
      ["C", 10],
    ]);
    const first = pickBalancedQuestions(bank, 9, true, () => 0.5);
    const second = pickBalancedQuestions(bank, 9, true, () => 0.5);
    expect(first.map((q) => q.id)).toEqual(second.map((q) => q.id));
    // The topics are mixed up, not in three blocks: count the runs
    // of one topic after another — a grouped order has 3, this has 9.
    let runs = 0;
    let prev = "";
    for (const q of first) {
      if (q.topic !== prev) {
        runs += 1;
        prev = q.topic;
      }
    }
    expect(runs).toBeGreaterThan(3);
    // A different shuffle draws differently.
    const other = pickBalancedQuestions(bank, 9, true, () => 0.1);
    expect(other.map((q) => q.id)).not.toEqual(first.map((q) => q.id));
  });

  it("rotates which topics are skipped when there are more topics than questions", () => {
    // 5 topics, 3 questions: two topics get nothing in every mock.
    // Without shuffling, the skipped ones are always the last two
    // (D and E). With a shuffle, the topic order — and so which
    // topics are skipped — changes: a random that always returns 0
    // moves A to the back, so B, C and D are picked and A and E sit out.
    const bank = makeTopicBank("q", [
      ["A", 10],
      ["B", 10],
      ["C", 10],
      ["D", 10],
      ["E", 10],
    ]);
    const unshuffled = pickBalancedQuestions(bank, 3, false);
    expect(new Set(unshuffled.map((q) => q.topic))).toEqual(new Set(["A", "B", "C"]));
    const shuffled = pickBalancedQuestions(bank, 3, true, () => 0);
    expect(shuffled).toHaveLength(3);
    expect(new Set(shuffled.map((q) => q.topic))).toEqual(new Set(["B", "C", "D"]));
    // Every topic still gets at most one question: no topic is
    // favoured, the skipped ones just rotate.
    for (const topic of ["B", "C", "D"]) {
      expect(shuffled.filter((q) => q.topic === topic)).toHaveLength(1);
    }
  });

  it("throws when the bank is too small", () => {
    expect(() => pickBalancedQuestions(makeTopicBank("q", [["A", 2]]), 5, false)).toThrow(
      "are needed",
    );
  });
});

describe("assembleMock", () => {
  const banks = {
    english: makeBank("eng", 120),
    mathematics: makeBank("mat", 80),
    physics: makeBank("phy", 80),
    chemistry: makeBank("che", 80),
    biology: makeBank("bio", 80),
    economics: makeBank("eco", 80),
    government: makeBank("gov", 80),
    literature: makeBank("lit", 80),
  };

  it("assembles 180 questions: 60 English + 40 each of 3 subjects", () => {
    const exam = assembleMock(["mathematics", "physics", "chemistry"], banks, false);
    expect(exam.questions.length).toBe(MOCK_QUESTION_COUNT);
    expect(exam.sections.map((s) => [s.subject, s.questions.length])).toEqual([
      ["english", 60],
      ["mathematics", 40],
      ["physics", 40],
      ["chemistry", 40],
    ]);
    expect(exam.durationMin).toBe(MOCK_DURATION_MIN);
    expect(exam.mode).toBe("mock");
  });

  it("tags every question with its subject", () => {
    const exam = assembleMock(["biology", "economics", "government"], banks, false);
    expect(exam.questions.slice(0, 60).every((q) => q.subject === "english")).toBe(true);
    expect(exam.questions.slice(60, 100).every((q) => q.subject === "biology")).toBe(true);
  });

  it("rejects fewer or more than 3 chosen subjects", () => {
    expect(() => assembleMock(["mathematics", "physics"], banks, false)).toThrow("exactly 3");
    expect(
      () => assembleMock(["mathematics", "physics", "chemistry", "biology"], banks, false),
    ).toThrow("exactly 3");
  });

  it("rejects a repeated subject and English as a choice", () => {
    expect(() => assembleMock(["mathematics", "mathematics", "physics"], banks, false)).toThrow(
      "different",
    );
    expect(() => assembleMock(["english", "mathematics", "physics"], banks, false)).toThrow(
      "compulsory",
    );
  });

  it("throws when a bank is too small for its mock count", () => {
    const small = { ...banks, physics: makeBank("phy", 5) };
    expect(() => assembleMock(["mathematics", "physics", "chemistry"], small, false)).toThrow(
      "are needed",
    );
  });
});

describe("assembleMockAvailable", () => {
  it("assembles a short mock from small banks, in subject order", () => {
    const small = {
      english: makeBank("eng", 5),
      mathematics: makeBank("mat", 5),
      physics: makeBank("phy", 5),
      chemistry: makeBank("che", 5),
    };
    const exam = assembleMockAvailable(["mathematics", "physics", "chemistry"], small, false);
    expect(exam.questions.length).toBe(20);
    expect(exam.sections.map((s) => s.questions.length)).toEqual([5, 5, 5, 5]);
    expect(exam.durationMin).toBe(MOCK_DURATION_MIN);
  });

  it("grows to the full 180 once the banks are full", () => {
    const full = {
      english: makeBank("eng", 120),
      mathematics: makeBank("mat", 80),
      physics: makeBank("phy", 80),
      chemistry: makeBank("che", 80),
    };
    const exam = assembleMockAvailable(["mathematics", "physics", "chemistry"], full, false);
    expect(exam.questions.length).toBe(MOCK_QUESTION_COUNT);
  });
});

/** A bank split into `groups` groups, each holding `perTopic`
 * questions per topic — so every group covers every topic, as the
 * grouped bank design requires. */
function makeGroupedBank(
  prefix: string,
  groups: number,
  topics: string[],
  perTopic: number,
): PracticeQuestion[] {
  const bank: PracticeQuestion[] = [];
  for (let g = 1; g <= groups; g += 1) {
    for (const topic of topics) {
      for (let i = 0; i < perTopic; i += 1) {
        bank.push({
          id: `${prefix}-g${g}-${topic}-${i + 1}`,
          topic,
          question: `Question ${prefix}-g${g}-${topic}-${i + 1}?`,
          options: ["A", "B", "C", "D"],
          answer: bank.length % 4,
          explanation: "Because.",
          group: g,
        });
      }
    }
  }
  return bank;
}

describe("question groups", () => {
  it("has 7 groups per set", () => {
    expect(MOCK_GROUP_COUNT).toBe(7);
  });

  it("cycles the group 1..7 and back to 1 with the mock number", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 13, 14].map(groupForMockIndex)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 1, 2, 7, 1,
    ]);
    // A negative count is a first mock, not a crash.
    expect(groupForMockIndex(-3)).toBe(1);
  });

  it("returns only one group's questions, and none from an ungrouped bank", () => {
    const bank = makeGroupedBank("q", 7, ["A", "B", "C"], 2);
    expect(questionsInGroup(bank, 3).map((q) => q.id)).toEqual([
      "q-g3-A-1",
      "q-g3-A-2",
      "q-g3-B-1",
      "q-g3-B-2",
      "q-g3-C-1",
      "q-g3-C-2",
    ]);
    expect(questionsInGroup(makeBank("q", 10), 1)).toEqual([]);
  });

  it("draws a mock section from the student's group only", () => {
    const bank = makeGroupedBank("q", 7, ["A", "B", "C"], 15);
    const picked = pickMockSectionQuestions(bank, 40, 2, false);
    expect(picked).toHaveLength(40);
    expect(picked.every((q) => q.group === 2)).toBe(true);
    // Every topic is still covered inside the group.
    expect(new Set(picked.map((q) => q.topic))).toEqual(new Set(["A", "B", "C"]));
  });

  it("falls back to the whole set when the bank has no groups", () => {
    const bank = makeBank("q", 80);
    const picked = pickMockSectionQuestions(bank, 40, 3, false);
    expect(picked).toHaveLength(40);
    // No group at all on these questions — the whole-set draw.
    expect(picked.every((q) => q.group === undefined)).toBe(true);
    expect(picked.map((q) => q.id)).toEqual(bank.slice(0, 40).map((q) => q.id));
  });

  it("falls back to the whole set when the group is too small", () => {
    // Group 1 holds 6 questions, the rest of the bank holds the
    // others — a 40-question draw cannot come from group 1 alone.
    const bank = [
      ...makeGroupedBank("q", 1, ["A"], 6),
      ...makeBank("r", 74),
    ];
    const picked = pickMockSectionQuestions(bank, 40, 1, false);
    expect(picked).toHaveLength(40);
    expect(picked.some((q) => q.group !== 1)).toBe(true);
  });

  it("falls back to the whole set when the group does not exist, or is out of range", () => {
    // Only groups 1–3 exist; the student needs group 5.
    const bank = makeGroupedBank("q", 3, ["A", "B"], 20);
    for (const group of [5, 0, 8, undefined]) {
      const picked = pickMockSectionQuestions(bank, 40, group, false);
      expect(picked).toHaveLength(40);
      expect(picked.some((q) => q.group === undefined || q.group !== 5)).toBe(true);
    }
  });

  it("assembles a mock from one group, falling back per subject", () => {
    const banks = {
      english: makeGroupedBank("eng", 7, ["Lexis", "Comprehension", "Oral"], 20),
      mathematics: makeGroupedBank("mat", 7, ["Algebra", "Geometry", "Trig"], 14),
      // Physics has no groups yet: it falls back to the whole set
      // while the other subjects draw from group 2.
      physics: makeTopicBank("phy", [
        ["Mechanics", 30],
        ["Waves", 30],
        ["Electricity", 20],
      ]),
      chemistry: makeGroupedBank("che", 7, ["Organic", "Inorganic", "Physical"], 14),
    };
    const exam = assembleMockAvailable(
      ["mathematics", "physics", "chemistry"],
      banks,
      false,
      Math.random,
      2,
    );
    expect(exam.questions.length).toBe(MOCK_QUESTION_COUNT);
    const [eng, mat, phy, che] = exam.sections;
    expect(eng.questions.every((q) => q.group === 2)).toBe(true);
    expect(mat.questions.every((q) => q.group === 2)).toBe(true);
    expect(phy.questions.every((q) => q.group === undefined)).toBe(true);
    expect(che.questions.every((q) => q.group === 2)).toBe(true);
    // Every section still covers every topic.
    for (const section of exam.sections) {
      expect(new Set(section.questions.map((q) => q.topic)).size).toBe(3);
    }
  });

  it("assembles a full strict mock from one group", () => {
    const banks = {
      english: makeGroupedBank("eng", 7, ["Lexis", "Comprehension", "Oral"], 20),
      mathematics: makeGroupedBank("mat", 7, ["Algebra", "Geometry", "Trig"], 14),
      physics: makeGroupedBank("phy", 7, ["Mechanics", "Waves", "Electricity"], 14),
      chemistry: makeGroupedBank("che", 7, ["Organic", "Inorganic", "Physical"], 14),
    };
    const exam = assembleMock(
      ["mathematics", "physics", "chemistry"],
      banks,
      false,
      Math.random,
      7,
    );
    expect(exam.questions.length).toBe(MOCK_QUESTION_COUNT);
    for (const section of exam.sections) {
      expect(section.questions.every((q) => q.group === 7)).toBe(true);
    }
  });

  it("leaves practice untouched: it still shuffles the whole bank", () => {
    // Groups alternate 1, 2, 1, 2… — a practice draw from the
    // whole bank spans both groups; a group-scoped draw never could.
    const bank: PracticeQuestion[] = [];
    for (let i = 0; i < 10; i += 1) {
      bank.push({
        id: `p-${i + 1}`,
        topic: "Topic",
        question: `Question p-${i + 1}?`,
        options: ["A", "B", "C", "D"],
        answer: i % 4,
        explanation: "Because.",
        group: (i % 2) + 1,
      });
    }
    const exam = assemblePractice("mathematics", bank, { count: 4, shuffle: false });
    expect(exam.questions).toHaveLength(4);
    expect(new Set(exam.questions.map((q) => q.group))).toEqual(new Set([1, 2]));
  });
});

describe("practiceDurationMin", () => {
  it("gives 2 minutes for every 3 questions", () => {
    expect(practiceDurationMin(3)).toBe(2);
    expect(practiceDurationMin(6)).toBe(4);
    expect(practiceDurationMin(10)).toBe(6);
  });

  it("gives 186 minutes for a 280-question session and 213 for 320", () => {
    expect(practiceDurationMin(280)).toBe(186);
    expect(practiceDurationMin(320)).toBe(213);
  });

  it("never gives less than 1 minute", () => {
    expect(practiceDurationMin(1)).toBe(1);
    expect(practiceDurationMin(2)).toBe(1);
  });
});

describe("assemblePractice", () => {
  it("uses the whole bank by default, untimed", () => {
    const exam = assemblePractice("physics", makeBank("phy", 5), {});
    expect(exam.questions.length).toBe(5);
    expect(exam.durationMin).toBeNull();
    expect(exam.mode).toBe("practice");
  });

  it("uses all 280 questions of a full bank, timed at 186 minutes", () => {
    const exam = assemblePractice("physics", makeBank("phy", 280), { timed: true });
    expect(exam.questions.length).toBe(280);
    expect(exam.durationMin).toBe(186);
  });

  it("uses all 320 questions of the English bank", () => {
    const exam = assemblePractice("english", makeBank("eng", 320), {});
    expect(exam.questions.length).toBe(320);
  });

  it("uses the count the student chose, up to the whole bank", () => {
    expect(assemblePractice("physics", makeBank("phy", 10), { count: 9 }).questions.length).toBe(9);
    expect(assemblePractice("physics", makeBank("phy", 10), { count: 50 }).questions.length).toBe(10);
  });

  it("still gives a session from a tiny bank", () => {
    expect(assemblePractice("physics", makeBank("phy", 1), {}).questions.length).toBe(1);
    expect(assemblePractice("physics", makeBank("phy", 2), {}).questions.length).toBe(2);
  });

  it("times a chosen count at 2 minutes for every 3 questions", () => {
    const exam = assemblePractice("physics", makeBank("phy", 10), { count: 4, timed: true });
    expect(exam.questions.length).toBe(4);
    expect(exam.durationMin).toBe(2);
  });
});

describe("scoring", () => {
  it("scores a subject out of 100, scaled and rounded", () => {
    expect(scoreSubject(60, 60)).toBe(100);
    expect(scoreSubject(30, 60)).toBe(50);
    expect(scoreSubject(20, 40)).toBe(50);
    expect(scoreSubject(1, 60)).toBe(2); // 100/60 rounds to 2
    expect(scoreSubject(0, 40)).toBe(0);
  });

  function fakeExam(): AssembledExam {
    const sections: ExamSection[] = [
      { subject: "english" as const, questions: makeBank("eng", 60).map((q) => ({ ...q, subject: "english" as const })) },
      { subject: "mathematics" as const, questions: makeBank("mat", 40).map((q) => ({ ...q, subject: "mathematics" as const })) },
      { subject: "physics" as const, questions: makeBank("phy", 40).map((q) => ({ ...q, subject: "physics" as const })) },
      { subject: "chemistry" as const, questions: makeBank("che", 40).map((q) => ({ ...q, subject: "chemistry" as const })) },
    ];
    return {
      mode: "mock",
      title: "JAMB Mock Exam",
      durationMin: 120,
      sections,
      questions: sections.flatMap((s) => s.questions),
    };
  }

  it("scores a perfect mock 400/400 and an empty mock 0/400", () => {
    const exam = fakeExam();
    const allCorrect = exam.questions.map((q) => q.answer);
    expect(scoreExam(exam, allCorrect).totalScore).toBe(MOCK_TOTAL_SCORE);
    expect(scoreExam(exam, allCorrect).totalPossible).toBe(MOCK_TOTAL_SCORE);
    const none = exam.questions.map(() => null);
    expect(scoreExam(exam, none).totalScore).toBe(0);
  });

  it("gives the per-subject breakdown out of 100 each", () => {
    const exam = fakeExam();
    // Answer everything in English correctly, nothing elsewhere.
    const answers = exam.questions.map((q, i) => (i < 60 ? q.answer : null));
    const result = scoreExam(exam, answers);
    expect(result.subjects.map((s) => [s.subject, s.correct, s.score])).toEqual([
      ["english", 60, 100],
      ["mathematics", 0, 0],
      ["physics", 0, 0],
      ["chemistry", 0, 0],
    ]);
    expect(result.totalScore).toBe(100);
  });

  it("counts a wrong option and an unanswered question as 0", () => {
    const exam = fakeExam();
    const answers = exam.questions.map((q, i) => (i === 0 ? (q.answer + 1) % 4 : i === 1 ? null : q.answer));
    const result = scoreExam(exam, answers);
    expect(result.subjects[0].correct).toBe(58);
    expect(result.subjects[0].score).toBe(97); // 58 * 100 / 60 = 96.67 -> 97
  });
});

describe("toClientExam", () => {
  function fakeExam(): AssembledExam {
    const sections: ExamSection[] = [
      { subject: "english" as const, questions: makeBank("eng", 60).map((q) => ({ ...q, subject: "english" as const })) },
      { subject: "mathematics" as const, questions: makeBank("mat", 40).map((q) => ({ ...q, subject: "mathematics" as const })) },
      { subject: "physics" as const, questions: makeBank("phy", 40).map((q) => ({ ...q, subject: "physics" as const })) },
      { subject: "chemistry" as const, questions: makeBank("che", 40).map((q) => ({ ...q, subject: "chemistry" as const })) },
    ];
    return {
      mode: "mock",
      title: "JAMB Mock Exam",
      durationMin: 120,
      sections,
      questions: sections.flatMap((s) => s.questions),
    };
  }

  /** No key named "answer" or "explanation" anywhere in the value, however deep. */
  function assertNoAnswerKeys(value: unknown): void {
    if (Array.isArray(value)) {
      for (const item of value) assertNoAnswerKeys(item);
      return;
    }
    if (value && typeof value === "object") {
      for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
        expect(key).not.toBe("answer");
        expect(key).not.toBe("explanation");
        assertNoAnswerKeys(item);
      }
    }
  }

  it("strips the correct answer and the explanation from every question", () => {
    const exam = fakeExam();
    const client = toClientExam(exam);
    // Flat list and sections alike — the answer key must not
    // survive in either copy of the questions.
    assertNoAnswerKeys(client);
    expect(client.questions).toHaveLength(180);
    expect(client.sections.map((s) => s.questions.length)).toEqual([60, 40, 40, 40]);
  });

  it("keeps everything the student needs to answer", () => {
    const exam = fakeExam();
    const client = toClientExam(exam);
    expect(client.mode).toBe("mock");
    expect(client.title).toBe("JAMB Mock Exam");
    expect(client.durationMin).toBe(120);
    expect(client.sections.map((s) => s.subject)).toEqual([
      "english",
      "mathematics",
      "physics",
      "chemistry",
    ]);
    expect(client.questions[0]).toEqual({
      id: "eng-1",
      topic: "Test Topic",
      question: "Question eng-1?",
      options: ["A", "B", "C", "D"],
      subject: "english",
    });
  });

  it("carries an image URL to the browser when the question has one, and nothing when it doesn't", () => {
    const exam = fakeExam();
    exam.questions[0].image = "https://example.com/diagram.png";
    exam.sections[0].questions[0].image = "https://example.com/diagram.png";
    const client = toClientExam(exam);
    expect(client.questions[0].image).toBe("https://example.com/diagram.png");
    expect(client.sections[0].questions[0].image).toBe("https://example.com/diagram.png");
    // The rest carry no image key at all — a question without an
    // image carries nothing image-related to the browser.
    expect(client.questions[1].image).toBeUndefined();
    expect("image" in client.questions[1]).toBe(false);
  });

  it("does not mutate the original exam", () => {
    const exam = fakeExam();
    const before = JSON.stringify(exam);
    toClientExam(exam);
    expect(JSON.stringify(exam)).toBe(before);
    expect(exam.questions[0].answer).toBe(0);
    expect(exam.questions[0].explanation).toBe("Because.");
  });

  it("stripping an already client-safe exam is harmless (an old save loads safe)", () => {
    const client = toClientExam(fakeExam());
    expect(toClientExam(client)).toEqual(client);
    assertNoAnswerKeys(toClientExam(client));
  });

  it("a real mock stripped for the browser carries no answer key", async () => {
    const { loadAllBanks } = await import("./questions");
    const banks = await loadAllBanks();
    const mock = assembleMock(["mathematics", "geography", "statistics"], banks, false);
    expect(mock.questions).toHaveLength(180);
    // The full exam has an answer key; the stripped one must not.
    expect(mock.questions.every((q) => typeof q.answer === "number")).toBe(true);
    const client = toClientExam(mock);
    assertNoAnswerKeys(client);
    // And the student can still answer: every question keeps its
    // text and its four options.
    expect(
      client.questions.every((q) => q.options.length === 4 && q.question.length > 0),
    ).toBe(true);
  });
});

describe("questionDisplayOrder", () => {
  it("returns the assembled order when shuffling is off", () => {
    expect(questionDisplayOrder([5], false)).toEqual([0, 1, 2, 3, 4]);
  });

  it("returns a permutation when shuffling is on, deterministic with a fixed random", () => {
    const order = questionDisplayOrder([5], true, () => 0.5);
    expect([...order].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4]);
    expect(questionDisplayOrder([5], true, () => 0.5)).toEqual(order);
  });

  it("returns the assembled order across sections when shuffling is off", () => {
    expect(questionDisplayOrder([3, 2], false)).toEqual([0, 1, 2, 3, 4]);
  });

  it("shuffles only inside each section, never across subjects", () => {
    const order = questionDisplayOrder([3, 2], true, () => 0.5);
    expect([...order.slice(0, 3)].sort((a, b) => a - b)).toEqual([0, 1, 2]);
    expect([...order.slice(3)].sort((a, b) => a - b)).toEqual([3, 4]);
    expect(questionDisplayOrder([3, 2], true, () => 0.5)).toEqual(order);
  });

  it("keeps a full mock's subjects in their own sections", () => {
    // English 60, then three 40-question subjects — a question never
    // leaves its subject, so the first 60 display positions hold
    // only English questions, the next 40 only the second subject,
    // and so on.
    const order = questionDisplayOrder([60, 40, 40, 40], true, () => 0.5);
    expect(order).toHaveLength(180);
    const sectionOf = (originalIndex: number) =>
      originalIndex < 60 ? 0 : originalIndex < 100 ? 1 : originalIndex < 140 ? 2 : 3;
    order.forEach((originalIndex, pos) => {
      expect(sectionOf(originalIndex)).toBe(sectionOf(pos));
    });
  });
});

describe("questionNavigator", () => {
  it("marks current, answered and unanswered in display order", () => {
    const entries = questionNavigator([2, 0, 1], 1, [0, null, 2]);
    expect(entries.map((e) => [e.displayNumber, e.originalIndex, e.state])).toEqual([
      [1, 2, "answered"],
      [2, 0, "current"],
      [3, 1, "unanswered"],
    ]);
  });
});

describe("formatDuration", () => {
  it("formats seconds as m:ss", () => {
    expect(formatDuration(7200)).toBe("120:00");
    expect(formatDuration(61)).toBe("1:01");
    expect(formatDuration(59)).toBe("0:59");
    expect(formatDuration(0)).toBe("0:00");
  });
});

describe("createSubmitOnce", () => {
  it("claims exactly once", () => {
    const slot = createSubmitOnce();
    expect(slot.tryClaim()).toBe(true);
    expect(slot.tryClaim()).toBe(false);
  });
});

describe("free answers gate", () => {
  it("the free allowance is 10 answers per test attempt", () => {
    expect(FREE_ANSWERS).toBe(10);
  });

  it("lets anyone answer the first 10 questions", () => {
    expect(paywallReached(0, false)).toBe(false);
    expect(paywallReached(9, false)).toBe(false);
    expect(paywallReached(10, false)).toBe(true);
    expect(paywallReached(180, false)).toBe(true);
  });

  it("never stops a subscriber, however many questions they answer", () => {
    expect(paywallReached(10, true)).toBe(false);
    expect(paywallReached(180, true)).toBe(false);
  });
});

describe("leave auto-submit gate", () => {
  it("never fires with nothing answered — leaving must not submit an unstarted test", () => {
    expect(shouldAutoSubmitOnLeave(true, false, [])).toBe(false);
    expect(shouldAutoSubmitOnLeave(true, false, [null, null, null])).toBe(false);
  });

  it("fires once at least one question is answered", () => {
    expect(shouldAutoSubmitOnLeave(true, false, [0, null, null])).toBe(true);
    expect(shouldAutoSubmitOnLeave(true, false, [null, 2, null])).toBe(true);
    expect(shouldAutoSubmitOnLeave(true, false, [0, 1, 2])).toBe(true);
  });

  it("never fires while the subscribe prompt is showing, even with answers given", () => {
    expect(shouldAutoSubmitOnLeave(true, true, [0, null, null])).toBe(false);
    expect(shouldAutoSubmitOnLeave(true, true, [0, 1, 2])).toBe(false);
  });

  it("never fires when auto-submit on leave is off, even with answers given", () => {
    expect(shouldAutoSubmitOnLeave(false, false, [0, null, null])).toBe(false);
    expect(shouldAutoSubmitOnLeave(false, false, [0, 1, 2])).toBe(false);
  });
});

describe("reload navigation", () => {
  it("a refresh is a reload — the saved session resumes", () => {
    expect(isReloadNavigation([{ type: "reload" }])).toBe(true);
  });

  it("a fresh visit is not a reload — the saved session is checked first", () => {
    expect(isReloadNavigation([{ type: "navigate" }])).toBe(false);
    expect(isReloadNavigation([{ type: "back_forward" }])).toBe(false);
  });

  it("anything unreadable counts as not a reload", () => {
    expect(isReloadNavigation([])).toBe(false);
    expect(isReloadNavigation([{ type: "" }])).toBe(false);
    expect(isReloadNavigation(null)).toBe(false);
    expect(isReloadNavigation(undefined)).toBe(false);
  });
});
