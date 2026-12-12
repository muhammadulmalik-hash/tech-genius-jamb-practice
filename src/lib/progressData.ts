/**
 * Server-side loading for streak / parent / centre aggregates
 * (Phase 2, strategy §2.7/§2.18/§2.20).
 *
 * Reads only what the aggregates need:
 * - Attempt rows (mode, scores, breakdown, answers, questions,
 *   createdAt) — questions/answers are read ONLY so weak topics
 *   can be computed in src/lib/progressSummary.ts; they are never
 *   emitted to a parent or a centre.
 * - StudyActivity rows (drills / cards / WAEC finishes recorded
 *   outside the attempt flow) and WAEC sessions with answers, as
 *   extra streak sessions. A WAEC session counts from its start
 *   time with the answers saved on it; stems are never read.
 *
 * Server only: never import from a browser page.
 */

import { prisma } from "./prisma";
import type { AttemptLike } from "./progressSummary";
import { isMeaningfulSession, type SessionKind, type StudySession } from "./streak";

const ACTIVITY_KINDS: SessionKind[] = ["drill", "cards", "waec", "mock", "practice"];

/** Record one drill / card / WAEC session for the streak. Counts only. */
export async function recordStudyActivity(
  userId: string,
  kind: SessionKind,
  answeredCount: number,
  minutes?: number,
): Promise<boolean> {
  if (!prisma) return false;
  if (!ACTIVITY_KINDS.includes(kind)) return false;
  if (!Number.isInteger(answeredCount) || answeredCount < 0) return false;
  await prisma.studyActivity.create({
    data: {
      userId,
      kind,
      answeredCount,
      minutes: minutes != null && Number.isFinite(minutes) ? Math.round(minutes) : null,
    },
  });
  return true;
}

/** Answered count from a WAEC session's saved answers Json. Pure. */
export function waecAnsweredCount(saved: unknown): number {
  const list = Array.isArray(saved)
    ? saved
    : saved && typeof saved === "object" && Array.isArray((saved as { answers?: unknown }).answers)
      ? ((saved as { answers: unknown[] }).answers)
      : [];
  return list.filter(
    (entry) =>
      entry != null &&
      typeof entry === "object" &&
      typeof (entry as { chosen?: unknown }).chosen === "number",
  ).length;
}

export interface ProgressInputs {
  attempts: AttemptLike[];
  extraSessions: StudySession[];
}

/**
 * Attempts + extra sessions for a set of students, grouped by user
 * id. One query per table regardless of cohort size.
 */
export async function loadProgressInputs(
  userIds: string[],
): Promise<Map<string, ProgressInputs>> {
  const out = new Map<string, ProgressInputs>(
    userIds.map((id) => [id, { attempts: [], extraSessions: [] }]),
  );
  if (!prisma || userIds.length === 0) return out;

  const [attempts, activities, waecSessions] = await Promise.all([
    prisma.attempt.findMany({
      where: { userId: { in: userIds } },
      select: {
        userId: true,
        mode: true,
        title: true,
        totalScore: true,
        totalPossible: true,
        correct: true,
        total: true,
        breakdown: true,
        answers: true,
        questions: true,
        createdAt: true,
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.studyActivity.findMany({
      where: { userId: { in: userIds } },
      select: { userId: true, kind: true, answeredCount: true, minutes: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.waecSession.findMany({
      where: { userId: { in: userIds } },
      select: { userId: true, answers: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  for (const a of attempts) out.get(a.userId)?.attempts.push(a);
  for (const act of activities) {
    if (!ACTIVITY_KINDS.includes(act.kind as SessionKind)) continue;
    out.get(act.userId)?.extraSessions.push({
      kind: act.kind as SessionKind,
      answeredCount: act.answeredCount,
      minutes: act.minutes ?? undefined,
      at: act.createdAt,
    });
  }
  for (const w of waecSessions) {
    const session: StudySession = {
      kind: "waec",
      answeredCount: waecAnsweredCount(w.answers),
      at: w.createdAt,
    };
    // A WAEC paper merely opened (no real answers) is not a session.
    if (isMeaningfulSession(session)) out.get(w.userId)?.extraSessions.push(session);
  }
  return out;
}
