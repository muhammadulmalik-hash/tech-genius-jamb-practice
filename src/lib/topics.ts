/**
 * Topic practice — practise one syllabus topic at a time.
 *
 * Every question in the bank already carries a `topic` tag (the
 * NERDC syllabus topic, or a chapter title for the practice-only
 * novel — see PracticeQuestion in ./jamb), so topic practice is
 * the existing practice flow with the bank filtered to one
 * topic: subject → topic list → straight into an untimed
 * drill in the same exam room, pinned the same way, marked on
 * submit with the same explanations. There is no year tag in
 * the bank (no `year` field on any question), so there is no
 * by-year practice — topic only.
 *
 * The free limits apply exactly as they do to practice by
 * subject, because nothing here is a new path around them:
 * - a topic drill is a NEW test start, so it counts towards
 *   the 5 free test starts (FREE_TEST_LIMIT in ./freeTestLimit)
 *   — its session key is its own (see topicSessionKey), the
 *   page checks freeTestLimitReached before pinning, and
 *   getOrCreateExamPin re-checks atomically when it writes the
 *   pin, flagging the row freeStart for an unpaid student;
 * - inside the drill, the 10 free answers (FREE_ANSWERS) and
 *   the 10-stem view budget (FREE_VIEW_LIMIT) are enforced by
 *   the same exam room, question endpoint and scoring route,
 *   all keyed by the drill's session key.
 * Resuming a drill already started is not a new start, exactly
 * like resuming a subject practice session.
 *
 * Explanations come on submit, in the results review — the
 * same as every other practice session. Instant per-question
 * explanations would need the answer key in the browser, which
 * the delivery design deliberately never allows (see
 * ClientQuestion in ./jamb), so topic practice does not add
 * them.
 */

import {
  pickQuestions,
  practiceSubjectBySlug,
  type AssembledExam,
  type PracticeQuestion,
  type SubjectSlug,
} from "./jamb";

/** One topic of a subject, with how many questions the bank holds for it. */
export interface TopicSummary {
  topic: string;
  count: number;
}

/**
 * The topics of one subject's bank with their question counts,
 * in alphabetical order so a long list (some subjects carry
 * nearly 50 topics) is easy to scan. The counts always add up
 * to the bank's size: every question has exactly one topic.
 */
export function topicSummaries(bank: PracticeQuestion[]): TopicSummary[] {
  const counts = new Map<string, number>();
  for (const q of bank) {
    counts.set(q.topic, (counts.get(q.topic) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([topic, count]) => ({ topic, count }))
    .sort((a, b) => a.topic.localeCompare(b.topic));
}

/** The bank's questions for one topic, in bank order. An unknown topic gives none. */
export function questionsForTopic(
  bank: PracticeQuestion[],
  topic: string,
): PracticeQuestion[] {
  return bank.filter((q) => q.topic === topic);
}

/**
 * How many questions a topic drill holds. Clicking "Practise
 * this topic" goes straight into the exam room with every
 * question on the topic — there is no drill-size chooser. A
 * valid count already in the address (an older link, or
 * returning from the subscribe prompt) is honoured so that
 * exact drill resumes; anything else defaults to the whole
 * topic.
 */
export function topicDrillCount(topicSize: number, rawCount?: string): number {
  const requested = Number(rawCount);
  return Number.isInteger(requested) && requested >= 1 && requested <= topicSize
    ? requested
    : topicSize;
}

/**
 * Assemble an untimed topic drill: the subject's bank filtered
 * to the one topic, shuffled like every practice session (the
 * page always shuffles), capped at the count the student chose
 * and never more than the topic holds. Mode is "practice" and
 * there is no timer, so the exam room, the pin, the scoring
 * route and the results review treat it exactly like practice
 * by subject. Throws when the subject is unknown or the topic
 * holds no questions in this bank — the page only ever offers
 * topics the bank carries, so a throw means a hand-typed
 * address, and the page checks before calling.
 */
export function assembleTopicPractice(
  slug: SubjectSlug,
  bank: PracticeQuestion[],
  topic: string,
  options: { count?: number; shuffle?: boolean },
  random: () => number = Math.random,
): AssembledExam {
  const subject = practiceSubjectBySlug(slug);
  if (!subject) throw new Error(`Unknown subject: ${slug}.`);
  const topicBank = questionsForTopic(bank, topic);
  if (topicBank.length === 0) {
    throw new Error(`${subject.name} has no questions on "${topic}" in this set.`);
  }
  const count = Math.min(
    Math.max(1, options.count ?? topicBank.length),
    topicBank.length,
  );
  const questions = pickQuestions(
    topicBank,
    count,
    options.shuffle ?? false,
    random,
  ).map((q) => ({ ...q, subject: slug }));
  return {
    mode: "practice",
    title: `${subject.name} — ${topic}`,
    durationMin: null,
    sections: [{ subject: slug, questions }],
    questions,
  };
}

/**
 * The identity of a topic drill: subject, topic, count, timing
 * (always untimed), shuffle and question set. It is deliberately
 * NOT the practice-by-subject key (`practice:<slug>:count=…`):
 * a drill is its own test, so it pins its own session, counts
 * as its own free start for an unpaid student, and can never
 * resume — or be resumed by — a subject practice session that
 * happens to share the slug and count. The topic is
 * percent-encoded so a topic containing ":" or "=" cannot
 * forge another drill's key.
 */
export function topicSessionKey(
  slug: SubjectSlug,
  topic: string,
  count: number,
  batch: number,
): string {
  return `practice:${slug}:topic=${encodeURIComponent(topic)}:count=${count}:timed=0:shuffle=1:batch=${batch}`;
}

/** The address of a topic drill; without a count it holds the whole topic. */
export function topicDrillPath(
  slug: SubjectSlug,
  topic: string,
  count?: number,
): string {
  const base = `/practice/topics?subject=${slug}&topic=${encodeURIComponent(topic)}`;
  return count === undefined ? base : `${base}&count=${count}`;
}

/** The address of one subject's topic list. */
export function topicListPath(slug: SubjectSlug): string {
  return `/practice/topics?subject=${slug}`;
}
