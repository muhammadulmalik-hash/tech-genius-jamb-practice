/**
 * Saturday League paper assembly — SERVER ONLY.
 *
 * The same paper for everyone: batch + group derive from the
 * leagueId, and each subject's draw uses a seeded RNG keyed
 * by leagueId+subject, so two students with the same subject
 * face identical questions. Delivery shuffles question order
 * per student and shuffles each question's options per
 * student (the correct index is remapped server-side at
 * scoring — the client never receives it).
 *
 * Scoring re-derives the paper and the student's option
 * permutation from the same seeds, so nothing about the
 * paper needs storing on the entry row.
 */

import {
  pickMockSectionQuestions,
  scoreSubject,
  subjectBySlug,
  type ExamQuestion,
  type SubjectSlug,
} from "./jamb";
import { QUESTION_BATCH_COUNT, loadQuestionBank } from "./questions";
import { seededRandom, seededShuffle } from "./offlinePack";
import { leagueDeliveryOrder, leaguePaperSource, leagueSubjectSeed } from "./league";

export interface LeagueClientQuestion {
  id: string;
  subject: SubjectSlug;
  topic: string;
  question: string;
  options: [string, string, string, string];
  image?: string;
}

export async function buildLeaguePaper(
  leagueId: string,
  subjects: SubjectSlug[],
): Promise<ExamQuestion[]> {
  const { batch, group } = leaguePaperSource(leagueId, QUESTION_BATCH_COUNT);
  const slugs: SubjectSlug[] = ["english", ...subjects];
  const sections: ExamQuestion[] = [];
  for (const slug of slugs) {
    const subject = subjectBySlug(slug);
    if (!subject) throw new Error(`Unknown subject: ${slug}.`);
    const bank = await loadQuestionBank(slug, batch);
    const picked = pickMockSectionQuestions(
      bank,
      subject.mockCount,
      group,
      true,
      seededRandom(leagueSubjectSeed(leagueId, slug)),
    );
    sections.push(...picked.map((q) => ({ ...q, subject: slug })));
  }
  return sections;
}

/** Option permutation for one student+question: display index -> original index. */
export function leagueOptionOrder(leagueId: string, userId: string, questionId: string): number[] {
  return seededShuffle([0, 1, 2, 3], `league-options:${leagueId}:${userId}:${questionId}`);
}

export function toLeagueClientQuestions(
  paper: ExamQuestion[],
  leagueId: string,
  userId: string,
): LeagueClientQuestion[] {
  const ordered = leagueDeliveryOrder(paper, leagueId, userId);
  return ordered.map((q) => {
    const order = leagueOptionOrder(leagueId, userId, q.id);
    return {
      id: q.id,
      subject: q.subject,
      topic: q.topic,
      question: q.question,
      options: order.map((i) => q.options[i]) as [string, string, string, string],
      ...(q.image !== undefined ? { image: q.image } : {}),
    };
  });
}

export interface LeagueScore {
  score: number;
  correct: number;
  total: number;
  breakdown: { subject: SubjectSlug; correct: number; total: number; score: number }[];
}

/**
 * Score a submission. `answers` maps questionId -> chosen
 * DISPLAY option index (as the student saw it) or null.
 * Unknown ids are ignored; missing ids count unanswered.
 */
export function scoreLeagueSubmission(
  paper: ExamQuestion[],
  leagueId: string,
  userId: string,
  answers: Map<string, number | null>,
): LeagueScore {
  const bySubject = new Map<SubjectSlug, { correct: number; total: number }>();
  let correct = 0;
  for (const q of paper) {
    const bucket = bySubject.get(q.subject) ?? { correct: 0, total: 0 };
    bucket.total++;
    const chosenDisplay = answers.get(q.id) ?? null;
    if (chosenDisplay !== null) {
      const original = leagueOptionOrder(leagueId, userId, q.id)[chosenDisplay];
      if (original === q.answer) {
        correct++;
        bucket.correct++;
      }
    }
    bySubject.set(q.subject, bucket);
  }
  const breakdown = [...bySubject.entries()].map(([subject, b]) => ({
    subject,
    correct: b.correct,
    total: b.total,
    score: scoreSubject(b.correct, b.total),
  }));
  return {
    score: breakdown.reduce((sum, b) => sum + b.score, 0),
    correct,
    total: paper.length,
    breakdown,
  };
}
