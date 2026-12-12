import { prisma } from "./prisma";

/**
 * How many saved sessions the forecaster / mistake cards read,
 * newest first — the same cap and reasoning as the syllabus map
 * (src/app/syllabus/page.tsx): each attempt carries its full
 * question list, so an unbounded read gets heavy; 200 sessions
 * is far beyond any current account. The durable fix, when
 * accounts approach it, is a per-question answer record written
 * at submit time.
 */
export const MAX_ATTEMPTS_READ = 200;

export interface SavedAttemptRow {
  questions: unknown;
  answers: unknown;
  createdAt: Date;
}

/** The student's saved attempts, newest first; [] when account
 * storage is not configured. Callers sort oldest-first as their
 * pure logic requires. */
export async function loadSavedAttempts(userId: string): Promise<SavedAttemptRow[]> {
  if (!prisma) return [];
  return prisma.attempt.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: MAX_ATTEMPTS_READ,
    select: { questions: true, answers: true, createdAt: true },
  });
}
