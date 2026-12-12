import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { hasActiveSubscription } from "@/lib/subscription";
import { SUBJECTS } from "@/lib/jamb";
import {
  currentOrNextLeague,
  LEAGUE_CAPACITY,
  leagueDeadline,
  parseLeagueEntry,
} from "@/lib/league";
import { buildLeaguePaper, toLeagueClientQuestions } from "@/lib/league.server";

/**
 * POST /api/league/enter — start this Saturday's one attempt.
 *
 * Rules enforced here, server-side: signed in, subscribed
 * (the league is a subscriber rhythm; free students keep
 * their free mock starts), inside the Saturday entry window
 * (WAT), capacity cap, and ONE attempt — the unique
 * (userId, leagueId) row is the attempt, so re-entering
 * returns the same paper with the original deadline rather
 * than a fresh draw or fresh clock.
 */
const VALID_SUBJECTS = new Set(SUBJECTS.map((s) => s.slug));

export async function POST(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Account storage is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const body: unknown = await request.json().catch(() => null);
  const parsed = parseLeagueEntry(body, VALID_SUBJECTS);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const now = new Date();
  const window = currentOrNextLeague(now);
  if (window.phase !== "open") {
    return NextResponse.json(
      {
        error:
          window.phase === "upcoming"
            ? `The league opens Saturday 07:00 WAT (${window.leagueId}).`
            : "Entry for this Saturday's league has closed.",
        leagueId: window.leagueId,
        opensAt: window.opensAt.toISOString(),
      },
      { status: 409 },
    );
  }

  if (!(await hasActiveSubscription(user.id))) {
    return NextResponse.json(
      { error: "The Saturday League is for subscribers." },
      { status: 403 },
    );
  }

  const existing = await prisma.leagueEntry.findUnique({
    where: { userId_leagueId: { userId: user.id, leagueId: window.leagueId } },
  });
  if (existing?.submittedAt) {
    return NextResponse.json(
      { error: "You have already submitted this Saturday's league. One attempt each.", score: existing.score },
      { status: 409 },
    );
  }

  let entry = existing;
  if (!entry) {
    const entries = await prisma.leagueEntry.count({ where: { leagueId: window.leagueId } });
    if (entries >= LEAGUE_CAPACITY) {
      return NextResponse.json(
        { error: "This Saturday's league is full. Entry opens again next Saturday." },
        { status: 409 },
      );
    }
    entry = await prisma.leagueEntry.create({
      data: {
        userId: user.id,
        leagueId: window.leagueId,
        subjects: parsed.subjects,
        state: parsed.state,
        centre: parsed.centre,
        startedAt: now,
        deadline: leagueDeadline(now, window),
      },
    });
  }

  const paper = await buildLeaguePaper(window.leagueId, entry.subjects as typeof parsed.subjects);
  return NextResponse.json({
    leagueId: window.leagueId,
    deadline: entry.deadline.toISOString(),
    resumed: existing !== null,
    questions: toLeagueClientQuestions(paper, window.leagueId, user.id),
  });
}
