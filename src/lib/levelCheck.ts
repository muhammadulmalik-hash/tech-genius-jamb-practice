/**
 * Check your JAMB level — the designed first 10 questions of a
 * real mock, a projected score range, the weakest topic named,
 * and the paywall framed as "finish this mock".
 *
 * How it fits the existing machinery (nothing here is a new path
 * around the free limits):
 * - The level check IS the start of a full 180-question mock:
 *   English 60 + the student's 3 subjects at 40 each, assembled
 *   from their current set and mock group and pinned exactly
 *   like a mock (see getOrCreateExamPin in ./examSession). It
 *   counts as one free test start for an unpaid student, like
 *   every new test (FREE_TEST_LIMIT in ./freeTestLimit).
 * - The first 10 questions the student answers are DESIGNED,
 *   not the first 10 of English: 4 Use of English questions
 *   (comprehension, grammar, the prescribed novel, synonyms)
 *   and 2 from each chosen subject, each pair from that
 *   subject's two highest-marks topics, interleaved
 *   English / subject / subject / subject. They sit at fixed
 *   places in the pinned mock — the first questions of each
 *   subject section (see LEVEL_DIAGNOSTIC_INDICES) — so the
 *   server always knows which 10 questions the diagnosis came
 *   from, and the student who subscribes finishes the SAME
 *   mock with those 10 answers already in place. They never
 *   start a fresh mock and lose them.
 * - Stems are fetched one at a time from the pin through
 *   GET /api/exam-questions, so the 10-stem free view budget
 *   (FREE_VIEW_LIMIT) is spent on exactly the diagnostic 10
 *   and an 11th stem is refused by the server, as in any test.
 *   The diagnosis itself is scored by POST /api/level-check,
 *   which returns only aggregates — a projected range, the
 *   per-subject counts and the weakest topic's name. No correct
 *   answer and no explanation ever leaves the server here.
 * - Visibility (the owner's rule): ONLY non-subscribers see
 *   the hook. A subscriber is sent to the ordinary mock. A
 *   non-subscriber who already started and hit the paywall
 *   resumes at the paywall — their projection and the
 *   finish-this-mock prompt — never a fresh start.
 *
 * Signed-in only, deliberately: the pin, the view budget, the
 * free-start count and the saved answers are all keyed by
 * account. A no-account version would need a parallel anonymous
 * session system (its own pin table, abuse limits and a
 * carry-over into the new account) — that is a separate build,
 * documented in PHASE2-MANIFEST.txt, not a shortcut taken here.
 */

import {
  FREE_ANSWERS,
  MOCK_DURATION_MIN,
  isPracticeOnlySubject,
  pickBalancedQuestions,
  practiceSubjectBySlug,
  questionsInGroup,
  subjectBySlug,
  type AssembledExam,
  type ExamQuestion,
  type PracticeQuestion,
  type SubjectSlug,
} from "./jamb";

/** The diagnostic is exactly the free answers: 10, never more. */
export const LEVEL_CHECK_QUESTIONS = FREE_ANSWERS;

/** How many diagnostic questions each section contributes: English 4, each other subject 2. */
export const LEVEL_DIAGNOSTIC_PER_SECTION = [4, 2, 2, 2] as const;

/**
 * Where the diagnostic questions sit in the assembled mock: the
 * first questions of each subject section. English runs 0–59,
 * then each chosen subject runs 40 — so the diagnostic indices
 * are fixed for every level mock, which is what lets the
 * scoring route verify a submission without trusting the
 * browser to name the questions.
 */
export const LEVEL_DIAGNOSTIC_INDICES: readonly number[] = [
  0, 1, 2, 3, // Use of English (section 0, questions 1–4)
  60, 61, // first chosen subject (section 1, questions 1–2)
  100, 101, // second chosen subject
  140, 141, // third chosen subject
];

/**
 * The order the student meets the diagnostic questions:
 * English, then one from each subject, twice round, then the
 * last two English questions. Interleaving the subjects is the
 * design — a diagnosis from English alone would say nothing
 * about the other three subjects, and a projected score built
 * on it would be a guess dressed as a number.
 */
