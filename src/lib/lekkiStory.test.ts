import { describe, expect, it } from "vitest";
import {
  LEKKI_STORY,
  LEKKI_STORY_NOTICE,
  lekkiStoryFullText,
  lekkiStoryWordCount,
} from "./lekkiStory";
import { loadQuestionBank } from "./questions";

/** Words that carry no meaning on their own — the coverage test
 * ignores them and looks for the distinctive words instead. */
const STOPWORDS = new Set([
  "the", "and", "for", "with", "from", "that", "this", "what", "who",
  "when", "where", "which", "does", "into", "about", "after", "before",
  "over", "under", "between", "during", "through", "into", "been",
  "also", "into", "upon", "per",
]);

/** Distinctive tokens of a piece of text: words of 3+ letters
 * (stopwords dropped) plus digit groups (prefixed so they cannot
 * collide with words). */
function tokensOf(text: string): Set<string> {
  const out = new Set<string>();
  for (const word of text.toLowerCase().match(/[a-z]+/g) ?? []) {
    if (word.length >= 3 && !STOPWORDS.has(word)) out.add(word);
  }
  for (const digits of text.match(/[0-9]+/g) ?? []) {
    out.add(`#${digits}`);
  }
  return out;
}

describe("the Lekki Headmaster story", () => {
  it("covers all 12 chapters, in order, with the bank's chapter titles", async () => {
    const bank = await loadQuestionBank("lekki-headmaster", 1);
    const bankTopics = [...new Set(bank.map((q) => q.topic))].sort();
    expect(LEKKI_STORY.chapters).toHaveLength(12);
    expect(LEKKI_STORY.chapters.map((c) => c.number)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    ]);
    expect(LEKKI_STORY.chapters.map((c) => c.title).sort()).toEqual(bankTopics);
    expect(LEKKI_STORY.chapters[0].title).toBe("Dusk");
    expect(LEKKI_STORY.chapters[11].title).toBe("Dawn");
    for (const chapter of LEKKI_STORY.chapters) {
      expect(chapter.paragraphs.length).toBeGreaterThanOrEqual(2);
      for (const paragraph of chapter.paragraphs) {
        expect(paragraph.trim().length).toBeGreaterThan(40);
      }
    }
  });

  it("names the novel and its author, and says plainly it is a retelling, not the book", () => {
    expect(LEKKI_STORY.title).toBe("The Lekki Headmaster");
    expect(LEKKI_STORY.author).toBe("Kabir Alabi Garba");
    expect(LEKKI_STORY_NOTICE).toMatch(/retelling/i);
    expect(LEKKI_STORY_NOTICE).toMatch(/not the text of the book/i);
    expect(LEKKI_STORY.intro.join(" ")).toMatch(/12 chapters/);
  });

  it("lists the main characters and the themes", () => {
    expect(LEKKI_STORY.characters.length).toBeGreaterThanOrEqual(20);
    for (const person of LEKKI_STORY.characters) {
      expect(person.name.trim().length).toBeGreaterThan(0);
      expect(person.role.trim().length).toBeGreaterThan(0);
      expect(person.detail.trim().length).toBeGreaterThan(20);
    }
    const names = LEKKI_STORY.characters.map((p) => p.name);
    for (const name of ["Bepo Adewale", "Mrs. Ibidun Gloss", "Mr. Fafore", "Chief Didi Ogba"]) {
      expect(names).toContain(name);
    }
    expect(LEKKI_STORY.themes.length).toBeGreaterThanOrEqual(5);
    for (const theme of LEKKI_STORY.themes) {
      expect(theme.text.trim().length).toBeGreaterThan(20);
    }
  });

  it("is substantial enough to read: thousands of words, not a summary stub", () => {
    expect(lekkiStoryWordCount()).toBeGreaterThan(3000);
  });

  it("covers every question in the bank: each correct answer's facts are findable in the story", async () => {
    const bank = await loadQuestionBank("lekki-headmaster", 1);
    expect(bank).toHaveLength(100);
    const storyTokens = tokensOf(lekkiStoryFullText());
    const uncovered: string[] = [];
    for (const question of bank) {
      const correct = question.options[question.answer];
      const optionTokens = tokensOf(correct);
      expect(optionTokens.size).toBeGreaterThan(0);
      const covered = [...optionTokens].some((token) => storyTokens.has(token));
      if (!covered) uncovered.push(`${question.id} (${question.topic}): ${correct}`);
    }
    expect(uncovered).toEqual([]);
  });
});
