import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import type { SubjectSlug } from "@/lib/jamb";
import { leagueImprovement, leagueSubmitAllowed, leagueWindowById } from "@/lib/league";
import { buildLeaguePaper, scoreLeagueSubmission } from "@/lib/league.server";

/**
 * POST /api/league/submit — score the one attempt.
 * Server-timed (deadline + 60s grace for the final save),
 * scored from the re-derived paper, improvement computed
 * against the previous league score or recent mock average.
 * A second submit returns the stored result, never a rescore.
 */
export async function POST(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Account storage is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Send your answers." }, { status: 400 });
  }
  const b = body as Record<string, unknown>;
  if (typeof b.leagueId !== "string" || !leagueWindowById(b.leagueId)) {
    return NextResponse.json({ error: "Unknown league." }, { status: 400 });
  }
  if (!Array.isArray(b.answers) || b.answers.length > 200) {
    return NextResponse.json({ error: "Send your answers." }, { status: 400 });
  }
  const answers = new Map<string, number | null>();
  for (const raw of b.answers) {
    if (!raw || typeof raw !== "object") return NextResponse.json({ error: "Send your answers." }, { status: 400 });
    const a = raw as Record<string, unknown>;
    if (typeof a.questionId !== "string") return NextResponse.json({ error: "Send your answers." }, { status: 400 });
    if (a.chosen !== null && (!Number.isInteger(a.chosen) || (a.chosen as number) < 0 || (a.chosen as number) > 3)) {
      return NextResponse.json({ error: "Send your answers." }, { status: 400 });
    }
    answers.set(a.questionId, a.chosen as number | null);
  }

  const entry = await prisma.leagueEntry.findUnique({
    where: { userId_leagueId: { userId: user.id, leagueId: b.leagueId } },
  });
  if (!entry) return NextResponse.json({ error: "You have not entered this league." }, { status: 404 });
  if (entry.submittedAt) {
    return NextResponse.json({
      alreadySubmitted: true,
      score: entry.score,
      correct: entry.correct,
      total: entry.total,
      improvement: entry.improvement,
      breakdown: entry.breakdown,
    });
  }
  const now = new Date();
  if (!leagueSubmitAllowed(now, entry.deadline)) {
    return NextResponse.json({ error: "Time is up for this league attempt." }, { status: 409 });
  }

  const paper = await buildLeaguePaper(b.leagueId, entry.subjects as SubjectSlug[]);
  const result = scoreLeagueSubmission(paper, b.leagueId, user.id, answers);

  const previous = await prisma.leagueEntry.findFirst({
    where: { userId: user.id, leagueId: { lt: b.leagueId }, submittedAt: { not: null } },
    orderBy: { leagueId: "desc" },
    select: { score: true },
  });
  let recentMockAverage: number | null = null;
  if (!previous?.score && previous?.score !== 0) {
    const mocks = await prisma.attempt.findMany({
      where: { userId: user.id, mode: "mock" },
      orderBy: { createdAt: "desc" },
      take: 3,
      select: { totalScore: true },
    });
    if (mocks.length > 0) {
      recentMockAverage = mocks.reduce((s, m) => s + m.totalScore, 0) / mocks.length;
    }
  }
  const improvement = leagueImprovement(result.score, previous?.score ?? null, recentMockAverage);

  await prisma.leagueEntry.update({
    where: { id: entry.id },
    data: {
      submittedAt: now,
      score: result.score,
      correct: result.correct,
      total: result.total,
      breakdown: result.breakdown,
      improvement,
    },
  });

  return NextResponse.json({ alreadySubmitted: false, ...result, improvement });
}
