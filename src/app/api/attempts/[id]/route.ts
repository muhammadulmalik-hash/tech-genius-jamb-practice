import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { hasActiveSubscription } from "@/lib/subscription";

function unavailable() {
  return NextResponse.json(
    { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
    { status: 503 },
  );
}

/**
 * Read one finished attempt back, for retrying the questions the
 * student got wrong. Returns the attempt's questions, answers,
 * mode and title. The attempt must belong to the signed-in student
 * — a missing attempt, or one that belongs to someone else, is a
 * 404, so one student can never read another's session.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!prisma) return unavailable();
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await params;
  const attempt = await prisma.attempt.findUnique({ where: { id } });
  if (!attempt || attempt.userId !== user.id) {
    return NextResponse.json({ error: "Attempt not found." }, { status: 404 });
  }
  return NextResponse.json({
    id: attempt.id,
    mode: attempt.mode,
    title: attempt.title,
    questions: attempt.questions,
    answers: attempt.answers,
    subscribed: await hasActiveSubscription(user.id),
  });
}
