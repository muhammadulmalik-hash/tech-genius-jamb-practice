/**
 * Centre Partner Dashboard — basics only (Phase 2, strategy §2.18).
 *
 * A tutorial centre gets a partner account and sees its cohort:
 * who practised, activity aggregates, cohort weak topics. Centre
 * seats (₦2,000/student/3 months, min 10, dashboard only) are
 * bought by quantity through Paystack; a student joining
 * consumes one available seat and gains 90 days. Student
 * pricing ladder lives in ./pricing.
 *
 * Privacy boundary: the centre sees AGGREGATES. Per student: name,
 * session counts, last active, streak, latest projected mock
 * score. Cohort: totals and weak topics. Never a student's
 * answers, questions, email or password hash — the dashboard
 * shaping below is an allowlist, and the tests assert its keys.
 *
 * Joining: the centre shares a join code (students join their own
 * account to the cohort) or adds an existing student by email.
 * Joining consumes an available seat (90 days granted, stacking
 * onto active access); with no seat available the student still
 * joins the cohort view but gains no access. A member whose seat
 * is still running never consumes a second one.
 *
 * Authorisation is by Centre ownership (ownerId), checked on
 * every operation. User.role="centre" is a marker set at
 * creation, never the authorisation itself.
 *
 * Server only: never import from a browser page.
 */

import { createHash, randomBytes } from "node:crypto";
import { prisma } from "./prisma";
import { normaliseEmail } from "./auth";
import { CENTRE_SEAT_DAYS } from "./pricing";
import { loadProgressInputs, type ProgressInputs } from "./progressData";
import {
  summariseProgress,
  weakTopics,
  type AttemptLike,
  type WeakTopic,
} from "./progressSummary";

/** Join codes are short enough to read out in a classroom. */
export const JOIN_CODE_LENGTH = 8;
// No 0/O/1/I/L — codes get copied by hand and read aloud.
const JOIN_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function hashJoinCode(code: string): string {
  return createHash("sha256").update(code.trim().toUpperCase()).digest("hex");
}

export function newJoinCode(): string {
  const bytes = randomBytes(JOIN_CODE_LENGTH);
  return [...bytes].map((b) => JOIN_CODE_ALPHABET[b % JOIN_CODE_ALPHABET.length]).join("");
}

export type CentreResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      error:
        | "unavailable"
        | "not-owner"
        | "centre-not-found"
        | "student-not-found"
        | "invalid-name";
    };

export interface CreatedCentre {
  id: string;
  name: string;
  /** Plain join code; also stored so the dashboard can show it. */
  joinCode: string;
}

/** Create a centre owned by this account; marks the account role="centre". */
export async function createCentre(
  ownerId: string,
  name: string,
): Promise<CentreResult<CreatedCentre>> {
  if (!prisma) return { ok: false, error: "unavailable" };
  const trimmed = name.trim();
  if (trimmed.length < 2 || trimmed.length > 80) return { ok: false, error: "invalid-name" };
  const joinCode = newJoinCode();
  const centre = await prisma.centre.create({
    data: { ownerId, name: trimmed, joinCodeHash: hashJoinCode(joinCode), joinCode },
    select: { id: true, name: true },
  });
  await prisma.user.update({ where: { id: ownerId }, data: { role: "centre" } });
  return { ok: true, value: { id: centre.id, name: centre.name, joinCode } };
}

/** Centres this account owns (id + name only). */
export async function listOwnedCentres(
  ownerId: string,
): Promise<{ id: string; name: string; memberCount: number }[]> {
  if (!prisma) return [];
  const centres = await prisma.centre.findMany({
    where: { ownerId },
    select: {
      id: true,
      name: true,
      _count: { select: { members: { where: { removedAt: null } } } },
    },
    orderBy: { createdAt: "asc" },
  });
  return centres.map((c) => ({ id: c.id, name: c.name, memberCount: c._count.members }));
}

/** Rotate the join code (old code stops working immediately). Owner only. */
export async function rotateJoinCode(
  ownerId: string,
  centreId: string,
): Promise<CentreResult<{ joinCode: string }>> {
  if (!prisma) return { ok: false, error: "unavailable" };
  const joinCode = newJoinCode();
  const result = await prisma.centre.updateMany({
    where: { id: centreId, ownerId },
    data: { joinCodeHash: hashJoinCode(joinCode), joinCode },
  });
  if (result.count === 0) return { ok: false, error: "not-owner" };
  return { ok: true, value: { joinCode } };
}

