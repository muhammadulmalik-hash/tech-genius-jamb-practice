/**
 * Score Forecaster (strategy §2.10) — "what will I score, and
 * what do I do next?", answered honestly.
 *
 * Method, in plain words: for each of the student's four UTME
 * subjects (Use of English + their three chosen subjects) we take
 * their MOST RECENT answer to each distinct question they have
 * answered in saved mock/practice attempts — the same
 * anti-farming evidence rule as the syllabus map (§2.5). Their
 * accuracy in a subject, scaled to 100, is that subject's
 * projected mark; the four subjects sum to a projected UTME
 * score out of 400.
 *
 * Honesty rules, enforced here and not left to the page:
 *  - No projection at all until EVERY subject has at least
 *    MIN_ANSWERS_PER_SUBJECT distinct answered questions. Below
 *    that the result is an explicit insufficient-data state that
 *    says how many more answers each subject needs — never a
 *    made-up number from 3 answers.
 *  - The headline is a RANGE, not a point. Each subject's
 *    accuracy carries a Wilson score interval (the standard
 *    interval for a proportion from a small sample); the four
 *    intervals sum to the projected range. Small samples give
 *    wide ranges, which is the truth.
 *  - Everything is rounded to the nearest 5 marks. A projection
 *    like "287" claims precision the evidence cannot support.
 *  - Confidence is labelled (low / medium / high) from the
 *    smallest subject sample and, when the caller supplies it,
 *    topic coverage: accuracy earned on 2 of 40 topics says less
 *    about the whole subject than accuracy across most topics.
 *  - Movement ("up ~15 since last week") is only reported when
 *    the history from before the comparison window was itself
 *    enough to project from; otherwise it is null and the page
 *    says movement needs more history. Comparing against a
 *    4-answer baseline would manufacture progress or decline.
 *
 * What this is NOT: a guarantee, a mock score, or a JAMB
 * prediction model. Practice questions are not the real paper,
 * topics practised may be easier than topics avoided, and exam
 * conditions differ. The page copy says so; the range and the
 * rounding keep the number itself from over-claiming.
 *
 * WAEC grade projection: the pure band maths lives here
 * (waecGradeForPercent / projectWaecGrades) so it is ready and
 * tested, but it is NOT fed by the page today — WAEC sessions
 * save no Attempt rows (the score lives in the test run and the
 * WaecSession pin expires in 30 days), so there is no durable
 * WAEC answer history to project from. Inventing a grade from
 * JAMB accuracy would be dishonest. When WAEC attempts are
 * persisted, projectWaecGrades takes that history directly.
 * Note also that WAEC grades combine objective + theory (+
 * practical) papers; an objective-only projection must be
 * labelled as such when it ships.
 *
 * Pure: no database, no bank loading, no React. The page loads
 * attempts and hands plain data in.
 */

import { latestAnswerPerQuestion, type AnsweredQuestion } from "./syllabus";

/** Distinct answered questions a subject needs before it may
 * contribute to a projection. 20 is half a subject's mock
 * section (a third of English's) — enough that the Wilson
 * interval is informative, small enough that a free student
 * (10 answers a test) can reach it. */
export const MIN_ANSWERS_PER_SUBJECT = 20;

/** Lower bar for the movement baseline: the "before" projection
 * only needs to be roughly right for the difference to mean
 * anything, and requiring the full 20 a week ago would delay
 * movement reporting long past usefulness. */
export const MIN_ANSWERS_FOR_MOVEMENT = 10;

/** Movement compares against the projection from answers given
 * before this many days ago. */
export const MOVEMENT_WINDOW_DAYS = 7;

/** z for the Wilson interval: 1.28 ≈ an 80% interval. A 95%
 * interval (z=1.96) on 20–60 answers per subject sums to a range
 * so wide ("180–340") it tells the student nothing; 80% is the
 * honest-but-useful middle, and the page labels it "likely
 * range", never a promise. */
export const WILSON_Z = 1.28;

/** One answered question with when it was answered. */
export interface TimedAnswer extends AnsweredQuestion {
  /** Epoch ms of the attempt the answer came from; 0 unknown. */
  at: number;
}

export interface SubjectForecast {
  subject: string;
  /** Distinct questions answered (latest answer each). */
  answered: number;
  correct: number;
  /** correct / answered, or null when nothing answered. */
  accuracy: number | null;
  /** Projected mark /100 rounded to nearest 5, or null when the
   * subject has too little evidence to project. */
  projected: number | null;
  /** Likely range for this subject /100 (nearest 5), or null. */
  low: number | null;
  high: number | null;
  /** More distinct answers needed before this subject can
   * project; 0 when it already can. */
  answersNeeded: number;
  /** Share of the subject's bank topics attempted, 0–1, when
   * the caller supplied topic counts; null otherwise. */
  topicCoverage: number | null;
}

