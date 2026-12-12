/**
 * Server-side flashcard flip accounting. The free limit is
 * the first 10 flips per subject across all topics (see
 * flashcards.ts): each distinct card a non-subscriber flips
 * is recorded, and a new flip is allowed only while the
 * subject total is under the cap. Count + record happen in
 * one transaction under a per-user/subject advisory lock, so
 * racing flips in different topics cannot both spend the
 * last free flip. Subscribers are never recorded or capped.
 */

import { canFlip } from "./flashcards";
import { prisma } from "./prisma";

/** Question ids this student has flipped in a subject's current set. */
export async function flippedFlashcardIds(
  userId: string,
  subject: string,
  batch: number,
 ): Promise<Set<string>> {
  if (!prisma) return new Set();
  const rows = await prisma.flashcardFlip.findMany({
    where: { userId, subject, batch },
    select: { questionId: true },
  });
  return new Set(rows.map((r) => r.questionId));
}

/**
 * Claim one flip. Returns true when the card may be revealed:
 * subscriber, already-flipped card, or a new card inside the
 * subject's free 10 (recorded here). False at the cap.
 */
export async function claimFlashcardFlip(
  userId: string,
  subject: string,
  batch: number,
  questionId: string,
  subscribed: boolean,
): Promise<boolean> {
  if (subscribed) return true;
  if (!prisma) return false;
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`flashcard-flips:${userId}:${subject}:${batch}`}))`;
    const rows = await tx.flashcardFlip.findMany({
      where: { userId, subject, batch },
      select: { questionId: true },
    });
    const already = rows.some((r) => r.questionId === questionId);
    if (!canFlip(false, already, rows.length)) return false;
    if (!already) {
      await tx.flashcardFlip.create({
        data: { userId, subject, batch, questionId },
      });
    }
    return true;
  });
}
