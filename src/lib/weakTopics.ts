/**
 * Fix My Weak Topics — the adaptive topic engine.
 *
 * Topic practice (src/lib/topics) gives the student a library:
 * pick a subject, pick a topic. This engine gives them a coach:
 * every answered question in their saved attempt history updates
 * a per-topic mastery score, and the daily drill is auto-built
 * from their 3 weakest topics in their chosen subjects, mixed
 * with spaced repetition of questions they got wrong 3, 7 and
 * 14 days ago. Each topic shows its mastery and the marks at
 * stake ("Ecology ≈ 6 marks in Biology; you're at 40%"), so the
 * student always knows why today's drill is today's drill.
 *
 * Data: no new table. A saved Attempt already stores every
 * question (subject, topic, correct answer) and the student's
 * chosen answers (see prisma/schema.prisma), so mastery is read
 * back from attempt history. Only ANSWERED questions count: a
 * free attempt stores the whole exam with 10 answers in it, and
 * the 170 unanswered questions must never read as 170 wrong
 * answers. Unanswered is no evidence, either way.
 *
 * Free limits: the daily drill is a new test start and counts
 * towards the 5 free starts for an unpaid student, exactly like
 * a topic drill — its session key is its own (one per day, so
 * resuming today's drill is not a new start), the page checks
 * the limit before pinning and getOrCreateExamPin re-checks
 * atomically. Inside the drill the 10 free answers and the
 * 10-stem view budget apply unchanged. The mastery list itself
 * shows topic names, percentages and marks only — no stems, no
 * answers — so reading it spends nothing.
 */

import {
  pickQuestions,
  practiceSubjectBySlug,
  type AssembledExam,
  type ExamQuestion,
  type PracticeQuestion,
  type SubjectSlug,
} from "./jamb";

/** Questions in the daily drill. */
export const DAILY_DRILL_QUESTIONS = 15;

/** How many of the drill's slots spaced repetition may take. */
export const DAILY_DRILL_REVIEW_SLOTS = 5;

/** Spaced-repetition intervals, in days, by consecutive misses. */
export const REVIEW_INTERVALS_DAYS = [3, 7, 14] as const;

/** One saved attempt, reduced to what mastery needs. */
export interface AttemptHistoryItem {
  createdAt: Date;
  /** Chosen option per question, null when unanswered. */
  answers: (number | null)[];
  questions: {
    id: string;
    subject: SubjectSlug;
    topic: string;
    answer: number;
  }[];
}

/**
 * Read one stored Attempt row's JSON back into shape. Stored
 * JSON is never trusted blindly: anything unreadable is dropped
 * question by question, and a row with no usable questions
 * contributes nothing — a corrupt old row must never break the
 * student's Today card.
 */
export function parseAttemptHistoryItem(row: {
  createdAt: Date;
  answers: unknown;
  questions: unknown;
}): AttemptHistoryItem | null {
  if (!Array.isArray(row.answers) || !Array.isArray(row.questions)) return null;
  const storedAnswers: unknown[] = row.answers;
  const questions: AttemptHistoryItem["questions"] = [];
  const answers: (number | null)[] = [];
  row.questions.forEach((raw, i) => {
    if (!raw || typeof raw !== "object") return;
    const q = raw as Record<string, unknown>;
    if (
      typeof q.id !== "string" ||
      typeof q.subject !== "string" ||
      typeof q.topic !== "string" ||
      typeof q.answer !== "number" ||
      !practiceSubjectBySlug(q.subject)
    ) {
      return;
    }
    const chosen = storedAnswers[i];
    questions.push({
      id: q.id,
      subject: q.subject as SubjectSlug,
      topic: q.topic,
      answer: q.answer,
    });
    answers.push(
      typeof chosen === "number" && Number.isInteger(chosen) && chosen >= 0 && chosen <= 3
        ? chosen
        : null,
    );
  });
  if (questions.length === 0) return null;
  return { createdAt: row.createdAt, answers, questions };
}

/** Mastery of one topic in one subject, from attempt history. */
export interface TopicMastery {
  subject: SubjectSlug;
  topic: string;
  /** Questions answered on this topic (unanswered never counts). */
  answered: number;
  correct: number;
  /** Raw accuracy, 0–100. What the student sees. */
  masteryPct: number;
  /**
   * Laplace-smoothed accuracy, 0–1: (correct+1)/(answered+2).
   * What ranking uses, so 0/1 does not outrank 2/10 as "weakest"
   * on one unlucky question, and 1/1 is not yet mastery.
   */
  adjusted: number;
  lastAnsweredAt: Date;
  lastWrongAt: Date | null;
  /**
   * Roughly how many marks this topic is worth in its subject
   * (its share of the subject's bank × 100). Null when bank
   * sizes were not supplied.
   */
  marksAtStake: number | null;
}

