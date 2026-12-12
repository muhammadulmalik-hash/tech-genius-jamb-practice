import { describe, expect, it } from "vitest";
import {
  MASTERY_MIN_ANSWERS,
  answeredQuestionsFromAttempts,
  answersNeededForMastery,
  bankTopicsFromQuestions,
  buildQuestionIndex,
  buildSubjectProgress,
  latestAnswerPerQuestion,
  topicState,
  type AnsweredQuestion,
  type BankTopic,
  type SavedAttemptLike,
} from "./syllabus";

/** Fixture bank: Biology with three topics of different sizes. */
const BIOLOGY_TOPICS: BankTopic[] = [
  { topic: "Ecology of Populations", bankQuestions: 14 },
  { topic: "Nutrition", bankQuestions: 21 },
  { topic: "Soil", bankQuestions: 7 },
];

function ans(
  questionId: string,
  topic: string,
  correct: boolean,
  subject = "biology",
): AnsweredQuestion {
  return { questionId, subject, topic, correct };
}

/** n distinct answers in a topic, the first `correct` of them right. */
function answersIn(topic: string, n: number, correct: number, prefix: string) {
  return Array.from({ length: n }, (_, i) =>
    ans(`${prefix}-${i + 1}`, topic, i < correct),
  );
}

describe("topicState", () => {
  it("is grey when untouched", () => {
    expect(topicState(0, 0, 14)).toBe("untouched");
  });

  it("is amber when attempted below 70% accuracy", () => {
    expect(topicState(10, 6, 14)).toBe("attempted"); // 60%
    expect(topicState(10, 6, 14)).not.toBe("mastered");
  });

  it("is amber at high accuracy but too few answers", () => {
    // 4/4 correct is promising, not proof.
    expect(topicState(MASTERY_MIN_ANSWERS - 1, MASTERY_MIN_ANSWERS - 1, 14)).toBe(
      "attempted",
    );
  });

  it("is green at exactly 70% with enough answers", () => {
    expect(topicState(10, 7, 14)).toBe("mastered");
    expect(topicState(5, 4, 14)).toBe("mastered"); // 80%
  });

  it("lets a very small bank topic turn green on all its questions", () => {
    // Bank holds only 3 questions for the topic: 3/3 is enough
    // evidence even though it is below the usual minimum of 5.
    expect(answersNeededForMastery(3)).toBe(3);
    expect(topicState(3, 3, 3)).toBe("mastered");
    expect(topicState(2, 2, 3)).toBe("attempted");
  });

  it("keeps the full minimum for a topic no longer in the bank", () => {
    expect(answersNeededForMastery(0)).toBe(MASTERY_MIN_ANSWERS);
  });
});

describe("latestAnswerPerQuestion", () => {
  it("keeps only the most recent answer to each question", () => {
    const history = [
      ans("bio-1", "Nutrition", true),
      ans("bio-2", "Nutrition", true),
      ans("bio-1", "Nutrition", false), // answered again, wrong this time
    ];
    const latest = latestAnswerPerQuestion(history);
    expect(latest).toHaveLength(2);
    expect(latest.find((a) => a.questionId === "bio-1")?.correct).toBe(false);
  });
});