export const LEVEL_DIAGNOSTIC_ORDER: readonly number[] = [
  0, 60, 100, 140, 1, 61, 101, 141, 2, 3,
];

/**
 * The Use of English blueprint: one question each from the
 * topics that carry the subject — a passage question, grammar,
 * the prescribed novel and vocabulary. If a set ever lacks one
 * of these topics, the largest remaining topics fill in (see
 * pickDiagnosticQuestions), so the check never fails to start.
 */
export const LEVEL_ENGLISH_TOPICS = [
  "Comprehension",
  "Basic grammar",
  "Prescribed reading text (novel)",
  "Synonyms",
] as const;

/** One diagnostic question, as the server knows it. */
export interface LevelDiagnosticItem {
  /** Index into the assembled mock (see LEVEL_DIAGNOSTIC_INDICES). */
  index: number;
  subject: SubjectSlug;
  topic: string;
}

/** A level mock: the full exam plus its designed first 10. */
export interface LevelMock {
  exam: AssembledExam;
  /** The diagnostic questions in the order the student meets them. */
  diagnostic: LevelDiagnosticItem[];
}

/**
 * The identity of a level mock: its own session key, distinct
 * from the ordinary mock key, so the level check pins its own
 * session, counts as its own free start, and can never resume
 * — or be resumed by — an ordinary mock with the same subjects.
 * The set and group are in the key for the same reason they are
 * in the mock key: a set switch mid-test must not corrupt the
 * saved session.
 */
export function levelSessionKey(
  subjects: SubjectSlug[],
  batch: number,
  group: number,
): string {
  return `level:mock:${subjects.join(",")}:batch=${batch}:group=${group}`;
}

/** Topic sizes in a bank, largest first (name breaks ties, so the order is stable). */
function topicsBySize(bank: PracticeQuestion[]): { topic: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const q of bank) counts.set(q.topic, (counts.get(q.topic) ?? 0) + 1);
  return [...counts.entries()]
    .map(([topic, count]) => ({ topic, count }))
    .sort((a, b) => b.count - a.count || a.topic.localeCompare(b.topic));
}

/**
 * Pick `count` diagnostic questions from one subject's pool:
 * one per topic, topics in the given preference order first
 * (the English blueprint), then the subject's largest topics —
 * the topics worth the most marks, so the diagnosis samples
 * where the score actually lives. Within a topic the question
 * is drawn at random, preferring one without a diagram (the
 * check must load fast on a slow connection; a diagram question
 * is only used when the topic has nothing else).
 */
export function pickDiagnosticQuestions(
  pool: PracticeQuestion[],
  count: number,
  preferredTopics: readonly string[] = [],
  random: () => number = Math.random,
): PracticeQuestion[] {
  const byTopic = new Map<string, PracticeQuestion[]>();
  for (const q of pool) {
    const list = byTopic.get(q.topic);
    if (list) list.push(q);
    else byTopic.set(q.topic, [q]);
  }
  const topicOrder = [
    ...preferredTopics.filter((t) => byTopic.has(t)),
    ...topicsBySize(pool)
      .map((t) => t.topic)
      .filter((t) => !preferredTopics.includes(t)),
  ];
  const picked: PracticeQuestion[] = [];
  for (const topic of topicOrder) {
    if (picked.length >= count) break;
    const candidates = byTopic.get(topic)!;
    const plain = candidates.filter((q) => q.image === undefined);
    const from = plain.length > 0 ? plain : candidates;
    picked.push(from[Math.floor(random() * from.length)]);
  }
  if (picked.length < count) {
    throw new Error("Not enough topics to design the level check.");
  }
  return picked;
}

/**
 * Assemble the level mock: a full mock (English 60 + 3 × 40)
 * whose sections OPEN with the designed diagnostic questions.
 * Each section is drawn from the student's mock group when the
 * bank has it — the same group an ordinary mock would use, so
 * finishing this mock is a real mock sitting — falling back to
 * the whole set exactly like pickMockSectionQuestions. The
 * rest of each section is the usual topic-balanced draw from
 * what is left of the pool. Throws on the same bad subject
 * choices assembleMock throws on.
 */
