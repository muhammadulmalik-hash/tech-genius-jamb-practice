import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import {
  currentOrNextLeague,
  leagueDisplayName,
  leagueWindowById,
  NIGERIAN_STATES,
} from "@/lib/league";

/**
 * GET /api/league/leaderboard?leagueId=&board=raw|improvement
 *     &state=Lagos | &centre=Elite%20Pen
 *
 * Top 50 submitted entries. Raw score and improvement are
 * separate boards (a 180→230 student can top improvement).
 * State/centre boards filter by the entry fields. Display
 * names are first names only — no emails, ever. No cash:
 * the prize is the standing (champion cards are a later
 * marketing surface).
 */
export async function GET(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Account storage is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const url = new URL(request.url);
  const leagueId = url.searchParams.get("leagueId") ?? currentOrNextLeague().leagueId;
  if (!leagueWindowById(leagueId)) {
    return NextResponse.json({ error: "Unknown league." }, { status: 400 });
  }
  const board = url.searchParams.get("board") === "improvement" ? "improvement" : "raw";
  const state = url.searchParams.get("state");
  const centre = url.searchParams.get("centre");
  if (state && !(NIGERIAN_STATES as readonly string[]).includes(state)) {
    return NextResponse.json({ error: "Unknown state." }, { status: 400 });
  }

  const rows = await prisma.leagueEntry.findMany({
    where: {
      leagueId,
      submittedAt: { not: null },
      ...(board === "improvement" ? { improvement: { not: null } } : {}),
      ...(state ? { state } : {}),
      ...(centre ? { centre } : {}),
    },
    orderBy:
      board === "improvement"
        ? [{ improvement: "desc" }, { score: "desc" }, { submittedAt: "asc" }]
        : [{ score: "desc" }, { submittedAt: "asc" }],
    take: 50,
    include: { user: { select: { name: true } } },
  });

  return NextResponse.json({
    leagueId,
    board,
    state,
    centre,
    rows: rows.map((row, i) => ({
      rank: i + 1,
      name: leagueDisplayName(row.user.name),
      score: row.score,
      improvement: row.improvement,
      state: row.state,
      centre: row.centre,
      isYou: row.userId === user.id,
    })),
  });
}