/** Topic counts per subject, for marks-at-stake: subject → topic → count, plus bank size. */
export type TopicBankSizes = Partial<
  Record<SubjectSlug, { total: number; topics: Map<string, number> }>
>;

/** Bank sizes from loaded banks, in the shape marks-at-stake needs. */
export function topicBankSizes(
  banks: Partial<Record<SubjectSlug, PracticeQuestion[]>>,
): TopicBankSizes {
  const sizes: TopicBankSizes = {};
  for (const [slug, bank] of Object.entries(banks)) {
    if (!bank) continue;
    const topics = new Map<string, number>();
    for (const q of bank) topics.set(q.topic, (topics.get(q.topic) ?? 0) + 1);
    sizes[slug as SubjectSlug] = { total: bank.length, topics };
  }
  return sizes;
}

/**
 * Marks at stake for one topic: its share of the subject's bank
 * scaled to the subject's 100 marks, to one decimal. The bank
 * is built in mock proportions (English grammar is 70 of 420
 * bank questions and 10 of 60 mock questions — the same share),
 * so the share tracks what the topic is worth on exam day.
 * Null when the bank size is unknown.
 */
export function marksAtStake(
  sizes: TopicBankSizes,
  subject: SubjectSlug,
  topic: string,
): number | null {
  const bank = sizes[subject];
  const count = bank?.topics.get(topic);
  if (!bank || bank.total === 0 || count === undefined) return null;
  return Math.round((count / bank.total) * 1000) / 10;
}

/**
 * Per-topic mastery from attempt history. Attempts may arrive in
 * any order; only answered questions count. Recent answers weigh
 * the same as old ones in the headline percentage — the number
 * stays explainable ("you got 4 of 10 right") — while spaced
 * repetition below handles the timing.
 */
export function computeTopicMastery(
  attempts: AttemptHistoryItem[],
  sizes: TopicBankSizes = {},
): TopicMastery[] {
  const byKey = new Map<
    string,
    {
      subject: SubjectSlug;
      topic: string;
      answered: number;
      correct: number;
      lastAnsweredAt: Date;
      lastWrongAt: Date | null;
    }
  >();
  for (const attempt of attempts) {
    attempt.questions.forEach((q, i) => {
      const chosen = attempt.answers[i];
      if (chosen === null || chosen === undefined) return;
      const key = `${q.subject}\u0000${q.topic}`;
      const cur = byKey.get(key) ?? {
        subject: q.subject,
        topic: q.topic,
        answered: 0,
        correct: 0,
        lastAnsweredAt: attempt.createdAt,
        lastWrongAt: null,
      };
      cur.answered += 1;
      if (chosen === q.answer) {
        cur.correct += 1;
      } else if (!cur.lastWrongAt || attempt.createdAt > cur.lastWrongAt) {
        cur.lastWrongAt = attempt.createdAt;
      }
      if (attempt.createdAt > cur.lastAnsweredAt) {
        cur.lastAnsweredAt = attempt.createdAt;
      }
      byKey.set(key, cur);
    });
  }
  return [...byKey.values()].map((t) => ({
    subject: t.subject,
    topic: t.topic,
    answered: t.answered,
    correct: t.correct,
    masteryPct: Math.round((t.correct / t.answered) * 100),
    adjusted: (t.correct + 1) / (t.answered + 2),
    lastAnsweredAt: t.lastAnsweredAt,
    lastWrongAt: t.lastWrongAt,
    marksAtStake: marksAtStake(sizes, t.subject, t.topic),
  }));
}

/**
 * The weakest topics in the student's chosen subjects, weakest
 * first. Ranking: adjusted mastery ascending, then marks at
 * stake descending (between two equally weak topics, fix the
 * one worth more marks), then evidence descending. Topics with
 * at least 3 answers are preferred — one question is an
 * anecdote — but a new student with thinner history still gets
 * a drill from what evidence there is.
 */
export function weakestTopics(
  mastery: TopicMastery[],
  chosenSubjects: SubjectSlug[],
  limit = 3,
): TopicMastery[] {
  const inChosen =
    chosenSubjects.length > 0
      ? mastery.filter((t) => chosenSubjects.includes(t.subject))
      : mastery;
  const evidenced = inChosen.filter((t) => t.answered >= 3);
  const pool = evidenced.length >= limit ? evidenced : inChosen;
  return [...pool]
    .sort(
      (a, b) =>
        a.adjusted - b.adjusted ||
        (b.marksAtStake ?? 0) - (a.marksAtStake ?? 0) ||
        b.answered - a.answered ||
        a.topic.localeCompare(b.topic),
    )
    .slice(0, limit);
}

