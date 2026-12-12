/**
 * Syllabus mastery map v1 — earned progress, not ticked progress.
 *
 * The units of the map are the topic tags already carried by the
 * question bank (data/questions/<subject>.json): one topic = one
 * tile. This is deliberately NOT presented as the official JAMB
 * syllabus text — the page labels it a topic map based on the
 * topics in our question bank, because that is what it is. If an
 * official syllabus is adopted later, topics can be grouped under
 * its headings without changing the progress maths here.
 *
 * Progress is earned from the student's saved attempt history
 * (Attempt rows: the questions as taken, with subject, topic and
 * correct answer, plus the chosen option per question). Nothing
 * is self-reported and there is no tick-box anywhere.
 *
 * Evidence rule (anti-farming): only the student's MOST RECENT
 * answer to each distinct question counts. Answering the same
 * question five times is one piece of evidence, not five, and a
 * later wrong answer to a question previously answered right
 * replaces the earlier one — the map shows current mastery, so a
 * topic can slip from green back to amber. Unanswered questions
 * (chosen = null) are not evidence either way: they neither help
 * nor hurt, and a topic seen only unanswered stays grey.
 *
 * Tile states:
 *   grey  — untouched: no answered question in the topic yet.
 *   amber — attempted but not mastered: accuracy below 70%, or
 *           too few distinct questions answered to judge yet.
 *   green — mastered: accuracy >= 70% over at least
 *           MASTERY_MIN_ANSWERS distinct questions (or every
 *           question the bank holds for the topic, when the bank
 *           holds fewer than that — a few topics are that small).
 *
 * Two separate headline numbers, never merged into one:
 *   coverage  — % of topics attempted at all (amber + green).
 *   readiness — % of topics mastered (green only).
 * Coverage says how much of the map the student has touched;
 * readiness says how much of it they can actually do. A student
 * can be at 100% coverage and 20% readiness, and the page must
 * say both, plainly.
 *
 * Pure: no database, no bank loading, no React. The page loads
 * the bank topics and the attempts and hands plain data in, so
 * every rule above is unit-tested with fixture attempts.
 */

/** Accuracy a topic needs to turn green. */
export const MASTERY_ACCURACY = 0.7;
/** Distinct answered questions a topic needs before it can turn
 * green (capped at the bank's size for very small topics). */
export const MASTERY_MIN_ANSWERS = 5;

export type TopicState = "untouched" | "attempted" | "mastered";

/** One topic in the bank: its name and how many distinct
 * questions the bank holds for it (across both question sets). */
export interface BankTopic {
  topic: string;
  bankQuestions: number;
}

/** One answered question from the student's history, reduced to
 * what the map needs. `correct` is chosen === correct answer. */
export interface AnsweredQuestion {
  questionId: string;
  subject: string;
  topic: string;
  correct: boolean;
}

export interface TopicProgress {
  topic: string;
  /** Distinct questions the bank holds for this topic; 0 when the
   * topic only exists in the student's past sessions (e.g. it was
   * renamed in the bank after they answered it). */
  bankQuestions: number;
  /** True when the topic is not in the current bank (see above). */
  fromPastSessionsOnly: boolean;
  /** Distinct questions answered (latest answer per question). */
  answered: number;
  correct: number;
  /** correct / answered, or null when untouched. */
  accuracy: number | null;
  /** Distinct answers needed for green in this topic. */
  answersNeededForMastery: number;
  state: TopicState;
}

export interface SubjectProgress {
  subject: string;
  topics: TopicProgress[];
  totalTopics: number;
  attemptedTopics: number;
  masteredTopics: number;
  /** % of topics attempted (amber + green), 0-100, rounded. */
  coveragePct: number;
  /** % of topics mastered (green), 0-100, rounded. */
  readinessPct: number;
  /** Distinct questions answered in this subject. */
  answeredQuestions: number;
  correctQuestions: number;
  /** Overall accuracy across answered questions, or null. */
  accuracy: number | null;
}

