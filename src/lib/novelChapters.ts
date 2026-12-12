import { WOUNDS_STORY } from "./woundsStory";
import type { PracticeQuestion } from "./jamb";

/** Phase 1 slice 6: Wounds to Wings chapter mastery.
 * Chapter practice draws on every novel bank (the two rotating
 * sets + the mastery expansion files); topic = chapter title. */
export const NOVEL_MASTERY_FILES = [
  "wounds-to-wings.json",
  "wounds-to-wings-batch2.json",
  "wounds-mastery-a.json",
  "wounds-mastery-b.json",
  "wounds-mastery-c.json",
  "wounds-mastery-d.json",
] as const;

export interface NovelChapterInfo {
  number: number;
  title: string;
  questionCount: number;
  href: string;
  storyHref: string;
}

export function novelChapterInfos(
  questions: Pick<PracticeQuestion, "topic">[],
): NovelChapterInfo[] {
  return WOUNDS_STORY.chapters.map((c) => ({
    number: c.number,
    title: c.title,
    questionCount: questions.filter((q) => q.topic === c.title).length,
    href: `/practice/wounds-to-wings/chapter/${c.number}`,
    storyHref: `/practice/wounds-to-wings/story#chapter-${c.number}`,
  }));
}

export function chapterByNumber(n: number) {
  return WOUNDS_STORY.chapters.find((c) => c.number === n) ?? null;
}

export function questionsForChapter<T extends Pick<PracticeQuestion, "topic">>(
  questions: T[],
  chapterNumber: number,
): T[] {
  const chapter = chapterByNumber(chapterNumber);
  if (!chapter) return [];
  return questions.filter((q) => q.topic === chapter.title);
}

/** Progress = distinct answered ids in this chapter / chapter total. */
export function chapterProgress(
  chapterQuestionIds: string[],
  answeredIds: Iterable<string>,
): { answered: number; total: number; percent: number } {
  const answeredSet = new Set(answeredIds);
  const answered = chapterQuestionIds.filter((id) => answeredSet.has(id)).length;
  const total = chapterQuestionIds.length;
  return { answered, total, percent: total ? Math.round((answered / total) * 100) : 0 };
}

export const NOVEL_PROGRESS_KEY = "tg-novel-answered-v1";
/** Free students get the same first-10 taste as other practice. */
export const NOVEL_FREE_QUESTIONS = 10;
