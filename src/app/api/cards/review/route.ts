import { NextResponse } from "next/server";
import { loadSavedAttempts } from "@/lib/attemptHistory.server";
import { getCurrentUser } from "@/lib/auth";
import { mistakeCardsFromAttempts, scheduleReview } from "@/lib/mistakeCards";
import { prisma } from "@/lib/prisma";
import { hasActiveSubscription } from "@/lib/subscription";

/**
 * Record one Mistake Card review (know / don't know) and save
 * the card's new spaced-repetition schedule.
 *
 * The client sends ONLY { questionId, known }. The server
 * re-derives the student's cards from their saved attempts —
 * with the free cap applied for non-subscribers — and refuses
 * (404) any questionId that is not currently one of their
 * mistake cards. That check is the security boundary: this
 * endpoint can never be used to probe whether some other
 * question exists, to schedule cards for questions never
 * answered, or (for a lapsed subscriber) to reach answers
 * beyond the free cap. The response carries only the new
 * schedule, never card content.
 */
export async function POST(request: Request) {
  if (!prisma) {
    return NextResponse.json(
      { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
      { status: 503 },
    );
  }
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const { questionId, known } = (body ?? {}) as {
    questionId?: unknown;
    known?: unknown;
  };
  if (typeof questionId !== "string" || !questionId || typeof known !== "boolean") {
    return NextResponse.json(
      { error: "Send { questionId, known }." },
      { status: 400 },
    );
  }

  const [attempts, subscribed] = await Promise.all([
    loadSavedAttempts(user.id),
    hasActiveSubscription(user.id),
  ]);
  const card = mistakeCardsFromAttempts(attempts, { subscribed }).find(
    (c) => c.questionId === questionId,
  );
  if (!card) {
    return NextResponse.json({ error: "That card is not in your deck." }, { status: 404 });
  }

  const existing = await prisma.mistakeCardState.findUnique({
    where: { userId_questionId: { userId: user.id, questionId } },
  });
  const next = scheduleReview(
    existing
      ? {
          questionId,
          repetitions: existing.repetitions,
          intervalDays: existing.intervalDays,
          lapses: existing.lapses,
          dueAt: existing.dueAt.getTime(),
          lastReviewedAt: existing.lastReviewedAt?.getTime() ?? null,
        }
      : null,
    questionId,
    known,
    Date.now(),
  );

  await prisma.mistakeCardState.upsert({
    where: { userId_questionId: { userId: user.id, questionId } },
    create: {
      userId: user.id,
      questionId,
      subject: card.subject,
      repetitions: next.repetitions,
      intervalDays: next.intervalDays,
      lapses: next.lapses,
      dueAt: new Date(next.dueAt),
      lastReviewedAt: next.lastReviewedAt ? new Date(next.lastReviewedAt) : null,
    },
    update: {
      subject: card.subject,
      repetitions: next.repetitions,
      intervalDays: next.intervalDays,
      lapses: next.lapses,
      dueAt: new Date(next.dueAt),
      lastReviewedAt: next.lastReviewedAt ? new Date(next.lastReviewedAt) : null,
    },
  });

  return NextResponse.json({
    ok: true,
    intervalDays: next.intervalDays,
    dueAt: new Date(next.dueAt).toISOString(),
  });
}