/** One question due for spaced repetition. */
export interface ReviewDueItem {
  questionId: string;
  subject: SubjectSlug;
  topic: string;
  /** When it was last answered wrong. */
  lastWrongAt: Date;
  /** Consecutive times missed, most recently. */
  misses: number;
  /** When it became (or becomes) due. */
  dueAt: Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Questions due for spaced repetition today. A question answered
 * wrong comes back after 3 days; missed again, after 7; missed
 * again, after 14 (and every 14 after that). Answered right, it
 * graduates — it leaves the queue until a future miss starts
 * the cycle again. Only the latest run of misses counts: a
 * question missed in January, answered right in February and
 * missed again in March is a first miss, due in 3 days.
 */
export function spacedRepetitionDue(
  attempts: AttemptHistoryItem[],
  now: Date = new Date(),
): ReviewDueItem[] {
  const byQuestion = new Map<
    string,
    { subject: SubjectSlug; topic: string; events: { at: Date; correct: boolean }[] }
  >();
  for (const attempt of attempts) {
    attempt.questions.forEach((q, i) => {
      const chosen = attempt.answers[i];
      if (chosen === null || chosen === undefined) return;
      const cur = byQuestion.get(q.id) ?? {
        subject: q.subject,
        topic: q.topic,
        events: [],
      };
      cur.events.push({ at: attempt.createdAt, correct: chosen === q.answer });
      byQuestion.set(q.id, cur);
    });
  }
  const due: ReviewDueItem[] = [];
  for (const [questionId, q] of byQuestion) {
    const events = [...q.events].sort((a, b) => a.at.getTime() - b.at.getTime());
    let misses = 0;
    for (let i = events.length - 1; i >= 0; i -= 1) {
      if (events[i].correct) break;
      misses += 1;
    }
    if (misses === 0) continue;
    const lastWrongAt = events[events.length - 1].at;
    const interval =
      REVIEW_INTERVALS_DAYS[Math.min(misses, REVIEW_INTERVALS_DAYS.length) - 1];
    const dueAt = new Date(lastWrongAt.getTime() + interval * DAY_MS);
    if (dueAt.getTime() <= now.getTime()) {
      due.push({
        questionId,
        subject: q.subject,
        topic: q.topic,
        lastWrongAt,
        misses,
        dueAt,
      });
    }
  }
  // Most overdue first, so a capped drill takes the stalest misses.
  return due.sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
}

/** The plan behind today's drill, for the Today card to explain. */
export interface DailyDrillPlan {
  /** The weakest topics the drill targets (empty for a starter drill). */
  topics: TopicMastery[];
  /** Spaced-repetition questions mixed in. */
  reviewCount: number;
  /** Total questions in the drill. */
  questionCount: number;
  /** True when there is no history yet and the drill targets the highest-marks topics instead. */
  starter: boolean;
}

/**
 * Assemble today's drill: spaced-repetition questions first
 * (up to a third of the drill — the exact questions missed,
 * when the current set still holds them, otherwise a substitute
 * from the same topic), the rest split across the 3 weakest
 * topics. With no history, the highest-marks topics of the
 * chosen subjects stand in, so the Today card always has a
 * drill to offer and the first sitting creates the evidence.
 *
 * Mode is "practice" across the subjects involved, untimed,
 * sections grouped by subject in the student's subject order —
 * the exam room runs them one subject at a time, like a mock's
 * sections, and scoring accepts a multi-subject practice (see
 * scoreSubmission in ./scoring). No question repeats.
 */
export function assembleDailyDrill(input: {
  weakest: TopicMastery[];
  due: ReviewDueItem[];
  banks: Partial<Record<SubjectSlug, PracticeQuestion[]>>;
  chosenSubjects: SubjectSlug[];
  size?: number;
  random?: () => number;
}): { exam: AssembledExam; plan: DailyDrillPlan } {
  const size = input.size ?? DAILY_DRILL_QUESTIONS;
  const random = input.random ?? Math.random;
  const banks = input.banks;
  const picked = new Map<string, ExamQuestion>();
  const take = (slug: SubjectSlug, q: PracticeQuestion) => {
    if (!picked.has(q.id)) picked.set(q.id, { ...q, subject: slug });
  };

  // Spaced repetition: the missed question itself when this set
  // holds it, else another question on the same topic.
  let reviewCount = 0;
  for (const item of input.due) {
    if (reviewCount >= DAILY_DRILL_REVIEW_SLOTS || picked.size >= size) break;
    const bank = banks[item.subject];
    if (!bank) continue;
    const exact = bank.find((q) => q.id === item.questionId);
    if (exact && !picked.has(exact.id)) {
      take(item.subject, exact);
      reviewCount += 1;
      continue;
    }
    const substitutes = bank.filter(
      (q) => q.topic === item.topic && !picked.has(q.id),
    );
    if (substitutes.length > 0) {
      take(
        item.subject,
        substitutes[Math.floor(random() * substitutes.length)],
      );
      reviewCount += 1;
    }
  }

  // The weakest topics — or, with no evidence yet, the topics
  // worth the most marks in the chosen subjects.
  let topics = input.weakest;
  const starter = topics.length === 0;
  if (starter) {
    const sizes = topicBankSizes(banks);
    const candidates: TopicMastery[] = [];
    for (const slug of input.chosenSubjects) {
      const bank = sizes[slug];
      if (!bank) continue;
      for (const topic of bank.topics.keys()) {
        candidates.push({
          subject: slug,
          topic,
          answered: 0,
          correct: 0,
          masteryPct: 0,
          adjusted: 0,
          lastAnsweredAt: new Date(0),
          lastWrongAt: null,
          marksAtStake: marksAtStake(sizes, slug, topic),
        });
      }
    }
    topics = candidates
      .sort((a, b) => (b.marksAtStake ?? 0) - (a.marksAtStake ?? 0))
      .slice(0, 3);
  }

  // Split the remaining slots across the topics as evenly as
  // possible, the weakest topic taking any remainder; a topic
  // whose bank runs dry hands its shortfall to the others.
  let remaining = size - picked.size;
  const topicPools = topics.map((t) => ({
    topic: t,
    pool: (banks[t.subject] ?? []).filter(
      (q) => q.topic === t.topic && !picked.has(q.id),
    ),
  }));
  let round = 0;
  while (remaining > 0 && topicPools.some((p) => p.pool.length > 0)) {
    const entry = topicPools[round % topicPools.length];
    round += 1;
    if (entry.pool.length === 0) continue;
    const [q] = pickQuestions(entry.pool, 1, true, random);
    entry.pool = entry.pool.filter((candidate) => candidate.id !== q.id);
    take(entry.topic.subject, q);
    remaining -= 1;
  }

  const questions = [...picked.values()];
  if (questions.length === 0) {
    throw new Error("No questions available for today's drill.");
  }
  const subjectOrder = input.chosenSubjects.length
    ? input.chosenSubjects
    : [...new Set(questions.map((q) => q.subject))];
  const sections = subjectOrder
    .map((slug) => ({
      subject: slug,
      questions: questions.filter((q) => q.subject === slug),
    }))
    .filter((s) => s.questions.length > 0);
  // Any subject outside the chosen order (a review question from
  // an old combination) still gets its section, last.
  for (const q of questions) {
    if (!sections.some((s) => s.subject === q.subject)) {
      sections.push({
        subject: q.subject,
        questions: questions.filter((c) => c.subject === q.subject),
      });
    }
  }
  const exam: AssembledExam = {
    mode: "practice",
    title: "Today's weak-topic drill",
    durationMin: null,
    sections,
    questions: sections.flatMap((s) => s.questions),
  };
  return {
    exam,
    plan: {
      topics,
      reviewCount,
      questionCount: exam.questions.length,
      starter,
    },
  };
}

/**
 * The identity of today's drill: one per day per subject
 * combination and set. Resuming today's drill reuses the pin
 * and is not a new free start; tomorrow's drill is a new test
 * and counts as one for an unpaid student. The topics are
 * deliberately NOT in the key: the first assembly of the day is
 * pinned, and a mastery change later in the day must not mint a
 * second drill (and a second free start) under a new key.
 */
export function dailyDrillSessionKey(
  subjects: SubjectSlug[],
  batch: number,
  date: Date = new Date(),
): string {
  const day = date.toISOString().slice(0, 10);
  return `practice:weak-drill:date=${day}:subjects=${subjects.join(",")}:batch=${batch}`;
}

/** The address of the weak-topics page (or, with start, of today's drill). */
export function weakTopicsPath(start = false): string {
  return start ? "/practice/weak-topics?start=1" : "/practice/weak-topics";
}
