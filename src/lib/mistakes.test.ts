import { describe, expect, it } from "vitest";
import { wrongQuestions } from "./mistakes";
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