export interface SeatConsumption {
  seatGranted: boolean;
  seatEndsAt: Date | null;
}

/**
 * Consume one available seat for a joining student: claim an
 * unassigned/expired seat atomically, grant 90 days stacking onto
 * any active subscription, and record the member's seat expiry.
 * No seat available (or seat already running) grants nothing new.
 */
export async function consumeCentreSeat(
  centreId: string,
  userId: string,
  now: Date = new Date(),
): Promise<SeatConsumption> {
  if (!prisma) return { seatGranted: false, seatEndsAt: null };
  const centre = await prisma.centre.findUnique({
    where: { id: centreId },
    select: { seatsLocked: true },
  });
  if (!centre || centre.seatsLocked) return { seatGranted: false, seatEndsAt: null };
  const member = await prisma.centreMember.findUnique({
    where: { centreId_userId: { centreId, userId } },
    select: { seatEndsAt: true },
  });
  if (member?.seatEndsAt && member.seatEndsAt > now) {
    return { seatGranted: true, seatEndsAt: member.seatEndsAt };
  }
  const candidates = await prisma.centreSeat.findMany({
    where: {
      centreId,
      OR: [{ assignedUserId: null }, { expiresAt: { lte: now } }],
    },
    select: { id: true },
    orderBy: { createdAt: "asc" },
    take: 20,
  });
  const seatExpiresAt = new Date(now.getTime() + CENTRE_SEAT_DAYS * 24 * 60 * 60 * 1000);
  for (const candidate of candidates) {
    const claimed = await prisma.centreSeat.updateMany({
      where: {
        id: candidate.id,
        OR: [{ assignedUserId: null }, { expiresAt: { lte: now } }],
      },
      data: { assignedUserId: userId, assignedAt: now, expiresAt: seatExpiresAt },
    });
    if (claimed.count === 0) continue;
    const latest = await prisma.subscription.findFirst({
      where: { userId },
      orderBy: { endsAt: "desc" },
    });
    const startsAt = latest && latest.endsAt > now ? latest.endsAt : now;
    const endsAt = new Date(startsAt.getTime() + CENTRE_SEAT_DAYS * 24 * 60 * 60 * 1000);
    await prisma.$transaction([
      prisma.subscription.create({ data: { userId, startsAt, endsAt } }),
      prisma.centreMember.updateMany({
        where: { centreId, userId },
        data: { seatEndsAt: endsAt },
      }),
    ]);
    return { seatGranted: true, seatEndsAt: endsAt };
  }
  return { seatGranted: false, seatEndsAt: null };
}

/** Seat counts for the dashboard: total bought, in use, available. */
export async function centreSeatCounts(
  centreId: string,
  now: Date = new Date(),
): Promise<{ total: number; used: number; available: number }> {
  if (!prisma) return { total: 0, used: 0, available: 0 };
  const seats = await prisma.centreSeat.findMany({
    where: { centreId },
    select: { assignedUserId: true, expiresAt: true },
  });
  const used = seats.filter((seat) => seat.assignedUserId && seat.expiresAt && seat.expiresAt > now).length;
  return { total: seats.length, used, available: seats.length - used };
}

/** Owner locks/unlocks seat claiming. Locked: joining students
 *  join the cohort but claim no seat until unlocked (they can
 *  re-enter the code after unlocking to claim). */
export async function setSeatsLocked(
  ownerId: string,
  centreId: string,
  locked: boolean,
): Promise<CentreResult<{ seatsLocked: boolean }>> {
  if (!prisma) return { ok: false, error: "unavailable" };
  const result = await prisma.centre.updateMany({
    where: { id: centreId, ownerId },
    data: { seatsLocked: locked },
  });
  if (result.count === 0) return { ok: false, error: "not-owner" };
  return { ok: true, value: { seatsLocked: locked } };
}

async function upsertMember(
  centreId: string,
  userId: string,
  joinedVia: "join-code" | "email",
): Promise<void> {
  if (!prisma) return;
  await prisma.centreMember.upsert({
    where: { centreId_userId: { centreId, userId } },
    create: { centreId, userId, joinedVia },
    // Re-joining after removal reactivates the same row.
    update: { removedAt: null, joinedVia },
  });
}

/** A student joins a cohort with the centre's join code. */
export async function joinCentreByCode(
  userId: string,
  code: string,
): Promise<
  CentreResult<{ centreId: string; centreName: string; seatGranted: boolean; seatEndsAt: Date | null }>
