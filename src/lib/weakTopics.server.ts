/**
 * Server side of Fix My Weak Topics: read the student's attempt
 * history, load their subjects' banks for marks-at-stake, and
 * hand the pages a ready summary. The maths itself is pure and
 * lives in ./weakTopics; this module only fetches.
 */

import { prisma } from "./prisma";
import { loadQuestionBank } from "./questions";
import { getQuestionBatch } from "./subscription";
import {
  practiceSubjectBySlug,
  type PracticeQuestion,
  type SubjectSlug,
} from "./jamb";
import {
  assembleDailyDrill,
  computeTopicMastery,
  parseAttemptHistoryItem,
  spacedRepetitionDue,
  topicBankSizes,
  weakestTopics,
  type DailyDrillPlan,
  type ReviewDueItem,
  type TopicMastery,
} from "./weakTopics";
import type { AssembledExam } from "./jamb";

/** How much history mastery reads: the last 50 saved attempts. */
export const MASTERY_ATTEMPT_LIMIT = 50;

export interface WeakTopicSummary {
  /** The student's chosen subjects (English first), or the subjects in their history. */
  subjects: SubjectSlug[];
  batch: number;
  banks: Partial<Record<SubjectSlug, PracticeQuestion[]>>;
  /** Every topic with evidence, weakest first. */
  mastery: TopicMastery[];
  /** The 3 weakest topics in the chosen subjects. */
  weakest: TopicMastery[];
  due: ReviewDueItem[];
  /** True when the student has answered anything at all. */
  hasHistory: boolean;
}

/**
 * The student's subjects for the engine: their saved JAMB
 * combination when they have one (English first, as saved),
 * otherwise the subjects their history covers, otherwise
 * English alone — the Today card must render for every account,
 * including one that has not picked a course yet.
 */
export function engineSubjects(
  jambSubjects: string[],
  historySubjects: SubjectSlug[],
): SubjectSlug[] {
  const saved = jambSubjects.filter(
    (s): s is SubjectSlug =>
      practiceSubjectBySlug(s) !== undefined && s !== "wounds-to-wings",
  );
  if (saved.length > 0) {
    return saved.includes("english") ? saved : ["english", ...saved];
  }
  if (historySubjects.length > 0) return historySubjects;
  return ["english"];
}

export async function loadWeakTopicSummary(user: {
  id: string;
  jambSubjects: string[];
}): Promise<WeakTopicSummary> {
  const batch = await getQuestionBatch(user.id);
  const rows = prisma
    ? await prisma.attempt.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
        take: MASTERY_ATTEMPT_LIMIT,
        select: { createdAt: true, answers: true, questions: true },
      })
    : [];
  const attempts = rows
    .map((row) => parseAttemptHistoryItem(row))
    .filter((a) => a !== null);
  const historySubjects = [
    ...new Set(attempts.flatMap((a) => a.questions.map((q) => q.subject))),
  ];
  const subjects = engineSubjects(user.jambSubjects, historySubjects);
  // Banks for the chosen subjects plus any subject in the
  // history (marks-at-stake for topics outside the current
  // combination, and substitutes for review questions).
  const bankSubjects = [...new Set([...subjects, ...historySubjects])];
  const banks: Partial<Record<SubjectSlug, PracticeQuestion[]>> = {};
  await Promise.all(
    bankSubjects.map(async (slug) => {
      banks[slug] = await loadQuestionBank(slug, batch);
    }),
  );
  const sizes = topicBankSizes(banks);
  const mastery = computeTopicMastery(attempts, sizes).sort(
    (a, b) => a.adjusted - b.adjusted,
  );
  return {
    subjects,
    batch,
    banks,
    mastery,
    weakest: weakestTopics(mastery, subjects, 3),
    due: spacedRepetitionDue(attempts),
    hasHistory: mastery.length > 0,
  };
}

/** Today's drill exam and its plan, from a loaded summary. */
export function todaysDrill(summary: WeakTopicSummary): {
  exam: AssembledExam;
  plan: DailyDrillPlan;
} {
  return assembleDailyDrill({
    weakest: summary.weakest,
    due: summary.due,
    banks: summary.banks,
    chosenSubjects: summary.subjects,
  });
}