export type ForecastConfidence = "low" | "medium" | "high";

export interface MarksLostEntry {
  subject: string;
  topic: string;
  /** Distinct questions answered in the topic (latest each). */
  answered: number;
  /** Of those, currently wrong — the marks still being lost. */
  wrong: number;
  /** wrong × marks-per-question for the subject, rounded to
   * whole marks. This is marks lost across the questions
   * practised, NOT a UTME deduction — the page labels it so. */
  marksLost: number;
}

export interface ScoreForecast {
  /** "ready" only when all four subjects can project. */
  status: "ready" | "insufficient-data";
  subjects: SubjectForecast[];
  /** Projected UTME /400 (nearest 5); null unless ready. */
  projected: number | null;
  /** Likely range /400 (nearest 5); null unless ready. */
  low: number | null;
  high: number | null;
  confidence: ForecastConfidence | null;
  /** Weakest and strongest projected subjects and the gap
   * between them; null unless ready. A gap >= IMBALANCE_GAP is
   * flagged: one subject is dragging the total. */
  balance: {
    weakest: string;
    strongest: string;
    gap: number;
    imbalanced: boolean;
  } | null;
  /** Change in projected score vs the projection from answers
   * before the movement window (nearest 5, may be 0 or
   * negative); null when there is not enough older history. */
  movement: number | null;
  /** Top topics by marks currently being lost, across the four
   * subjects. Present even in the insufficient-data state — a
   * student with 8 answers still benefits from "these topics
   * cost you marks". */
  marksLost: MarksLostEntry[];
  /** Total marks lost across every topic in the ledger window. */
  totalMarksLost: number;
}

/** Gap (marks /100) between strongest and weakest subject that
 * counts as imbalanced. */
export const IMBALANCE_GAP = 25;

/** How many ledger rows the forecast returns. */
export const MARKS_LOST_LIMIT = 5;