describe("buildSubjectProgress", () => {
  it("reports coverage and readiness as separate numbers", () => {
    // Ecology mastered (8/10), Nutrition attempted weak (2/10),
    // Soil untouched: coverage 2/3 = 67%, readiness 1/3 = 33%.
    const history = [
      ...answersIn("Ecology of Populations", 10, 8, "eco"),
      ...answersIn("Nutrition", 10, 2, "nut"),
    ];
    const progress = buildSubjectProgress("biology", BIOLOGY_TOPICS, history);

    expect(progress.totalTopics).toBe(3);
    expect(progress.attemptedTopics).toBe(2);
    expect(progress.masteredTopics).toBe(1);
    expect(progress.coveragePct).toBe(67);
    expect(progress.readinessPct).toBe(33);
    expect(progress.coveragePct).not.toBe(progress.readinessPct);

    const byTopic = new Map(progress.topics.map((t) => [t.topic, t]));
    expect(byTopic.get("Ecology of Populations")?.state).toBe("mastered");
    expect(byTopic.get("Nutrition")?.state).toBe("attempted");
    expect(byTopic.get("Soil")?.state).toBe("untouched");
    expect(byTopic.get("Soil")?.accuracy).toBeNull();
  });

  it("is all grey with no history: 0% coverage, 0% readiness", () => {
    const progress = buildSubjectProgress("biology", BIOLOGY_TOPICS, []);
    expect(progress.coveragePct).toBe(0);
    expect(progress.readinessPct).toBe(0);
    expect(progress.answeredQuestions).toBe(0);
    expect(progress.accuracy).toBeNull();
    expect(progress.topics.every((t) => t.state === "untouched")).toBe(true);
  });

  it("cannot be farmed by answering the same question repeatedly", () => {
    // The same question answered correctly 10 times is ONE piece
    // of evidence: still amber, not green.
    const history = Array.from({ length: 10 }, () => ans("bio-1", "Nutrition", true));
    const progress = buildSubjectProgress("biology", BIOLOGY_TOPICS, history);
    const nutrition = progress.topics.find((t) => t.topic === "Nutrition")!;
    expect(nutrition.answered).toBe(1);
    expect(nutrition.state).toBe("attempted");
    expect(progress.readinessPct).toBe(0);
  });

  it("slips back to amber when later answers undo earlier mastery", () => {
    const mastered = answersIn("Nutrition", 5, 5, "nut"); // 5/5 green
    const laterWrong = answersIn("Nutrition", 5, 0, "nut2"); // 5 more, all wrong
    const before = buildSubjectProgress("biology", BIOLOGY_TOPICS, mastered);
    const after = buildSubjectProgress("biology", BIOLOGY_TOPICS, [
      ...mastered,
      ...laterWrong,
    ]);
    expect(before.topics.find((t) => t.topic === "Nutrition")?.state).toBe("mastered");
    // Now 5/10 = 50%: amber again. The map shows current mastery.
    expect(after.topics.find((t) => t.topic === "Nutrition")?.state).toBe("attempted");
  });

  it("ignores answers from other subjects", () => {
    const history = [
      ...answersIn("Nutrition", 10, 10, "nut"),
      ans("che-1", "Nutrition", false, "chemistry"),
    ];
    const progress = buildSubjectProgress("biology", BIOLOGY_TOPICS, history);
    expect(progress.answeredQuestions).toBe(10);
    expect(progress.correctQuestions).toBe(10);
  });

  it("keeps progress in a topic that left the bank, flagged", () => {
    // Answered under an old topic name the bank no longer uses.
    const history = answersIn("Old Topic Name", 6, 6, "old");
    const progress = buildSubjectProgress("biology", BIOLOGY_TOPICS, history);
    const old = progress.topics.find((t) => t.topic === "Old Topic Name")!;
    expect(old.fromPastSessionsOnly).toBe(true);
    expect(old.bankQuestions).toBe(0);
    expect(old.state).toBe("mastered");
    expect(progress.totalTopics).toBe(4);
  });
});

describe("bankTopicsFromQuestions", () => {
  it("counts distinct ids per topic in first-appearance order", () => {
    const topics = bankTopicsFromQuestions([
      { id: "bio-1", topic: "Nutrition" },
      { id: "bio-2", topic: "Soil" },
      { id: "bio-3", topic: "Nutrition" },
      { id: "bio-1", topic: "Nutrition" }, // same id in set 2: not double-counted
    ]);
    expect(topics).toEqual([
      { topic: "Nutrition", bankQuestions: 2 },
      { topic: "Soil", bankQuestions: 1 },
    ]);
  });
});

/** A saved attempt row as the database holds it: questions with
 * subject/topic/answer, answers aligned by position. */
function savedAttempt(
  questions: Record<string, unknown>[],
  answers: (number | null)[],
  createdAt: string,
): SavedAttemptLike {
  return { questions, answers, createdAt };
}

