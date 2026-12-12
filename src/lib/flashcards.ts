/**
 * Flashcards — flip-card revision by subject and topic.
 *
 * Flow (the owner's design): Flashcards → the available
 * subjects → a subject's topics → the flashcards for that
 * topic. Cards are generated from the verified question bank
 * the student is currently on (their rotating set): the front
 * is the question with its options to think over, the back —
 * revealed only on flip, from the server — is the correct
 * option and the bank's explanation. No new content is
 * invented and no answer ever sits in the page data: fronts
 * carry no answer key, exactly like the exam room and the
 * novel chapter quiz.
 *
 * Free limit (owner's rule): a non-subscriber gets the first
 * FREE_FLASHCARDS flips per SUBJECT — 10 in total across all
 * topics of that subject, not 10 per topic — then the
 * subscribe prompt; subscribers flip everything. Flips are
 * recorded server-side (FlashcardFlip) and the reveal checks
 * the subject total under a lock, so switching topics or
 * hand-typing a request cannot reset the count. Re-flipping
 * a card already flipped is free. Browsing subjects/topics
 * uses no test start.
 */

import { FREE_ANSWERS, type PracticeQuestion, type SubjectSlug } from "./jamb";
import { questionsForTopic, topicSummaries, type TopicSummary } from "./topics";

/** Free flips per subject (across topics) for a non-subscriber — the usual 10. */
export const FREE_FLASHCARDS = FREE_ANSWERS;

/** A card front: everything the browser may see before the flip. No answer. */
export interface FlashcardFront {
  id: string;
  question: string;
  options: string[];
  image?: string;
}

/** A card back, returned by the server only when the student flips. */
export interface FlashcardBack {
  answer: number;
  answerText: string;
  explanation?: string;
}

/** Topics of a subject with card counts — one card per bank question. */
export function flashcardTopics(bank: PracticeQuestion[]): TopicSummary[] {
  return topicSummaries(bank);
}

/**
 * The deck for one topic, in bank order. Shuffling for study
 * happens on the fronts, after the free slice is chosen.
 */
export function deckForTopic(
  bank: PracticeQuestion[],
  topic: string,
): PracticeQuestion[] {
  return questionsForTopic(bank, topic);
}

/** Free flips left in a subject after `flippedInSubject` distinct flips. */
export function freeFlipsLeft(flippedInSubject: number): number {
  return Math.max(0, FREE_FLASHCARDS - flippedInSubject);
}

/**
 * The part of a topic deck this student may flip: subscribers
 * get all of it. A non-subscriber gets cards they already
 * flipped in this topic (re-flips are free) plus up to their
 * remaining subject allowance of new cards, in bank order —
 * the 10 is per subject across topics, so flips spent in
 * another topic shrink what is served here.
 */
export function servedDeck(
  deck: PracticeQuestion[],
  subscribed: boolean,
  flippedIds: ReadonlySet<string> = new Set(),
  flippedInSubject: number = flippedIds.size,
): PracticeQuestion[] {
  if (subscribed) return deck;
  let allowance = freeFlipsLeft(flippedInSubject);
  return deck.filter((q) => {
    if (flippedIds.has(q.id)) return true;
    if (allowance <= 0) return false;
    allowance -= 1;
    return true;
  });
}

/**
 * May this flip go ahead? Subscribers and re-flips always;
 * a new card only while the subject total is under the cap.
 */
export function canFlip(
  subscribed: boolean,
  alreadyFlipped: boolean,
  flippedInSubject: number,
): boolean {
  return subscribed || alreadyFlipped || flippedInSubject < FREE_FLASHCARDS;
}

/** Strip a question down to its card front — the answer never leaves the server. */
export function toFront(q: PracticeQuestion): FlashcardFront {
  return {
    id: q.id,
    question: q.question,
    options: [...q.options],
    ...(q.image ? { image: q.image } : {}),
  };
}

/**
 * Reveal one card's back, if this student may flip it: in
 * the topic deck and inside their subject allowance (or
 * already flipped). Null for a locked/unknown card. The
 * server records the flip before calling this — see
 * flashcardFlips.ts.
 */
export function revealCard(
  deck: PracticeQuestion[],
  subscribed: boolean,
  id: string,
  flippedIds: ReadonlySet<string> = new Set(),
  flippedInSubject: number = flippedIds.size,
): FlashcardBack | null {
  const q = servedDeck(deck, subscribed, flippedIds, flippedInSubject).find(
    (x) => x.id === id,
  );
  if (!q) return null;
  return {
    answer: q.answer,
    answerText: q.options[q.answer],
    ...(q.explanation ? { explanation: q.explanation } : {}),
  };
}

/** Shuffle card fronts for study (Fisher–Yates), leaving the input untouched. */
export function shuffled<T>(items: T[], random: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Flashcards home: the available subjects. */
export function flashcardsPath(): string {
  return "/flashcards";
}

/** One subject's topic list. */
export function flashcardSubjectPath(slug: SubjectSlug): string {
  return `/flashcards/${slug}`;
}

/** One topic's deck. The topic is encoded so any topic name travels safely. */
export function flashcardTopicPath(slug: SubjectSlug, topic: string): string {
  return `/flashcards/${slug}/${encodeURIComponent(topic)}`;
}