export function roundTo5(n: number): number {
  return Math.round(n / 5) * 5;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** Wilson score interval for a proportion. Returns [low, high]
 * in 0–1. With no answers it returns the whole [0, 1] — total
 * uncertainty, which is the truth. */
export function wilsonInterval(correct: number, answered: number, z = WILSON_Z): [number, number] {
  if (answered <= 0) return [0, 1];
  const p = correct / answered;
  const z2 = z * z;
  const denom = 1 + z2 / answered;
  const centre = (p + z2 / (2 * answered)) / denom;
  const half =
    (z * Math.sqrt((p * (1 - p) + z2 / (4 * answered)) / answered)) / denom;
  return [clamp(centre - half, 0, 1), clamp(centre + half, 0, 1)];
}

/** Marks one correct answer is worth in a subject's /100:
 * English 100/60, every other subject 100/40. */
export function marksPerQuestion(subject: string): number {
  return subject === "english" ? 100 / 60 : 100 / 40;
}

interface SubjectTally {
  answered: number;
  correct: number;
  topicsAttempted: Set<string>;
}

function tallyBySubject(answers: TimedAnswer[]): Map<string, SubjectTally> {
  const latest = latestAnswerPerQuestion(answers) as TimedAnswer[];
  const map = new Map<string, SubjectTally>();
  for (const a of latest) {
    const t = map.get(a.subject) ?? { answered: 0, correct: 0, topicsAttempted: new Set() };
    t.answered += 1;
    if (a.correct) t.correct += 1;
    t.topicsAttempted.add(a.topic);
    map.set(a.subject, t);
  }
  return map;
}

function subjectForecast(
  subject: string,
  tally: SubjectTally | undefined,
  minAnswers: number,
  bankTopicCount: number | undefined,
): SubjectForecast {
  const answered = tally?.answered ?? 0;
  const correct = tally?.correct ?? 0;
  const accuracy = answered > 0 ? correct / answered : null;
  const canProject = answered >= minAnswers && accuracy !== null;
  const [lo, hi] = canProject ? wilsonInterval(correct, answered) : [null, null];
  return {
    subject,
    answered,
    correct,
    accuracy,
    projected: canProject ? clamp(roundTo5(accuracy * 100), 0, 100) : null,
    low: lo === null ? null : clamp(roundTo5(lo * 100), 0, 100),
    high: hi === null ? null : clamp(roundTo5(hi * 100), 0, 100),
    answersNeeded: Math.max(0, minAnswers - answered),
    topicCoverage:
      bankTopicCount && bankTopicCount > 0
        ? clamp((tally?.topicsAttempted.size ?? 0) / bankTopicCount, 0, 1)
        : null,
  };
}

function confidenceFor(subjects: SubjectForecast[]): ForecastConfidence {
  const minAnswered = Math.min(...subjects.map((s) => s.answered));
  const coverages = subjects
    .map((s) => s.topicCoverage)
    .filter((c): c is number => c !== null);
  const minCoverage = coverages.length ? Math.min(...coverages) : null;
  // High needs a deep sample in EVERY subject and, where known,
  // broad topic coverage — depth in three subjects cannot rescue
  // a guess in the fourth.
  if (minAnswered >= 80 && (minCoverage === null || minCoverage >= 0.6)) return "high";
  if (minAnswered >= 40 && (minCoverage === null || minCoverage >= 0.35)) return "medium";
  return "low";
}

function marksLostLedger(
  answers: TimedAnswer[],
  subjects: string[],
  limit: number,
): { entries: MarksLostEntry[]; total: number } {
  const wanted = new Set(subjects);
  const latest = (latestAnswerPerQuestion(answers) as TimedAnswer[]).filter((a) =>
    wanted.has(a.subject),
  );
  const byTopic = new Map<string, MarksLostEntry>();
  for (const a of latest) {
    const key = `${a.subject} ${a.topic}`;
    const e =
      byTopic.get(key) ??
      { subject: a.subject, topic: a.topic, answered: 0, wrong: 0, marksLost: 0 };
    e.answered += 1;
    if (!a.correct) e.wrong += 1;
    byTopic.set(key, e);
  }
  const all = [...byTopic.values()]
    .filter((e) => e.wrong > 0)
    .map((e) => ({ ...e, marksLost: Math.round(e.wrong * marksPerQuestion(e.subject)) }))
    .sort((x, y) => y.marksLost - x.marksLost || y.wrong - x.wrong || x.topic.localeCompare(y.topic));
  return {
    entries: all.slice(0, limit),
    total: all.reduce((sum, e) => sum + e.marksLost, 0),
  };
}

/**
 * Build the forecast for a student's four UTME subjects.
 *
 * `subjects` is exactly the four subject slugs (English first by
 * convention). `answersOldestFirst` is the whole timed history;
 * answers in other subjects are ignored. `bankTopicCounts`
 * (slug → number of topics in the bank) is optional and only
 * sharpens the confidence label.
 */
export function buildForecast(
  subjects: string[],
  answersOldestFirst: TimedAnswer[],
  options: { now?: number; bankTopicCounts?: Record<string, number> } = {},
): ScoreForecast {
  const now = options.now ?? Date.now();
  const tallies = tallyBySubject(answersOldestFirst);
  const subjectForecasts = subjects.map((s) =>
    subjectForecast(s, tallies.get(s), MIN_ANSWERS_PER_SUBJECT, options.bankTopicCounts?.[s]),
  );
  const ready =
    subjects.length === 4 && subjectForecasts.every((s) => s.projected !== null);
  const ledger = marksLostLedger(answersOldestFirst, subjects, MARKS_LOST_LIMIT);

  if (!ready) {
    return {
      status: "insufficient-data",
      subjects: subjectForecasts,
      projected: null,
      low: null,
      high: null,
      confidence: null,
      balance: null,
      movement: null,
      marksLost: ledger.entries,
      totalMarksLost: ledger.total,
    };
  }

  const projected = clamp(
    roundTo5(subjectForecasts.reduce((sum, s) => sum + (s.projected ?? 0), 0)),
    0,
    400,
  );
  const low = clamp(roundTo5(subjectForecasts.reduce((sum, s) => sum + (s.low ?? 0), 0)), 0, 400);
  const high = clamp(
    roundTo5(subjectForecasts.reduce((sum, s) => sum + (s.high ?? 0), 0)),
    0,
    400,
  );

  const sorted = [...subjectForecasts].sort(
    (a, b) => (a.projected ?? 0) - (b.projected ?? 0),
  );
  const weakest = sorted[0];
  const strongest = sorted[sorted.length - 1];
  const gap = (strongest.projected ?? 0) - (weakest.projected ?? 0);

  // Movement: re-project from only the answers given before the
  // window opened. Answers with unknown time (at = 0) count as
  // old — they predate any window we can name.
  const cutoff = now - MOVEMENT_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const older = answersOldestFirst.filter((a) => a.at < cutoff);
  const olderTallies = tallyBySubject(older);
  const olderSubjects = subjects.map((s) =>
    subjectForecast(s, olderTallies.get(s), MIN_ANSWERS_FOR_MOVEMENT, undefined),
  );
  const movement = olderSubjects.every((s) => s.projected !== null)
    ? projected -
      clamp(roundTo5(olderSubjects.reduce((sum, s) => sum + (s.projected ?? 0), 0)), 0, 400)
    : null;

  return {
    status: "ready",
    subjects: subjectForecasts,
    projected,
    low: Math.min(low, projected),
    high: Math.max(high, projected),
    confidence: confidenceFor(subjectForecasts),
    balance: {
      weakest: weakest.subject,
      strongest: strongest.subject,
      gap,
      imbalanced: gap >= IMBALANCE_GAP,
    },
    movement,
    marksLost: ledger.entries,
    totalMarksLost: ledger.total,
  };
}

/** The slice of a saved Attempt row the forecaster reads. */
export interface TimedAttemptLike {
  questions: unknown;
  answers: unknown;
  createdAt?: Date | string | number | null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function attemptTime(a: TimedAttemptLike): number {
  if (a.createdAt instanceof Date) return a.createdAt.getTime();
  if (typeof a.createdAt === "number") return a.createdAt;
  if (typeof a.createdAt === "string") {
    const t = Date.parse(a.createdAt);
    return Number.isNaN(t) ? 0 : t;
  }
  return 0;
}

/**
 * Extract every answered question with its attempt time, oldest
 * attempt first. Same defensive rules as the syllabus map:
 * unanswered (null) is not evidence, malformed rows are skipped,
 * never thrown on. Unlike the map, a question with no topic is
 * kept (topic "") — it still counts toward subject accuracy even
 * if it cannot join the marks-lost ledger by name; a question
 * with no subject is skipped, since it cannot be placed at all.
 */
export function timedAnswersFromAttempts(attempts: TimedAttemptLike[]): TimedAnswer[] {
  const ordered = attempts
    .map((a, i) => ({ a, i, t: attemptTime(a) }))
    .sort((x, y) => x.t - y.t || x.i - y.i);
  const out: TimedAnswer[] = [];
  for (const { a, t } of ordered) {
    if (!Array.isArray(a.questions) || !Array.isArray(a.answers)) continue;
    const answers: unknown[] = a.answers;
    a.questions.forEach((raw, i) => {
      if (!isRecord(raw)) return;
      const { id, answer, subject, topic } = raw;
      const chosen = answers[i];
      if (typeof id !== "string" || !id) return;
      if (typeof answer !== "number" || !Number.isInteger(answer)) return;
      if (typeof chosen !== "number" || !Number.isInteger(chosen)) return;
      if (typeof subject !== "string" || !subject) return;
      out.push({
        questionId: id,
        subject,
        topic: typeof topic === "string" && topic.trim() ? topic : "General",
        correct: chosen === answer,
        at: t,
      });
    });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* WAEC grade projection — pure maths, not yet fed (see header).       */
/* ------------------------------------------------------------------ */

/** WAEC grade bands by percentage (objective papers; a full
 * WAEC grade also weighs theory/practical — label accordingly). */
export const WAEC_GRADE_BANDS: { grade: string; minPercent: number }[] = [
  { grade: "A1", minPercent: 75 },
  { grade: "B2", minPercent: 70 },
  { grade: "B3", minPercent: 65 },
  { grade: "C4", minPercent: 60 },
  { grade: "C5", minPercent: 55 },
  { grade: "C6", minPercent: 50 },
  { grade: "D7", minPercent: 45 },
  { grade: "E8", minPercent: 40 },
  { grade: "F9", minPercent: 0 },
];

export function waecGradeForPercent(percent: number): string {
  const p = clamp(percent, 0, 100);
  return WAEC_GRADE_BANDS.find((b) => p >= b.minPercent)?.grade ?? "F9";
}

export interface WaecGradeProjection {
  subject: string;
  answered: number;
  /** Projected grade, or null below the evidence minimum. */
  grade: string | null;
  /** Grade range from the Wilson interval, best–worst, or null. */
  gradeRange: [string, string] | null;
  answersNeeded: number;
}

/**
 * Project WAEC grades from a WAEC answer history, when one
 * exists. Same evidence minimum and interval honesty as the
 * UTME projection. NOT wired to a page: no durable WAEC history
 * is stored today (see header).
 */
export function projectWaecGrades(
  subjects: string[],
  answersOldestFirst: TimedAnswer[],
): WaecGradeProjection[] {
  const tallies = tallyBySubject(answersOldestFirst);
  return subjects.map((subject) => {
    const t = tallies.get(subject);
    const answered = t?.answered ?? 0;
    const correct = t?.correct ?? 0;
    if (answered < MIN_ANSWERS_PER_SUBJECT) {
      return {
        subject,
        answered,
        grade: null,
        gradeRange: null,
        answersNeeded: MIN_ANSWERS_PER_SUBJECT - answered,
      };
    }
    const [lo, hi] = wilsonInterval(correct, answered);
    return {
      subject,
      answered,
      grade: waecGradeForPercent((correct / answered) * 100),
      gradeRange: [waecGradeForPercent(hi * 100), waecGradeForPercent(lo * 100)],
      answersNeeded: 0,
    };
  });
}
