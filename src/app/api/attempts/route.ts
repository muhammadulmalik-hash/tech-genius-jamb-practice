import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { FREE_ANSWERS } from "@/lib/jamb";
import { hasActiveSubscription } from "@/lib/subscription";

function unavailable() {
  return NextResponse.json(
    { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
    { status: 503 },
  );
}

/**
 * Save a finished mock or practice session to the student's
 * progress history. The score is computed in the browser by the
 * exam room and sent here with the questions and answers, so the
 * account page can review it later. Requires sign-in; the attempt
 * is only ever saved to the signed-in student's own account.
 * Body: { result, exam } — the same stored result the results page
 * reads from sessionStorage.
 *
 * The free-answers rule is enforced here as well as in the exam
 * room: a student without an active subscription may only save a
 * session with at most 10 answered questions. The exam room stops
 * them answering an 11th; this stops a tampered client saving a
 * full session it never paid for. A short session (10 or fewer
 * answers) always saves.
 */
export async function POST(request: Request) {
  if (!prisma) return unavailable();
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const data = body as {
    result?: {
      mode?: unknown;
      title?: unknown;
      answers?: unknown;
      subjects?: unknown;
      totalScore?: unknown;
      totalPossible?: unknown;
      autoSubmitted?: unknown;
    };
    exam?: { questions?: unknown };
  };
  const result = data.result;
  const questions = data.exam?.questions;
  if (
    !result ||
    (result.mode !== "mock" && result.mode !== "practice") ||
    typeof result.title !== "string" ||
    !Array.isArray(result.answers) ||
    !Array.isArray(result.subjects) ||
    typeof result.totalScore !== "number" ||
    typeof result.totalPossible !== "number" ||
    !Array.isArray(questions)
  ) {
    return NextResponse.json({ error: "Invalid attempt." }, { status: 400 });
  }
  const subjects = result.subjects as { subject?: unknown; correct?: unknown; total?: unknown; score?: unknown }[];
  if (subjects.some((s) => typeof s.subject !== "string" || typeof s.correct !== "number" || typeof s.total !== "number" || typeof s.score !== "number")) {
    return NextResponse.json({ error: "Invalid attempt." }, { status: 400 });
  }
  const answeredCount = (result.answers as unknown[]).filter((a) => a !== null).length;
  if (answeredCount > FREE_ANSWERS && !(await hasActiveSubscription(user.id))) {
    return NextResponse.json(
      { error: "Subscribe for full usage to save a session with more than 10 answered questions." },
      { status: 402 },
    );
  }
  const correct = subjects.reduce((sum, s) => sum + (s.correct as number), 0);
  const total = subjects.reduce((sum, s) => sum + (s.total as number), 0);
  const attempt = await prisma.attempt.create({
    data: {
      userId: user.id,
      mode: result.mode,
      title: result.title,
      subjects: subjects.map((s) => s.subject as string),
      totalScore: result.totalScore,
      totalPossible: result.totalPossible,
      correct,
      total,
      breakdown: result.subjects,
      answers: result.answers,
      questions,
      autoSubmitted: result.autoSubmitted === true,
    },
  });
  return NextResponse.json({ ok: true, id: attempt.id });
}

/**
 * Delete the signed-in student's whole session history — every
 * saved attempt, free or paid. Only ever the caller's own rows:
 * the delete is scoped to their user id, so another student's
 * history is never touched. The account page refreshes afterwards,
 * so the list and the subject averages that came from those
 * sessions clear together. Subscriptions, profile and course are
 * untouched. Requires sign-in.
 */
export async function DELETE() {
  if (!prisma) return unavailable();
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const deleted = await prisma.attempt.deleteMany({ where: { userId: user.id } });
  return NextResponse.json({ ok: true, deleted: deleted.count });
}
