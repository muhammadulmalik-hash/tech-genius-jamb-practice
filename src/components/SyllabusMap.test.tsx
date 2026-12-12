// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import SyllabusMap from "./SyllabusMap";
import {
  buildSubjectProgress,
  type AnsweredQuestion,
  type BankTopic,
} from "@/lib/syllabus";

// React 19's act() needs this flag in a test environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TOPICS: BankTopic[] = [
  { topic: "Ecology of Populations", bankQuestions: 14 },
  { topic: "Nutrition", bankQuestions: 21 },
  { topic: "Soil", bankQuestions: 7 },
];

function answersIn(topic: string, n: number, correct: number): AnsweredQuestion[] {
  return Array.from({ length: n }, (_, i) => ({
    questionId: `${topic}-${i + 1}`,
    subject: "biology",
    topic,
    correct: i < correct,
  }));
}

describe("SyllabusMap", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  async function render(history: AnsweredQuestion[]) {
    const progress = buildSubjectProgress("biology", TOPICS, history);
    await act(async () => {
      root.render(
        <SyllabusMap subjectName="Biology" subjectSlug="biology" progress={progress} />,
      );
    });
  }

  it("shows coverage and readiness as two different numbers", async () => {
    // Ecology mastered, Nutrition weak, Soil untouched.
    await render([
      ...answersIn("Ecology of Populations", 10, 8),
      ...answersIn("Nutrition", 10, 2),
    ]);
    const text = container.textContent ?? "";
    expect(text).toContain("Topic coverage");
    expect(text).toContain("67%");
    expect(text).toContain("2 of 3 topics attempted");
    expect(text).toContain("Exam readiness");
    expect(text).toContain("33%");
    expect(text).toContain("1 of 3 topics mastered");
  });

  it("labels each tile mastered, in progress or not started", async () => {
    await render([
      ...answersIn("Ecology of Populations", 10, 8),
      ...answersIn("Nutrition", 10, 2),
    ]);
    const text = container.textContent ?? "";
    expect(text).toContain("Ecology of Populations");
    expect(text).toContain("Mastered");
    expect(text).toContain("Nutrition");
    expect(text).toContain("In progress");
    expect(text).toContain("Soil");
    expect(text).toContain("Not started");
    // The weak topic says what mastering it takes.
    expect(text).toContain("reach 70% to master it");
  });

  it("tells a student with no history how to start earning", async () => {
    await render([]);
    const text = container.textContent ?? "";
    expect(text).toContain("0%");
    expect(text).toContain("Nothing earned here yet");
    expect(
      container.querySelector('a[href="/practice?subject=biology"]'),
    ).not.toBeNull();
  });
});
