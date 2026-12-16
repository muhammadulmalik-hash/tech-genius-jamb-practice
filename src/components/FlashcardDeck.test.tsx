// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import FlashcardDeck from "./FlashcardDeck";
import type { FlashcardFront } from "@/lib/flashcards";

// React 19's act() needs this flag in a test environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fronts: FlashcardFront[] = [
  { id: "q1", question: "First question?", options: ["Alpha", "Beta"] },
  { id: "q2", question: "Second question?", options: ["Gamma", "Delta"] },
];

describe("FlashcardDeck flip", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    localStorage.clear();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  function button(label: string) {
    const found = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === label,
    );
    if (!found) throw new Error(`button not found: ${label}`);
    return found;
  }

  it("starts face-up with no answer in the page, then flips to the back", async () => {
    const reveal = vi.fn(async () => ({
      answer: 1,
      answerText: "Beta",
      explanation: "Because beta.",
    }));
    await act(async () => {
      root.render(<FlashcardDeck fronts={fronts} deckKey="test" reveal={reveal} />);
    });

    const flipEl = container.querySelector('[data-testid="flashcard-flip"]');
    expect(flipEl?.getAttribute("data-flipped")).toBe("false");
    expect(flipEl?.className).not.toContain("flashcard-inner-flipped");
    expect(container.textContent).toContain("First question?");
    expect(container.textContent).not.toContain("Because beta.");

    await act(async () => {
      button("Flip card").dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(reveal).toHaveBeenCalledTimes(1);
    expect(reveal).toHaveBeenCalledWith("q1");
    const flipped = container.querySelector('[data-testid="flashcard-flip"]');
    expect(flipped?.getAttribute("data-flipped")).toBe("true");
    expect(flipped?.className).toContain("flashcard-inner-flipped");
    expect(container.textContent).toContain("Answer: B. Beta");
    expect(container.textContent).toContain("Because beta.");
    // Mark buttons live outside the flipping element.
    expect(flipped?.contains(button("I knew it"))).toBe(false);
    expect(flipped?.contains(button("Still learning"))).toBe(false);
  });

  it("marking moves to the next card face-up and keeps the mark on device", async () => {
    const reveal = vi.fn(async () => ({ answer: 0, answerText: "Alpha" }));
    await act(async () => {
      root.render(<FlashcardDeck fronts={fronts} deckKey="test" reveal={reveal} />);
    });
    await act(async () => {
      button("Flip card").dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await act(async () => {
      button("I knew it").dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const flipEl = container.querySelector('[data-testid="flashcard-flip"]');
    expect(flipEl?.getAttribute("data-flipped")).toBe("false");
    expect(container.textContent).toContain("Second question?");
    expect(container.textContent).toContain("Card 2 of 2 · 1 known");
    expect(JSON.parse(localStorage.getItem("flashcards:test") ?? "{}")).toEqual({
      q1: "known",
    });
  });
});
