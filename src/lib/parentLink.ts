/**
 * Parent Progress Link (Phase 2, competitor strategy §2.20).
 *
 * The student creates a read-only link and shares it (WhatsApp-
 * friendly, no parent account). The parent sees aggregates only —
 * sessions, streak, projected-score movement, weak topics, exam
 * countdown — never answers, never chat. The student can revoke
 * at any time; links also expire after PARENT_LINK_DAYS.
 *
 * Security shape, same as sessions/password resets elsewhere in
 * this codebase: the token is 32 random bytes, only its SHA-256
 * hash is stored, and the plain token is returned exactly once,
 * at creation. A revoked, expired or unknown token all resolve
 * to null — the parent page cannot tell them apart, so probing
 * learns nothing.
 *
 * Gift extension is token-scoped: a guest parent pays through
 * Paystack without an account, and the verified payment is
 * applied only to the student who issued this link. Pricing is
 * the server-side ₦3,000/month in ./pricing.
 *
 * Server only: never import from a browser page.
 */

import { createHash, randomBytes } from "node:crypto";
import { prisma } from "./prisma";
import { getCountdown } from "./countdown";
import { loadProgressInputs } from "./progressData";
import { summariseProgress, type ProgressSummary } from "./progressSummary";

/** Parent links live 90 days unless revoked sooner. */
export const PARENT_LINK_DAYS = 90;
/** At most this many live links per student (e.g. mum + dad + guardian). */
export const MAX_LIVE_PARENT_LINKS = 3;

export function hashParentToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export interface ParentLinkRow {
  id: string;
  label: string | null;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}

/** Pure usability check: live = not revoked and not expired. */
export function isParentLinkUsable(
  row: { expiresAt: Date; revokedAt: Date | null },
  now: Date,
): boolean {
  return row.revokedAt === null && row.expiresAt.getTime() > now.getTime();
}

export type CreateParentLinkResult =
  | { ok: true; id: string; token: string; expiresAt: Date }
  | { ok: false; error: "unavailable" | "too-many-links" };

/**
 * Create a link for a student. The plain token comes back once —
 * the caller shows the full URL to the student and never stores it.
 */
export async function createParentLink(
  userId: string,
  label?: string,
  now: Date = new Date(),
): Promise<CreateParentLinkResult> {
  if (!prisma) return { ok: false, error: "unavailable" };
  const live = await prisma.parentLink.count({
    where: { userId, revokedAt: null, expiresAt: { gt: now } },
  });
  if (live >= MAX_LIVE_PARENT_LINKS) return { ok: false, error: "too-many-links" };
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(now.getTime() + PARENT_LINK_DAYS * 86_400_000);
  const row = await prisma.parentLink.create({
    data: {
      userId,
      tokenHash: hashParentToken(token),
      label: label?.trim() ? label.trim().slice(0, 60) : null,
      expiresAt,
    },
    select: { id: true },
  });
  return { ok: true, id: row.id, token, expiresAt };
}

/** The student's links, newest first. Hashes never leave the server. */
export async function listParentLinks(userId: string): Promise<ParentLinkRow[]> {
  if (!prisma) return [];
  return prisma.parentLink.findMany({
    where: { userId },
    select: { id: true, label: true, expiresAt: true, revokedAt: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * Revoke one of the student's own links. Scoped by userId, so a
 * student can never revoke somebody else's link by guessing an id.
 * Returns true only when a live link was actually revoked.
 */
export async function revokeParentLink(
  userId: string,
  linkId: string,
  now: Date = new Date(),
): Promise<boolean> {
  if (!prisma) return false;
  const result = await prisma.parentLink.updateMany({
    where: { id: linkId, userId, revokedAt: null },
    data: { revokedAt: now },
  });
  return result.count > 0;
}

export interface ParentView {
  studentFirstName: string;
  summary: ProgressSummary;
  countdown: { daysToUtme: number; headline: string };
  /** Guest gift checkout scoped to this parent token. */
  giftHref: string;
  linkExpiresAt: string;
}

/**
 * Resolve a parent token to the read-only view, or null for an
 * unknown / revoked / expired token (indistinguishable on purpose).
 * Only the student's first name is shown — no email, no answers.
 */
export async function resolveParentView(
  token: string,
  now: Date = new Date(),
): Promise<ParentView | null> {
  if (!prisma || !/^[0-9a-f]{64}$/.test(token)) return null;
  const link = await prisma.parentLink.findUnique({
    where: { tokenHash: hashParentToken(token) },
    select: {
      userId: true,
      expiresAt: true,
      revokedAt: true,
      user: { select: { name: true } },
    },
  });
  if (!link || !isParentLinkUsable(link, now)) return null;
  const inputs = (await loadProgressInputs([link.userId])).get(link.userId);
  const countdown = getCountdown(now);
  return {
    studentFirstName: link.user.name.trim().split(/\s+/)[0] ?? "",
    summary: summariseProgress(inputs?.attempts ?? [], now, inputs?.extraSessions ?? []),
    countdown: { daysToUtme: countdown.daysToUtme, headline: countdown.headline },
    giftHref: `/parent/${token}/gift`,
    linkExpiresAt: link.expiresAt.toISOString(),
  };
}

export interface ParentGiftBeneficiary {
  userId: string;
  studentFirstName: string;
  studentName: string;
  studentEmail: string;
}

/**
 * Resolve a parent token to the ONE student a guest gift payment
 * may be applied to. Unknown/revoked/expired/malformed tokens all
 * return null. The student's email stays server-side (receipts);
 * pages show only the first name.
 */
export async function resolveParentGiftBeneficiary(
  token: string,
  now: Date = new Date(),
): Promise<ParentGiftBeneficiary | null> {
  if (!prisma || !/^[0-9a-f]{64}$/.test(token)) return null;
  const link = await prisma.parentLink.findUnique({
    where: { tokenHash: hashParentToken(token) },
    select: {
      userId: true,
      expiresAt: true,
      revokedAt: true,
      user: { select: { name: true, email: true } },
    },
  });
  if (!link || !isParentLinkUsable(link, now)) return null;
  return {
    userId: link.userId,
    studentFirstName: link.user.name.trim().split(/\s+/)[0] ?? "",
    studentName: link.user.name,
    studentEmail: link.user.email,
  };
}