export function assembleLevelMock(
  chosen: SubjectSlug[],
  banks: Record<string, PracticeQuestion[]>,
  random: () => number = Math.random,
  group?: number,
): LevelMock {
  if (chosen.length !== 3) {
    throw new Error("A JAMB mock needs exactly 3 subjects besides English.");
  }
  if (new Set(chosen).size !== chosen.length) {
    throw new Error("Choose three different subjects.");
  }
  if (chosen.includes("english")) {
    throw new Error("Use of English is compulsory — pick three other subjects.");
  }
  const practiceOnly = chosen.filter(isPracticeOnlySubject);
  if (practiceOnly.length > 0) {
    throw new Error(
      `${practiceOnly.map((s) => practiceSubjectBySlug(s)?.name ?? s).join(", ")} is practice-only and cannot be in a mock.`,
    );
  }
  const slugs: SubjectSlug[] = ["english", ...chosen];
  const sections = slugs.map((slug, sectionIndex) => {
    const subject = subjectBySlug(slug);
    const bank = banks[slug];
    if (!subject) throw new Error(`Unknown subject: ${slug}.`);
    if (!bank || bank.length < subject.mockCount) {
      throw new Error(`No question bank loaded for ${subject.name}.`);
    }
    const grouped =
      group !== undefined ? questionsInGroup(bank, group) : [];
    const pool = grouped.length >= subject.mockCount ? grouped : bank;
    const diagnosticCount = LEVEL_DIAGNOSTIC_PER_SECTION[sectionIndex];
    const diagnostic = pickDiagnosticQuestions(
      pool,
      diagnosticCount,
      slug === "english" ? LEVEL_ENGLISH_TOPICS : [],
      random,
    );
    const diagnosticIds = new Set(diagnostic.map((q) => q.id));
    const restPool = pool.filter((q) => !diagnosticIds.has(q.id));
    const rest = pickBalancedQuestions(
      restPool,
      subject.mockCount - diagnosticCount,
      true,
      random,
    );
    const questions: ExamQuestion[] = [...diagnostic, ...rest].map((q) => ({
      ...q,
      subject: slug,
    }));
    return { subject: slug, questions };
  });
  const exam: AssembledExam = {
    mode: "mock",
    title: "JAMB Mock Exam",
    durationMin: MOCK_DURATION_MIN,
    sections,
    questions: sections.flatMap((s) => s.questions),
  };
  const diagnostic = LEVEL_DIAGNOSTIC_ORDER.map((index) => {
    const q = exam.questions[index];
    return { index, subject: q.subject, topic: q.topic };
  });
  return { exam, diagnostic };
}

/** What the level-check page should show this student. */
export type LevelCheckVisibility =
  /** Subscriber: the hook is never shown; send them to the ordinary mock. */
  | "hidden-subscriber"
  /** Non-subscriber, nothing started: offer the check. */
  | "start"
  /** Non-subscriber, check started but the 10 not finished: resume the questions. */
  | "resume-questions"
  /** Non-subscriber who hit the paywall: resume at the paywall, never a fresh start. */
  | "resume-paywall";

/**
 * The visibility rule, in one place so the page, the cards and
 * the tests all read the same decision. `viewedCount` is how
 * many distinct questions of the pinned level mock the student
 * has opened (the server's view-budget record): once it reaches
 * the diagnostic 10, the student is at the paywall whether or
 * not this browser still holds their answers.
 */
export function levelCheckVisibility(input: {
  subscribed: boolean;
  hasPin: boolean;
  viewedCount: number;
}): LevelCheckVisibility {
  if (input.subscribed) return "hidden-subscriber";
  if (!input.hasPin) return "start";
  if (input.viewedCount >= LEVEL_CHECK_QUESTIONS) return "resume-paywall";
  return "resume-questions";
}

/** One answered diagnostic question, scored by the server. */
export interface LevelAnswerResult {
  index: number;
  subject: SubjectSlug;
  topic: string;
  correct: boolean;
  /**
   * Roughly how many marks this topic is worth in its subject
   * (its share of the subject's bank × 100) — the bank is built
   * in mock proportions, so the share tracks the mock. Null
   * when the caller cannot supply bank sizes.
   */
  marksAtStake: number | null;
}