> {
  if (!prisma) return { ok: false, error: "unavailable" };
  if (!code.trim()) return { ok: false, error: "centre-not-found" };
  const centre = await prisma.centre.findUnique({
    where: { joinCodeHash: hashJoinCode(code) },
    select: { id: true, name: true, ownerId: true },
  });
  if (!centre) return { ok: false, error: "centre-not-found" };
  let seat: SeatConsumption = { seatGranted: false, seatEndsAt: null };
  if (centre.ownerId !== userId) {
    await upsertMember(centre.id, userId, "join-code");
    seat = await consumeCentreSeat(centre.id, userId);
  }
  return {
    ok: true,
    value: { centreId: centre.id, centreName: centre.name, seatGranted: seat.seatGranted, seatEndsAt: seat.seatEndsAt },
  };
}

/** Owner adds an existing student by email. Owner only. */
export async function addMemberByEmail(
  ownerId: string,
  centreId: string,
  email: string,
): Promise<CentreResult<{ studentName: string; seatGranted: boolean; seatEndsAt: Date | null }>> {
  if (!prisma) return { ok: false, error: "unavailable" };
  const centre = await prisma.centre.findFirst({
    where: { id: centreId, ownerId },
    select: { id: true },
  });
  if (!centre) return { ok: false, error: "not-owner" };
  const student = await prisma.user.findUnique({
    where: { email: normaliseEmail(email) },
    select: { id: true, name: true },
  });
  if (!student) return { ok: false, error: "student-not-found" };
  await upsertMember(centreId, student.id, "email");
  const seat = await consumeCentreSeat(centreId, student.id);
  return {
    ok: true,
    value: { studentName: student.name, seatGranted: seat.seatGranted, seatEndsAt: seat.seatEndsAt },
  };
}

/** Owner removes a student from the cohort view. Owner only. */
export async function removeMember(
  ownerId: string,
  centreId: string,
  studentId: string,
  now: Date = new Date(),
): Promise<CentreResult<{ removed: boolean }>> {
  if (!prisma) return { ok: false, error: "unavailable" };
  const centre = await prisma.centre.findFirst({
    where: { id: centreId, ownerId },
    select: { id: true },
  });
  if (!centre) return { ok: false, error: "not-owner" };
  const result = await prisma.centreMember.updateMany({
    where: { centreId, userId: studentId, removedAt: null },
    data: { removedAt: now },
  });
  if (result.count > 0) {
    // Revoking membership frees the seat for another student.
    // The student's already-granted access is NOT shortened —
    // their subscription expiry stays exactly as it was.
    await prisma.centreSeat.updateMany({
      where: { centreId, assignedUserId: studentId, expiresAt: { gt: now } },
      data: { assignedUserId: null, assignedAt: null, expiresAt: null },
    });
  }
  return { ok: true, value: { removed: result.count > 0 } };
}

export interface CohortMemberView {
  studentId: string;
  name: string;
  sessionsLast7Days: number;
  sessionsLast28Days: number;
  lastActiveAt: string | null;
  currentStreak: number;
  /** Latest mock scaled to /400, or null when no mock yet. */
  projectedLatest: number | null;
  projectedDelta: number | null;
  /** Centre-seat access expiry for this student, if a seat was claimed. */
  seatEndsAt: string | null;
  seatActive: boolean;
}

export interface CohortLeaderboardEntry {
  rank: number;
  studentId: string;
  name: string;
  /** Latest mock scaled to /400, or null when no mock yet. */
  projectedLatest: number | null;
  sessionsLast7Days: number;
  currentStreak: number;
}

/**
 * Rank the cohort for the centre leaderboard: highest latest
 * projected mock score first; students with no mock yet rank
 * below scored students. Ties break on sessions this week, then
 * streak, then name — aggregates only, same privacy allowlist
 * as the rest of the dashboard. Equal projected scores share a
 * rank (the next rank skips accordingly).
 */
export function rankCohortLeaderboard(
  members: CohortMemberView[],
): CohortLeaderboardEntry[] {
  const sorted = [...members].sort((a, b) => {
    if (a.projectedLatest === null && b.projectedLatest !== null) return 1;
    if (a.projectedLatest !== null && b.projectedLatest === null) return -1;
    if (a.projectedLatest !== null && b.projectedLatest !== null && a.projectedLatest !== b.projectedLatest) {
      return b.projectedLatest - a.projectedLatest;
    }
    return (
      b.sessionsLast7Days - a.sessionsLast7Days ||
      b.currentStreak - a.currentStreak ||
      a.name.localeCompare(b.name)
    );
  });
  let rank = 0;
  return sorted.map((m, i) => {
    if (i === 0 || m.projectedLatest === null || m.projectedLatest !== sorted[i - 1].projectedLatest) {
      rank = i + 1;
    }
    return {
      rank,
      studentId: m.studentId,
      name: m.name,
      projectedLatest: m.projectedLatest,
      sessionsLast7Days: m.sessionsLast7Days,
      currentStreak: m.currentStreak,
    };
  });
}

