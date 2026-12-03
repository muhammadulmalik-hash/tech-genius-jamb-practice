import { describe, expect, it } from "vitest";
import { freeRetryQuestions, reviewQuestions, wrongQuestions } from "./mistakes";
import type { AssembledExam, ExamQuestion, PracticeQuestion } from "./jamb";

function makeQuestion(id: string, subject: "english" | "mathematics", answer = 0): ExamQuestion {
  const q: PracticeQuestion = {
    id,
    topic: "Test Topic",
    question: `Question ${id}?`,
    options: ["A", "B", "C", "D"],
    answer,
    explanation: "Because.",
  };
  return { ...q, subject };
}

function fakeExam(questions: ExamQuestion[]): AssembledExam {
  const sections = [
    { subject: "english" as const, questions: questions.filter((q) => q.subject === "english") },
    {
      subject: "mathematics" as const,
      questions: questions.filter((q) => q.subject === "mathematics"),
    },
  ].filter((s) => s.questions.length > 0);
  return {
    mode: "mock",
    title: "JAMB Mock Exam",
    durationMin: 120,
    sections,
    questions,
  };
}

describe("wrongQuestions", () => {
  it("returns the questions answered with the wrong option", () => {
    const questions = [
      makeQuestion("eng-1", "english", 0),
      makeQuestion("eng-2", "english", 1),
      makeQuestion("mat-1", "mathematics", 2),
    ];
    const exam = fakeExam(questions);
    // First right, second wrong, third wrong.
    const wrong = wrongQuestions(exam, [0, 0, 0]);
    expect(wrong.map((q) => q.id)).toEqual(["eng-2", "mat-1"]);
  });

  it("returns unanswered questions as wrong", () => {
    const questions = [makeQuestion("eng-1", "english", 0), makeQuestion("eng-2", "english", 1)];
    const exam = fakeExam(questions);
    const wrong = wrongQuestions(exam, [0, null]);
    expect(wrong.map((q) => q.id)).toEqual(["eng-2"]);
  });

  it("returns nothing when every question is right", () => {
    const questions = [makeQuestion("eng-1", "english", 0), makeQuestion("eng-2", "english", 1)];
    const exam = fakeExam(questions);
    expect(wrongQuestions(exam, [0, 1])).toEqual([]);
  });

  it("returns nothing for an empty exam", () => {
    expect(wrongQuestions(fakeExam([]), [])).toEqual([]);
  });

  it("treats a missing answer as unanswered", () => {
    const questions = [makeQuestion("eng-1", "english", 0), makeQuestion("eng-2", "english", 1)];
    const exam = fakeExam(questions);
    // The answers array stops after the first question.
    expect(wrongQuestions(exam, [0]).map((q) => q.id)).toEqual(["eng-2"]);
  });

  it("keeps the questions in exam order, with their subject tags", () => {
    const questions = [
      makeQuestion("eng-1", "english", 0),
      makeQuestion("mat-1", "mathematics", 3),
      makeQuestion("eng-2", "english", 2),
    ];
    const exam = fakeExam(questions);
    const wrong = wrongQuestions(exam, [1, 0, 0]);
    expect(wrong.map((q) => [q.id, q.subject])).toEqual([
      ["eng-1", "english"],
      ["mat-1", "mathematics"],
      ["eng-2", "english"],
    ]);
  });
});

