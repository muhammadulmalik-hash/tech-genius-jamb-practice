import { describe, expect, it } from "vitest";
import { chapterByNumber, chapterProgress, novelChapterInfos, questionsForChapter } from "./novelChapters";
import { WOUNDS_STORY } from "./woundsStory";

const qs = WOUNDS_STORY.chapters.flatMap((c) =>
  Array.from({ length: c.number }, (_, i) => ({ id: `q${c.number}-${i}`, topic: c.title })),
);

describe("novelChapters", () => {
  it("lists all 11 chapters with counts and practice links", () => {
    const infos = novelChapterInfos(qs);
    expect(infos).toHaveLength(11);
    expect(infos[0]).toMatchObject({ number: 1, questionCount: 1, href: "/practice/wounds-to-wings/chapter/1" });
    expect(infos[10].questionCount).toBe(11);
  });
  it("filters questions by chapter and rejects unknown chapters", () => {
    expect(questionsForChapter(qs, 3)).toHaveLength(3);
    expect(questionsForChapter(qs, 99)).toEqual([]);
    expect(chapterByNumber(99)).toBeNull();
  });
  it("computes progress from distinct answered ids", () => {
    expect(chapterProgress(["a", "b", "c", "d"], ["a", "c", "c", "x"]))
      .toEqual({ answered: 2, total: 4, percent: 50 });
    expect(chapterProgress([], ["a"])).toEqual({ answered: 0, total: 0, percent: 0 });
  });
});
