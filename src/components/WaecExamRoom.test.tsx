// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import WaecExamRoom from "./WaecExamRoom";
import type { WaecClientQuestion, WaecReviewItem } from "@/lib/waec";

// React 19's act() needs this flag in a test environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const QUESTIONS: WaecClientQuestion[] = [1, 2, 3].map((n) => ({
  id: `waec-mat-2024-00${n}`,
  number: n,
  topic: "Indices",
  stem: `WAEC question ${n}?`,
  options: [
    { letter: "A", text: `Q${n} option A` },
    { letter: "B", text: `Q${n} option B` },
    { letter: "C", text: `Q${n} option C` },
    { letter: "D", text: `Q${n} option D` },
  ],
  ...(n === 2 ? { image: "/images/waec/mathematics/2024/waec-2024-mat-obj-21.jpeg" } : {}),
}));

const fetchMock = vi.fn();

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function renderRoom(
  questions: WaecClientQuestion[] = QUESTIONS,
  title = "WAEC Mathematics 2024 Objective",
  subject = "mathematics",
  year = 2024,
) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <WaecExamRoom title={title} subject={subject} year={year} questions={questions} />,
    );
  });
  return container;
}

function buttonByText(text: string): HTMLButtonElement {
  const found = [...(container as HTMLDivElement).querySelectorAll("button")].find((b) =>
    b.textContent?.includes(text),
  );
  if (!found) throw new Error(`No button with text: ${text}`);
  return found as HTMLButtonElement;
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  root = null;
  if (container) {
    container.remove();
    container = null;
  }
  vi.unstubAllGlobals();
});

describe("WaecExamRoom", () => {
  it("shows the first question with its options, in paper order", () => {
    const el = renderRoom();
    expect(el.textContent).toContain("Question 1 of 3");
    expect(el.textContent).toContain("WAEC question 1?");
    expect(el.textContent).toContain("Q1 option A");
    expect(el.textContent).toContain("0 of 3 answered");
  });

  it("selects an answer and moves to the next question", () => {
    const el = renderRoom();
    act(() => {
      buttonByText("Q1 option B").click();
    });
    expect(el.textContent).toContain("1 of 3 answered");
    expect(
      (buttonByText("Q1 option B") as HTMLButtonElement).getAttribute("aria-pressed"),
    ).toBe("true");
    act(() => {
      buttonByText("Next →").click();
    });
    expect(el.textContent).toContain("Question 2 of 3");
    expect(el.textContent).toContain("WAEC question 2?");
  });

  it("shows the diagram image only on the question that has one", () => {
    const el = renderRoom();
    expect(el.querySelector("img")).toBeNull();
    act(() => {
      buttonByText("Next →").click();
    });
    const img = el.querySelector("img");
    expect(img).not.toBeNull();
    expect(img?.getAttribute("src")).toBe("/images/waec/mathematics/2024/waec-2024-mat-obj-21.jpeg");
  });

  it("jumps to a question from the grid", () => {
    const el = renderRoom();
    act(() => {
      el.querySelector('button[aria-label="Question 3"]')!.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
    });
    expect(el.textContent).toContain("Question 3 of 3");
  });

  it("submits ids + chosen letters and shows the score with the worked solutions", async () => {
    const review: WaecReviewItem[] = QUESTIONS.map((q, i) => ({
      id: q.id,
      number: q.number,
      topic: q.topic,
      stem: q.stem,
      options: q.options,
      chosen: i === 0 ? "B" : i === 1 ? "A" : null,
      correct: "B",
      solution: `Worked solution for question ${q.number}.`,
    }));
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        result: { correct: 1, total: 3, percent: 33 },
        review,
      }),
    });
    const el = renderRoom();
    act(() => {
      buttonByText("Q1 option B").click();
    });
    act(() => {
      buttonByText("Next →").click();
    });
    act(() => {
      buttonByText("Q2 option A").click();
    });
    // The submit asks twice: one tap arms it, the next submits.
    act(() => {
      buttonByText("Submit test").click();
    });
    expect(el.textContent).toContain("Tap again to submit");
    await act(async () => {
      buttonByText("Tap again to submit").click();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/waec/attempts",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          subject: "mathematics",
          year: 2024,
          answers: [
            { id: "waec-mat-2024-001", chosen: "B" },
            { id: "waec-mat-2024-002", chosen: "A" },
            { id: "waec-mat-2024-003", chosen: null },
          ],
        }),
      }),
    );
    expect(el.textContent).toContain("1 out of 3 correct (33%)");
    expect(el.textContent).toContain("Worked solution for question 1.");
    // The chosen option is the correct one, so it is marked as such;
    // the wrong choice on question 2 is marked as the student's answer.
    expect(el.textContent).toContain("Correct answer");
    expect(el.textContent).toContain("Your answer");
    expect(el.textContent).toContain("You did not answer this question.");
  });

  it("shows the error when marking fails, and stays on the test", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      json: async () => ({ error: "That WAEC paper is not available." }),
    });
    const el = renderRoom();
    act(() => {
      buttonByText("Submit test").click();
    });
    await act(async () => {
      buttonByText("Tap again to submit").click();
    });
    expect(el.textContent).toContain("That WAEC paper is not available.");
    expect(el.textContent).toContain("Question 1 of 3");
  });

  it("renders a topic-less paper without a topic label, and a review with no solutions", async () => {
    // Adopted Myschool questions carry no topic and (mostly) no
    // solution: the room must show the correct answer and never
    // a blank or broken solution panel.
    const topicless: WaecClientQuestion[] = [1, 2].map((n) => ({
      id: `waec-phy-2024-00${n}`,
      number: n,
      stem: `Physics question ${n}?`,
      options: [
        { letter: "A", text: `Q${n} option A` },
        { letter: "B", text: `Q${n} option B` },
        { letter: "C", text: `Q${n} option C` },
        { letter: "D", text: `Q${n} option D` },
      ],
    }));
    const review: WaecReviewItem[] = topicless.map((q, i) => ({
      id: q.id,
      number: q.number,
      stem: q.stem,
      options: q.options,
      chosen: i === 0 ? "B" : null,
      correct: "B",
      solution: "",
    }));
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        result: { correct: 1, total: 2, percent: 50 },
        review,
      }),
    });
    const el = renderRoom(topicless, "WAEC Physics 2024 Objective", "physics", 2024);
    expect(el.textContent).toContain("Question 1 of 2");
    expect(el.textContent).not.toContain("Indices");
    act(() => {
      buttonByText("Submit test").click();
    });
    await act(async () => {
      buttonByText("Tap again to submit").click();
    });
    expect(el.textContent).toContain("1 out of 2 correct (50%)");
    expect(el.textContent).toContain("Correct answer");
    expect(el.textContent).not.toContain("Worked solution");
  });
});