/** The diagnosis shown at the paywall. Aggregates only — no answers. */
export interface LevelDiagnosis {
  correct: number;
  total: number;
  /** Per-subject correct counts, English first. */
  subjects: { subject: SubjectSlug; correct: number; total: number }[];
  /** Projected UTME score, as a range out of 400 — never a single promised number. */
  projectedLow: number;
  projectedHigh: number;
  /**
   * The weakest topic among the questions missed — the missed
   * topic worth the most marks, so the one fixing pays most.
   * Null when nothing was missed.
   */
  weakestTopic: {
    subject: SubjectSlug;
    topic: string;
    marksAtStake: number | null;
  } | null;
}

/**
 * Turn the 10 scored answers into the diagnosis. The projection
 * is deliberately a RANGE: 10 questions cannot pin a 400-mark
 * score, and pretending otherwise would be a lie the student
 * pays for. Each subject's rate is Laplace-smoothed
 * ((correct+1)/(total+2), so 2/2 is strong evidence, not
 * certainty), scaled to the subject's 100 marks, and the range
 * is the point estimate ± about one standard error of the
 * total, rounded outward to the nearest 5 and clamped to
 * 0–400. A perfect 10 projects high with room above it; a
 * blank 10 projects low without writing the student off.
 */
export function diagnoseLevel(results: LevelAnswerResult[]): LevelDiagnosis {
  const bySubject = new Map<SubjectSlug, { correct: number; total: number }>();
  for (const r of results) {
    const cur = bySubject.get(r.subject) ?? { correct: 0, total: 0 };
    cur.total += 1;
    if (r.correct) cur.correct += 1;
    bySubject.set(r.subject, cur);
  }
  let point = 0;
  let variance = 0;
  for (const { correct, total } of bySubject.values()) {
    const p = (correct + 1) / (total + 2);
    point += p * 100;
    variance += (p * (1 - p)) / total * 100 * 100;
  }
  const margin = Math.sqrt(variance);
  const projectedLow = Math.max(0, Math.floor((point - margin) / 5) * 5);
  const projectedHigh = Math.min(400, Math.ceil((point + margin) / 5) * 5);

  const missed = results.filter((r) => !r.correct);
  const weakest = missed.length
    ? [...missed].sort(
        (a, b) => (b.marksAtStake ?? 0) - (a.marksAtStake ?? 0),
      )[0]
    : null;

  return {
    correct: results.filter((r) => r.correct).length,
    total: results.length,
    subjects: [...bySubject.entries()].map(([subject, s]) => ({
      subject,
      correct: s.correct,
      total: s.total,
    })),
    projectedLow,
    projectedHigh,
    weakestTopic: weakest
      ? {
          subject: weakest.subject,
          topic: weakest.topic,
          marksAtStake: weakest.marksAtStake,
        }
      : null,
  };
}

/**
 * Validate a diagnosis submission from the browser: exactly the
 * diagnostic indices, each once, each with a chosen option.
 * Returns the answers in diagnostic order, or null when the
 * submission is anything else — a tampered client asking the
 * server to score (and thereby reveal) questions beyond the
 * free 10 gets nothing.
 */
export function parseLevelSubmission(
  value: unknown,
): { index: number; chosen: number }[] | null {
  if (!Array.isArray(value) || value.length !== LEVEL_CHECK_QUESTIONS) {
    return null;
  }
  const byIndex = new Map<number, number>();
  for (const entry of value) {
    if (!entry || typeof entry !== "object") return null;
    const { index, chosen } = entry as { index?: unknown; chosen?: unknown };
    if (
      typeof index !== "number" ||
      !LEVEL_DIAGNOSTIC_INDICES.includes(index) ||
      byIndex.has(index)
    ) {
      return null;
    }
    if (
      typeof chosen !== "number" ||
      !Number.isInteger(chosen) ||
      chosen < 0 ||
      chosen > 3
    ) {
      return null;
    }
    byIndex.set(index, chosen);
  }
  return LEVEL_DIAGNOSTIC_ORDER.map((index) => ({
    index,
    chosen: byIndex.get(index)!,
  }));
}
