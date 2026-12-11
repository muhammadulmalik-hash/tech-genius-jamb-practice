// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import MistakesRoom from "./MistakesRoom";
import { MISTAKES_STORAGE_KEY, type StoredMistakes } from "@/lib/mistakes";

// React 19's act() needs this flag in a test environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const stored: StoredMistakes = {
  attemptTitle: "Physics Practice",
  questions: [
    {
      id: "phy-1",
      subject: "physics",
      topic: "Capacitors",
      question: "First retry question?",
      options: ["One", "Two", "Three", "Four"],
      answer: 3,
      explanation: "Because four.",
    },
    {
      id: "phy-2",
      subject: "physics",
      topic: "Waves",
      question: "Second retry question?",
      options: ["Alpha", "Beta", "Gamma", "Delta"],
      answer: 0,
    },
    {
      id: "phy-3",
      subject: "physics",
      topic: "Optics",
      question: "Third retry question?",
      options: ["Red", "Green", "Blue", "Black"],
      answer: 1,
    },
  ],
};

describe("MistakesRoom navigation", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    sessionStorage.setItem(MISTAKES_STORAGE_KEY, JSON.stringify(stored));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    sessionStorage.clear();
  });

  async function render() {
    await act(async () => {
      root.render(<MistakesRoom />);
    });
  }

  function button(label: string): HTMLButtonElement {
    const found = [...container.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === label,
    );
    if (!found) throw new Error(`button not found: ${label}`);
    return found as HTMLButtonElement;
  }

  async function click(el: HTMLElement) {
    await act(async () => {
      el.click();
    });
  }

  it("shows Previous/Next and the jump navigator before answering", async () => {
    await render();
    expect(container.textContent).toContain("Question 1 of 3");
    expect(button("← Previous")).toBeTruthy();
    expect(button("Next →")).toBeTruthy();
    expect(container.querySelector('[aria-label="Question navigator"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Go to question 3"]')).not.toBeNull();
  });

  it("Next and Previous move between questions without answering", async () => {
    await render();
    await click(button("Next →"));
    expect(container.textContent).toContain("Question 2 of 3");
    expect(container.textContent).toContain("Second retry question?");
    await click(button("Next →"));
    expect(container.textContent).toContain("Question 3 of 3");
    await click(button("← Previous"));
    expect(container.textContent).toContain("Question 2 of 3");
  });

  it("the navigator jumps straight to a question", async () => {
    await render();
    const target = container.querySelector('[aria-label="Go to question 3"]') as HTMLElement;
    await click(target);
    expect(container.textContent).toContain("Question 3 of 3");
    expect(container.textContent).toContain("Third retry question?");
  });

  it("Previous is disabled on the first question and the last question ends the retry", async () => {
    await render();
    expect(button("← Previous").disabled).toBe(true);
    const target = container.querySelector('[aria-label="Go to question 3"]') as HTMLElement;
    await click(target);
    await click(button("See your retry score"));
    expect(container.textContent).toContain("Retry complete");
    expect(container.textContent).toContain("You got 0 of 3 right this time");
  });

  it("answering still marks at once and the pick survives navigating away and back", async () => {
    await render();
    await click(button("D. Four"));
    expect(container.textContent).toContain("Correct — well done.");
    expect(container.textContent).toContain("Why:");
    await click(button("Next →"));
    expect(container.textContent).toContain("Question 2 of 3");
    await click(button("← Previous"));
    expect(container.textContent).toContain("Question 1 of 3");
    // The earlier pick is still shown as answered — not reset,
    // and not counted twice in the final score.
    expect(container.textContent).toContain("Correct — well done.");
    const target = container.querySelector('[aria-label="Go to question 3"]') as HTMLElement;
    await click(target);
    await click(button("See your retry score"));
    expect(container.textContent).toContain("You got 1 of 3 right this time");
  });
});
