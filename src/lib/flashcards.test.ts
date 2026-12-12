import { describe, expect, it } from "vitest";
import type { PracticeQuestion } from "./jamb";
import {
  FREE_FLASHCARDS,
  canFlip,
  freeFlipsLeft,
  deckForTopic,
  flashcardSubjectPath,
  flashcardTopicPath,
  flashcardTopics,
  revealCard,
  servedDeck,
  shuffled,
  toFront,
} from "./flashcards";

function q(id: string, topic: string, answer = 1): PracticeQuestion {
  return {
    id,
    topic,
    question: `Question ${id}?`,
    options: ["a", "b", "c", "d"],
    answer,
    explanation: `Why ${id}.`,
  };
}

const bank: PracticeQuestion[] = [
  ...Array.from({ length: 15 }, (_, i) => q(`alg-${i}`, "Algebra")),
  q("geo-0", "Geometry"),
  q("geo-1", "Geometry"),
];

describe("flashcard topics and decks", () => {
  it("lists topics with card counts adding up to the bank", () => {
    const topics = flashcardTopics(bank);
    expect(topics).toEqual([
      { topic: "Algebra", count: 15 },
      { topic: "Geometry", count: 2 },
    ]);
    expect(topics.reduce((n, t) => n + t.count, 0)).toBe(bank.length);
  });

  it("builds a deck from only the chosen topic, in bank order", () => {
    const deck = deckForTopic(bank, "Algebra");
    expect(deck).toHaveLength(15);
    expect(deck[0].id).toBe("alg-0");
    expect(deckForTopic(bank, "No such topic")).toEqual([]);
  });
});

describe("free limit: first 10 flips per subject, across topics", () => {
  it("serves 10 new cards with nothing flipped; subscribers get all", () => {
    const deck = deckForTopic(bank, "Algebra");
    expect(FREE_FLASHCARDS).toBe(10);
    expect(servedDeck(deck, false)).toHaveLength(10);
    expect(servedDeck(deck, true)).toHaveLength(15);
  });

  it("flips spent in another topic shrink this topic's allowance", () => {
    const deck = deckForTopic(bank, "Algebra");
    // 8 flipped elsewhere in the subject: only 2 new cards here.
    expect(servedDeck(deck, false, new Set(), 8).map((q) => q.id)).toEqual([
      "alg-0",
      "alg-1",
    ]);
    // Subject cap reached in other topics: no new cards at all.
    expect(servedDeck(deck, false, new Set(), 10)).toEqual([]);
    expect(freeFlipsLeft(8)).toBe(2);
    expect(freeFlipsLeft(12)).toBe(0);
  });

  it("already-flipped cards stay served and re-flip free at the cap", () => {
    const deck = deckForTopic(bank, "Algebra");
    const flipped = new Set(["alg-12"]);
    expect(servedDeck(deck, false, flipped, 10).map((q) => q.id)).toEqual([
      "alg-12",
    ]);
    expect(canFlip(false, true, 10)).toBe(true);
    expect(canFlip(false, false, 10)).toBe(false);
    expect(canFlip(false, false, 9)).toBe(true);
    expect(canFlip(true, false, 99)).toBe(true);
  });

  it("reveals only inside the subject allowance", () => {
    const deck = deckForTopic(bank, "Algebra");
    expect(revealCard(deck, false, "alg-9")).toEqual({
      answer: 1,
      answerText: "b",
      explanation: "Why alg-9.",
    });
    expect(revealCard(deck, false, "alg-10")).toBeNull();
    // 10 already flipped in other topics locks even the first card here.
    expect(revealCard(deck, false, "alg-0", new Set(), 10)).toBeNull();
    expect(revealCard(deck, true, "alg-10")?.answerText).toBe("b");
    expect(revealCard(deck, true, "unknown")).toBeNull();
  });
});

describe("card fronts carry no answer", () => {
  it("front has question and options only", () => {
    const front = toFront(q("x", "Algebra", 2));
    expect(front).toEqual({
      id: "x",
      question: "Question x?",
      options: ["a", "b", "c", "d"],
    });
    expect(front).not.toHaveProperty("answer");
    expect(front).not.toHaveProperty("explanation");
  });
});

describe("paths and shuffle", () => {
  it("builds subject and encoded topic paths", () => {
    expect(flashcardSubjectPath("mathematics")).toBe("/flashcards/mathematics");
    expect(flashcardTopicPath("mathematics", "Sets & Logic")).toBe(
      "/flashcards/mathematics/Sets%20%26%20Logic",
    );
  });

  it("shuffles without mutating or losing cards", () => {
    const items = [1, 2, 3, 4, 5];
    const out = shuffled(items, () => 0);
    expect([...out].sort()).toEqual(items);
    expect(items).toEqual([1, 2, 3, 4, 5]);
  });
});