export interface CentreDashboard {
  centreId: string;
  centreName: string;
  /** Current join code for the owner to share; null for centres created before codes were stored. */
  joinCode: string | null;
  memberCount: number;
  /** Students with at least one session in the last 7 days. */
  activeLast7Days: number;
  totalSessionsLast7Days: number;
  cohortWeakTopics: WeakTopic[];
  members: CohortMemberView[];
  /** Cohort ranked by latest projected mock score (see rankCohortLeaderboard). */
  leaderboard: CohortLeaderboardEntry[];
  seats: { total: number; used: number; available: number };
  seatsLocked: boolean;
}

/**
 * Pure cohort shaping — the privacy allowlist. Inputs may carry
 * answers/questions; outputs carry aggregates only.
 */
export function shapeCohortDashboard(
  centre: { id: string; name: string; joinCode?: string | null; seatsLocked?: boolean },
  members: { id: string; name: string; seatEndsAt?: Date | null }[],
  inputsByUser: Map<string, ProgressInputs>,
  now: Date,
  seats: { total: number; used: number; available: number } = { total: 0, used: 0, available: 0 },
): CentreDashboard {
  const memberViews: CohortMemberView[] = [];
  const allAttempts: AttemptLike[] = [];
  for (const member of members) {
    const inputs = inputsByUser.get(member.id) ?? { attempts: [], extraSessions: [] };
    allAttempts.push(...inputs.attempts);
    const summary = summariseProgress(inputs.attempts, now, inputs.extraSessions);
    memberViews.push({
      studentId: member.id,
      name: member.name,
      sessionsLast7Days: summary.sessionsLast7Days,
      sessionsLast28Days: summary.sessionsLast28Days,
      lastActiveAt: summary.lastActiveAt,
      currentStreak: summary.streak.current,
      projectedLatest: summary.projected?.latest ?? null,
      projectedDelta: summary.projected?.delta ?? null,
      seatEndsAt: member.seatEndsAt ? member.seatEndsAt.toISOString() : null,
      seatActive: Boolean(member.seatEndsAt && member.seatEndsAt > now),
    });
  }
  memberViews.sort(
    (a, b) => b.sessionsLast7Days - a.sessionsLast7Days || a.name.localeCompare(b.name),
  );
  return {
    centreId: centre.id,
    centreName: centre.name,
    joinCode: centre.joinCode ?? null,
    memberCount: members.length,
    activeLast7Days: memberViews.filter((m) => m.sessionsLast7Days > 0).length,
    totalSessionsLast7Days: memberViews.reduce((sum, m) => sum + m.sessionsLast7Days, 0),
    cohortWeakTopics: weakTopics(allAttempts, 5),
    members: memberViews,
    leaderboard: rankCohortLeaderboard(memberViews),
    seats,
    seatsLocked: Boolean(centre.seatsLocked),
  };
}

/** Dashboard for the owner only; anyone else gets not-owner. */
export async function getCentreDashboard(
  ownerId: string,
  centreId: string,
  now: Date = new Date(),
): Promise<CentreResult<CentreDashboard>> {
  if (!prisma) return { ok: false, error: "unavailable" };
  const centre = await prisma.centre.findFirst({
    where: { id: centreId, ownerId },
    select: { id: true, name: true, joinCode: true, seatsLocked: true },
  });
  if (!centre) return { ok: false, error: "not-owner" };
  const memberships = await prisma.centreMember.findMany({
    where: { centreId, removedAt: null },
    select: { seatEndsAt: true, user: { select: { id: true, name: true } } },
    orderBy: { createdAt: "asc" },
  });
  const members = memberships.map((m) => ({ ...m.user, seatEndsAt: m.seatEndsAt }));
  const inputs = await loadProgressInputs(members.map((m) => m.id));
  const seats = await centreSeatCounts(centreId, now);
  return { ok: true, value: shapeCohortDashboard(centre, members, inputs, now, seats) };
}