describe("answeredQuestionsFromAttempts", () => {
  it("extracts answered questions and skips unanswered ones", () => {
    const attempts = [
      savedAttempt(
        [
          { id: "bio-1", subject: "biology", topic: "Nutrition", answer: 2 },
          { id: "bio-2", subject: "biology", topic: "Soil", answer: 0 },
          { id: "bio-3", subject: "biology", topic: "Soil", answer: 1 },
        ],
        [2, null, 3], // right, unanswered, wrong
        "2026-12-01T10:00:00Z",
      ),
    ];
    expect(answeredQuestionsFromAttempts(attempts)).toEqual([
      { questionId: "bio-1", subject: "biology", topic: "Nutrition", correct: true },
      { questionId: "bio-3", subject: "biology", topic: "Soil", correct: false },
    ]);
  });

  it("orders attempts oldest first so the latest answer wins", () => {
    const newer = savedAttempt(
      [{ id: "bio-1", subject: "biology", topic: "Nutrition", answer: 2 }],
      [0], // wrong, later
      "2026-12-10T10:00:00Z",
    );
    const older = savedAttempt(
      [{ id: "bio-1", subject: "biology", topic: "Nutrition", answer: 2 }],
      [2], // right, earlier
      "2026-12-01T10:00:00Z",
    );
    // Passed newest-first, as a desc query would return them.
    const extracted = answeredQuestionsFromAttempts([newer, older]);
    const progress = buildSubjectProgress("biology", BIOLOGY_TOPICS, extracted);
    const nutrition = progress.topics.find((t) => t.topic === "Nutrition")!;
    expect(nutrition.answered).toBe(1);
    expect(nutrition.correct).toBe(0);
  });

  it("repairs a saved question missing topic/subject via the bank index", () => {
    const index = buildQuestionIndex("biology", [{ id: "bio-9", topic: "Soil" }]);
    const attempts = [
      savedAttempt([{ id: "bio-9", answer: 1 }], [1], "2026-12-01T10:00:00Z"),
    ];
    expect(answeredQuestionsFromAttempts(attempts, index)).toEqual([
      { questionId: "bio-9", subject: "biology", topic: "Soil", correct: true },
    ]);
    // Without the index it cannot be placed and is skipped, not guessed.
    expect(answeredQuestionsFromAttempts(attempts)).toEqual([]);
  });

  it("skips malformed rows instead of throwing", () => {
    const attempts: SavedAttemptLike[] = [
      { questions: "not-an-array", answers: [] },
      { questions: [null, 42, { id: "bio-1" }], answers: [0, 0, 0] },
      savedAttempt(
        [{ id: "bio-2", subject: "biology", topic: "Soil", answer: 0 }],
        [0],
        "2026-12-01T10:00:00Z",
      ),
    ];
    expect(answeredQuestionsFromAttempts(attempts)).toEqual([
      { questionId: "bio-2", subject: "biology", topic: "Soil", correct: true },
    ]);
  });

  it("feeds a full fixture history into the map end to end", () => {
    // Two sessions: a mock (mixed subjects) then Biology practice.
    const mockQuestions = [
      ...Array.from({ length: 10 }, (_, i) => ({
        id: `eco-${i + 1}`,
        subject: "biology",
        topic: "Ecology of Populations",
        answer: 0,
      })),
      { id: "eng-1", subject: "english", topic: "Synonyms", answer: 1 },
    ];
    const attempts = [
      savedAttempt(
        mockQuestions,
        [...Array.from({ length: 10 }, (_, i) => (i < 8 ? 0 : 1)), 1],
        "2026-12-01T10:00:00Z",
      ),
      savedAttempt(
        Array.from({ length: 4 }, (_, i) => ({
          id: `nut-${i + 1}`,
          subject: "biology",
          topic: "Nutrition",
          answer: 2,
        })),
        [2, 2, 2, 2], // 4/4: amber, too few for green
        "2026-12-05T10:00:00Z",
      ),
    ];
    const progress = buildSubjectProgress(
      "biology",
      BIOLOGY_TOPICS,
      answeredQuestionsFromAttempts(attempts),
    );
    expect(progress.coveragePct).toBe(67);
    expect(progress.readinessPct).toBe(33);
    expect(progress.answeredQuestions).toBe(14);
    expect(progress.correctQuestions).toBe(12);
  });
});
