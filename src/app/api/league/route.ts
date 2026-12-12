import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { hasActiveSubscription } from "@/lib/subscription";
import { currentOrNextLeague, LEAGUE_CAPACITY } from "@/lib/league";

/**
 * GET /api/league — this Saturday's league: window, phase,
 * entries so far vs capacity, and the student's own entry
 * (so the page can show "you are in / your score").
 */
export async function GET() {
  if (!prisma) return NextResponse.json({ error: "Account storage is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const window = currentOrNextLeague();
  const [entries, mine, subscribed] = await Promise.all([
    prisma.leagueEntry.count({ where: { leagueId: window.leagueId } }),
    prisma.leagueEntry.findUnique({
      where: { userId_leagueId: { userId: user.id, leagueId: window.leagueId } },
    }),
    hasActiveSubscription(user.id),
  ]);

  return NextResponse.json({
    leagueId: window.leagueId,
    phase: window.phase,
    opensAt: window.opensAt.toISOString(),
    lastEntryAt: window.lastEntryAt.toISOString(),
    closesAt: window.closesAt.toISOString(),
    entries,
    capacity: LEAGUE_CAPACITY,
    subscribed,
    myEntry: mine
      ? {
          subjects: mine.subjects,
          state: mine.state,
          centre: mine.centre,
          deadline: mine.deadline.toISOString(),
          submitted: mine.submittedAt !== null,
          score: mine.score,
          improvement: mine.improvement,
        }
      : null,
  });
}
