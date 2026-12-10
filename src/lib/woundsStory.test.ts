import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { WOUNDS_STORY, woundsStoryFullText, woundsStoryWordCount } from "./woundsStory";
import { WOUNDS_STORY_PATH } from "./jamb";

interface BankQuestion {
  id: string;
  topic: string;
  question: string;
  options: string[];
  answer: number;
  explanation?: string;
  group?: number;
}

function loadBank(file: string): BankQuestion[] {
  return JSON.parse(
    readFileSync(new URL(`../../data/questions/${file}`, import.meta.url), "utf8"),
  ) as BankQuestion[];
}

/** The distinctive words of an answer: split on anything that is not a letter or
 * a digit, drop words shorter than 3 letters and the handful of
 * words too common to prove anything. */
const STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "was", "were",
  "are", "has", "have", "had", "his", "her", "him", "she", "who", "what",
  "when", "where", "which", "about", "after", "before", "because", "into",
  "over", "under", "between", "through", "during", "would", "could",
  "should", "their", "them", "then", "than", "also", "only", "more",
  "most", "some", "such", "very", "just", "like", "one", "two", "all",
  "any", "not", "but", "its", "his", "our", "your",
]);

function answerTokens(answer: string): string[] {
  return answer
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

describe("woundsStory", () => {
  it("is the Wounds to Wings novel by Samuel Adekoya", () => {
    expect(WOUNDS_STORY.title).toBe("Wounds to Wings");
    expect(WOUNDS_STORY.author).toBe("Samuel Adekoya");
  });

  it("retells all 11 chapters in order", () => {
    expect(WOUNDS_STORY.chapters.map((c) => c.number)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    ]);
    expect(WOUNDS_STORY.chapters.map((c) => c.title)).toEqual([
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
    ]);
    for (const chapter of WOUNDS_STORY.chapters) {
      expect(chapter.paragraphs.length).toBeGreaterThanOrEqual(3);
      expect(chapter.paragraphs.join(" ").length).toBeGreaterThan(500);
    }
  });

  it("names at least 20 characters and at least 5 themes", () => {
    expect(WOUNDS_STORY.characters.length).toBeGreaterThanOrEqual(20);
    expect(WOUNDS_STORY.themes.length).toBeGreaterThanOrEqual(5);
    for (const person of WOUNDS_STORY.characters) {
      expect(person.name.length).toBeGreaterThan(0);
      expect(person.detail.length).toBeGreaterThan(20);
    }
  });

  it("is a complete retelling, not a short summary — over 8,000 words", () => {
    expect(woundsStoryWordCount()).toBeGreaterThan(8000);
  });

  it("every practice question's correct answer is findable in the story", () => {
    const story = woundsStoryFullText().toLowerCase();
    const banks = [
      loadBank("wounds-to-wings.json"),
      loadBank("wounds-to-wings-batch2.json"),
    ];
    for (const bank of banks) {
      expect(bank.length).toBe(70);
      const ids = new Set<string>();
      for (const q of bank) {
        expect(ids.has(q.id)).toBe(false);
        ids.add(q.id);
        expect(q.options.length).toBe(4);
        expect(q.answer).toBeGreaterThanOrEqual(0);
        expect(q.answer).toBeLessThan(4);
        expect(q.question.length).toBeLessThanOrEqual(2000);
        expect(q.explanation).toBeTruthy();
        const tokens = answerTokens(q.options[q.answer]);
        expect(tokens.length).toBeGreaterThan(0);
        expect(tokens.some((t) => story.includes(t))).toBe(true);
      }
    }
  });

  it("every English-bank novel question's correct answer is findable in the story", () => {
    const story = woundsStoryFullText().toLowerCase();
    const banks = [
      loadBank("english.json"),
      loadBank("english-batch2.json"),
    ];
    for (const bank of banks) {
      const novel = bank.filter(
        (q) => q.topic === "Prescribed reading text (novel)",
      );
      expect(novel.length).toBe(70);
      for (const q of novel) {
        expect(q.options.length).toBe(4);
        expect(q.question.length).toBeLessThanOrEqual(2000);
        expect(q.explanation).toBeTruthy();
        const tokens = answerTokens(q.options[q.answer]);
        expect(tokens.length).toBeGreaterThan(0);
        expect(tokens.some((t) => story.includes(t))).toBe(true);
      }
    }
  });

  it("the English mock structure is novel 10 and cloze 5 per group, 60 per group", () => {
    // The user's new structure: the novel slot is 10 per group and
    // the cloze passage slot is 5 per group, so English stays 60
    // per group and the mock stays 180 in total.
    const expected: Record<string, number> = {
      Comprehension: 5,
      Summary: 5,
      "Cloze passage": 5,
      "Prescribed reading text (novel)": 10,
      "Sentence interpretation": 5,
      Antonyms: 5,
      Synonyms: 5,
      "Basic grammar": 10,
      Vowels: 2,
      Consonants: 2,
      Rhymes: 2,
      "Word stress": 2,
      "Emphatic stress": 2,
    };
    for (const file of ["english.json", "english-batch2.json"]) {
      const bank = loadBank(file);
      expect(bank.length).toBe(420);
      for (let group = 1; group <= 7; group++) {
        const inGroup = bank.filter((q) => q.group === group);
        expect(inGroup.length).toBe(60);
        const counts: Record<string, number> = {};
        for (const q of inGroup) counts[q.topic] = (counts[q.topic] ?? 0) + 1;
        expect(counts).toEqual(expected);
        // The novel slot draws Wounds to Wings, not the old novel:
        // every novel question in the group is a new eng-ww question.
        const novel = inGroup.filter(
          (q) => q.topic === "Prescribed reading text (novel)",
        );
        expect(novel.length).toBe(10);
        expect(novel.every((q) => q.id.startsWith("eng-ww"))).toBe(true);
      }
    }
  });

  it("no Lekki Headmaster reference remains in the novel paths", () => {
    // The old novel is gone entirely: the story, both practice
    // banks, and the English banks' novel questions must not
    // mention it — not the title, the slug, or its people and
    // places (Stardom, Bepo).
    const story = woundsStoryFullText();
    expect(story.toLowerCase()).not.toContain("lekki");
    const practice = [
      ...loadBank("wounds-to-wings.json"),
      ...loadBank("wounds-to-wings-batch2.json"),
    ];
    const practiceText = JSON.stringify(practice).toLowerCase();
    expect(practiceText).not.toContain("lekki");
    expect(practiceText).not.toContain("stardom");
    expect(practiceText).not.toContain("bepo");
    for (const file of ["english.json", "english-batch2.json"]) {
      const novel = loadBank(file).filter(
        (q) => q.topic === "Prescribed reading text (novel)",
      );
      const text = JSON.stringify(novel).toLowerCase();
      expect(text).not.toContain("lekki");
      expect(text).not.toContain("stardom");
      expect(text).not.toContain("bepo");
    }
  });

  it("the story page exists at the Wounds to Wings path and requires sign-in", () => {
    expect(WOUNDS_STORY_PATH).toBe("/practice/wounds-to-wings/story");
    const pagePath = new URL(
      "../../src/app/practice/wounds-to-wings/story/page.tsx",
      import.meta.url,
    );
    expect(existsSync(pagePath)).toBe(true);
    const source = readFileSync(pagePath, "utf8");
    // Sign-in is required before the story is shown: the page
    // calls requireUser with its own path, and is free to read.
    expect(source).toContain('requireUser("/practice/wounds-to-wings/story")');
    expect(source).toContain("WOUNDS_STORY");
    expect(source).toContain("robots: { index: false, follow: false }");
  });
});