describe("freeRetryQuestions", () => {
  // Every question's correct option is 0, so 1 means wrong.
  function manyQuestions(count: number): ExamQuestion[] {
    return Array.from({ length: count }, (_, i) =>
      makeQuestion(`q${i + 1}`, i % 2 === 0 ? "english" : "mathematics", 0),
    );
  }

  it("returns only the wrong ones among the first 10 answered", () => {
    const exam = fakeExam(manyQuestions(10));
    // Wrong at positions 2, 4, 6, 8, 10.
    const wrong = freeRetryQuestions(exam, [0, 1, 0, 1, 0, 1, 0, 1, 0, 1]);
    expect(wrong.map((q) => q.id)).toEqual(["q2", "q4", "q6", "q8", "q10"]);
  });

  it("excludes unanswered questions even when the exam is longer", () => {
    const exam = fakeExam(manyQuestions(15));
    // 10 answered (wrong at 1 and 3), the last 5 left unanswered.
    const answers: (number | null)[] = [1, 0, 1, 0, 0, 0, 0, 0, 0, 0, null, null, null, null, null];
    expect(freeRetryQuestions(exam, answers).map((q) => q.id)).toEqual(["q1", "q3"]);
  });

  it("counts only the questions answered when fewer than 10 were answered", () => {
    const exam = fakeExam(manyQuestions(15));
    // Only 4 answered (wrong at 1 and 4); the rest unanswered.
    const answers: (number | null)[] = [1, 0, null, 1, null, null, null, null, null, null, null, null, null, null, null];
    expect(freeRetryQuestions(exam, answers).map((q) => q.id)).toEqual(["q1", "q4"]);
  });

  it("ignores a wrong answer beyond the first 10 answered", () => {
    const exam = fakeExam(manyQuestions(12));
    // First 10 all right; questions 11 and 12 wrong.
    const wrong = freeRetryQuestions(exam, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1]);
    expect(wrong).toEqual([]);
  });

  it("returns nothing when all 10 free answers are correct", () => {
    const exam = fakeExam(manyQuestions(10));
    expect(freeRetryQuestions(exam, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0])).toEqual([]);
  });

  it("returns the first 10 questions when nothing was answered at all", () => {
    const exam = fakeExam(manyQuestions(15));
    // Submitted with no option selected anywhere: the free retry is
    // the first 10 questions, never the whole exam.
    const answers: (number | null)[] = Array(15).fill(null);
    expect(freeRetryQuestions(exam, answers).map((q) => q.id)).toEqual([
      "q1", "q2", "q3", "q4", "q5", "q6", "q7", "q8", "q9", "q10",
    ]);
  });

  it("returns the first 10 questions when the answers array is empty", () => {
    const exam = fakeExam(manyQuestions(15));
    expect(freeRetryQuestions(exam, []).map((q) => q.id)).toEqual([
      "q1", "q2", "q3", "q4", "q5", "q6", "q7", "q8", "q9", "q10",
    ]);
  });

  it("returns the whole exam when it is shorter than 10 and nothing was answered", () => {
    const exam = fakeExam(manyQuestions(5));
    expect(freeRetryQuestions(exam, [null, null, null, null, null]).map((q) => q.id)).toEqual([
      "q1", "q2", "q3", "q4", "q5",
    ]);
  });
});

describe("reviewQuestions", () => {
  // Every question's correct option is 0, so 1 means wrong.
  function manyQuestions(count: number): ExamQuestion[] {
    return Array.from({ length: count }, (_, i) =>
      makeQuestion(`q${i + 1}`, i % 2 === 0 ? "english" : "mathematics", 0),
    );
  }

  it("shows the whole exam, in order, to a subscriber", () => {
    const exam = fakeExam(manyQuestions(5));
    expect(reviewQuestions(exam, [0, 1, null, 0, 1], true)).toEqual(
      exam.questions.map((question, index) => ({ question, index })),
    );
  });

  it("shows only the wrong ones from the first 10 free answers, with their exam positions", () => {
    const exam = fakeExam(manyQuestions(15));
    // 10 answered (wrong at 1 and 3), the last 5 left unanswered.
    const answers: (number | null)[] = [1, 0, 1, 0, 0, 0, 0, 0, 0, 0, null, null, null, null, null];
    const review = reviewQuestions(exam, answers, false);
    expect(review.map((e) => [e.question.id, e.index])).toEqual([
      ["q1", 0],
      ["q3", 2],
    ]);
  });

  it("shows the first 10 questions when nothing was answered", () => {
    const exam = fakeExam(manyQuestions(15));
    const review = reviewQuestions(exam, Array(15).fill(null), false);
    expect(review.map((e) => [e.question.id, e.index])).toEqual(
      Array.from({ length: 10 }, (_, i) => [`q${i + 1}`, i]),
    );
  });

  it("shows nothing when all 10 free answers are correct", () => {
    const exam = fakeExam(manyQuestions(10));
    expect(reviewQuestions(exam, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], false)).toEqual([]);
  });
});
