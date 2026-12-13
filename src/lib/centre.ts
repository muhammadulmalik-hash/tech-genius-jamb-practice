/**
 * Centre Partner Dashboard — basics only (Phase 2, strategy §2.18).
 *
 * A tutorial centre gets a partner account and sees its cohort:
 * who practised, activity aggregates, cohort weak topics. That is
 * all this slice builds. Deliberately NOT here: seat pricing,
 * bulk purchase, payments, commission — those are owner/pricing
 * decisions, and student pricing ladder lives in ./pricing.
 *
 * Privacy boundary: the centre sees AGGREGATES. Per student: name,
 * session counts, last active, streak, latest projected mock
 * score. Cohort: totals and weak topics. Never a student's
 * answers, questions, email or password hash — the dashboard
 * shaping below is an allowlist, and the tests assert its keys.
 *
 * Joining: the centre shares a join code (students join their own
 * account to the cohort) or adds an existing student by email.
 * Membership never changes the student's account or subscription;
 * leaving/removal only ends the centre's aggregate view.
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
): Promise<CentreResult<{ centreId: string; centreName: string }>> {
  if (!prisma) return { ok: false, error: "unavailable" };
  if (!code.trim()) return { ok: false, error: "centre-not-found" };
  const centre = await prisma.centre.findUnique({
    where: { joinCodeHash: hashJoinCode(code) },
    select: { id: true, name: true, ownerId: true },
  });
  if (!centre) return { ok: false, error: "centre-not-found" };
  if (centre.ownerId !== userId) await upsertMember(centre.id, userId, "join-code");
  return { ok: true, value: { centreId: centre.id, centreName: centre.name } };
}

/** Owner adds an existing student by email. Owner only. */
export async function addMemberByEmail(
  ownerId: string,
  centreId: string,
  email: string,
): Promise<CentreResult<{ studentName: string }>> {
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
  return { ok: true, value: { studentName: student.name } };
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
}

/**
 * Pure cohort shaping — the privacy allowlist. Inputs may carry
 * answers/questions; outputs carry aggregates only.
 */
export function shapeCohortDashboard(
  centre: { id: string; name: string; joinCode?: string | null },
  members: { id: string; name: string }[],
  inputsByUser: Map<string, ProgressInputs>,
  now: Date,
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
    select: { id: true, name: true, joinCode: true },
  });
  if (!centre) return { ok: false, error: "not-owner" };
  const memberships = await prisma.centreMember.findMany({
    where: { centreId, removedAt: null },
    select: { user: { select: { id: true, name: true } } },
    orderBy: { createdAt: "asc" },
  });
  const members = memberships.map((m) => m.user);
  const inputs = await loadProgressInputs(members.map((m) => m.id));
  return { ok: true, value: shapeCohortDashboard(centre, members, inputs, now) };
}