function pct(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

/**
 * The distinct answers needed before a topic can turn green:
 * MASTERY_MIN_ANSWERS, unless the bank holds fewer questions
 * than that for the topic, in which case answering all of them
 * is enough evidence. A topic known only from past sessions
 * (bankQuestions 0) keeps the full minimum — we no longer know
 * how big it was.
 */
export function answersNeededForMastery(bankQuestions: number): number {
  if (bankQuestions > 0 && bankQuestions < MASTERY_MIN_ANSWERS) {
    return bankQuestions;
  }
  return MASTERY_MIN_ANSWERS;
}

export function topicState(
  answered: number,
  correct: number,
  bankQuestions: number,
): TopicState {
  if (answered <= 0) return "untouched";
  const enough = answered >= answersNeededForMastery(bankQuestions);
  if (enough && correct / answered >= MASTERY_ACCURACY) return "mastered";
  return "attempted";
}

/**
 * Reduce a list of answered questions (oldest first) to the
 * latest answer per distinct question. Later entries win.
 */
export function latestAnswerPerQuestion(
  answered: AnsweredQuestion[],
): AnsweredQuestion[] {
  const byId = new Map<string, AnsweredQuestion>();
  for (const a of answered) byId.set(a.questionId, a);
  return [...byId.values()];
}

/**
 * Build one subject's map: every bank topic, in bank order, plus
 * any topic the student answered that is no longer in the bank
 * (appended, flagged) so earned progress is never silently
 * dropped. Answers for other subjects are ignored.
 *
 * `answeredOldestFirst` is the student's whole answered history
 * (all subjects, oldest attempt first); the latest-answer rule
 * is applied here.
 */
export function buildSubjectProgress(
  subject: string,
  bankTopics: BankTopic[],
  answeredOldestFirst: AnsweredQuestion[],
): SubjectProgress {
  const mine = latestAnswerPerQuestion(
    answeredOldestFirst.filter((a) => a.subject === subject),
  );

  const tally = new Map<string, { answered: number; correct: number }>();
  for (const a of mine) {
    const t = tally.get(a.topic) ?? { answered: 0, correct: 0 };
    t.answered += 1;
    if (a.correct) t.correct += 1;
    tally.set(a.topic, t);
  }

  const toProgress = (
    topic: string,
    bankQuestions: number,
    fromPastSessionsOnly: boolean,
  ): TopicProgress => {
    const t = tally.get(topic) ?? { answered: 0, correct: 0 };
    return {
      topic,
      bankQuestions,
      fromPastSessionsOnly,
      answered: t.answered,
      correct: t.correct,
      accuracy: t.answered > 0 ? t.correct / t.answered : null,
      answersNeededForMastery: answersNeededForMastery(bankQuestions),
      state: topicState(t.answered, t.correct, bankQuestions),
    };
  };

  const topics = bankTopics.map((b) => toProgress(b.topic, b.bankQuestions, false));
  const inBank = new Set(bankTopics.map((b) => b.topic));
  for (const topic of tally.keys()) {
    if (!inBank.has(topic)) topics.push(toProgress(topic, 0, true));
  }

  const attemptedTopics = topics.filter((t) => t.state !== "untouched").length;
  const masteredTopics = topics.filter((t) => t.state === "mastered").length;
  const answeredQuestions = mine.length;
  const correctQuestions = mine.filter((a) => a.correct).length;

  return {
    subject,
    topics,
    totalTopics: topics.length,
    attemptedTopics,
    masteredTopics,
    coveragePct: pct(attemptedTopics, topics.length),
    readinessPct: pct(masteredTopics, topics.length),
    answeredQuestions,
    correctQuestions,
    accuracy: answeredQuestions > 0 ? correctQuestions / answeredQuestions : null,
  };
}

/**
 * Topic list for a subject from its bank questions (both sets
 * together): first-appearance order, counting DISTINCT question
 * ids per topic — the two sets overlap for some subjects (the
 * same id can appear in both files), and counting it twice
 * would overstate the topic's size.
 */
export function bankTopicsFromQuestions(
  questions: { id: string; topic: string }[],
): BankTopic[] {
  const order: string[] = [];
  const idsByTopic = new Map<string, Set<string>>();
  for (const q of questions) {
    if (!q || typeof q.id !== "string" || typeof q.topic !== "string" || !q.topic.trim()) {
      continue;
    }
    let ids = idsByTopic.get(q.topic);
    if (!ids) {
      ids = new Set();
      idsByTopic.set(q.topic, ids);
      order.push(q.topic);
    }
    ids.add(q.id);
  }
  return order.map((topic) => ({
    topic,
    bankQuestions: idsByTopic.get(topic)!.size,
  }));
}

/** Lookup from question id to its subject/topic, used to repair
 * saved questions that lack a topic or subject (older rows, or a
 * bank change) instead of dropping the student's evidence. */
export type QuestionIndex = Map<string, { subject: string; topic: string }>;

export function buildQuestionIndex(
  subject: string,
  questions: { id: string; topic: string }[],
): QuestionIndex {
  const index: QuestionIndex = new Map();
  for (const q of questions) {
    if (q && typeof q.id === "string" && typeof q.topic === "string" && q.topic.trim()) {
      if (!index.has(q.id)) index.set(q.id, { subject, topic: q.topic });
    }
  }
  return index;
}

/** The slice of a saved Attempt row the map reads. `questions`
 * and `answers` are the raw JSON columns, parsed defensively. */
export interface SavedAttemptLike {
  questions: unknown;
  answers: unknown;
  createdAt?: Date | string | number | null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function attemptTime(a: SavedAttemptLike): number {
  if (a.createdAt instanceof Date) return a.createdAt.getTime();
  if (typeof a.createdAt === "number") return a.createdAt;
  if (typeof a.createdAt === "string") {
    const t = Date.parse(a.createdAt);
    return Number.isNaN(t) ? 0 : t;
  }
  return 0;
}

/**
 * Extract every answered question from saved attempts, oldest
 * attempt first (sorted by createdAt; ties keep input order).
 *
 * A saved question counts only when it has an id, a correct
 * answer index, and a chosen option (null = unanswered, skipped).
 * Subject/topic come from the saved question itself; when either
 * is missing, the question index (built from the current bank)
 * repairs it by id. A question that still has no topic or
 * subject after that is skipped — it cannot be placed on the
 * map, and guessing would corrupt the student's progress.
 * Malformed rows are skipped, never thrown on: one bad old row
 * must not blank the whole map.
 */
export function answeredQuestionsFromAttempts(
  attempts: SavedAttemptLike[],
  index?: QuestionIndex,
): AnsweredQuestion[] {
  const ordered = attempts
    .map((a, i) => ({ a, i, t: attemptTime(a) }))
    .sort((x, y) => x.t - y.t || x.i - y.i)
    .map(({ a }) => a);

  const out: AnsweredQuestion[] = [];
  for (const attempt of ordered) {
    if (!Array.isArray(attempt.questions) || !Array.isArray(attempt.answers)) {
      continue;
    }
    const answers: unknown[] = attempt.answers;
    attempt.questions.forEach((raw, i) => {
      if (!isRecord(raw)) return;
      const id = raw.id;
      const answer = raw.answer;
      const chosen = answers[i];
      if (typeof id !== "string" || !id) return;
      if (typeof answer !== "number" || !Number.isInteger(answer)) return;
      if (typeof chosen !== "number" || !Number.isInteger(chosen)) return;

      let subject = typeof raw.subject === "string" && raw.subject ? raw.subject : "";
      let topic = typeof raw.topic === "string" && raw.topic.trim() ? raw.topic : "";
      if ((!subject || !topic) && index) {
        const found = index.get(id);
        if (found) {
          if (!subject) subject = found.subject;
          if (!topic) topic = found.topic;
        }
      }
      if (!subject || !topic) return;

      out.push({
        questionId: id,
        subject,
        topic,
        correct: chosen === answer,
      });
    });
  }
  return out;
}
