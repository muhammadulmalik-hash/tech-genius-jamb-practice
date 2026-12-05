/**
 * Forgot-password / reset — SERVER ONLY.
 *
 * A student who forgot their password asks for a reset link. The
 * answer is always the same — "If an account exists for that
 * email, a reset email was sent" — whether or not the email
 * exists, so the endpoint never reveals which emails have
 * accounts. A link is only sent for an existing, verified
 * account: an unverified account must finish verification first
 * (its owner can resend the code from the verification page).
 *
 * Only the SHA-256 hash of the reset token is stored — the link
 * itself goes to the email. A link expires after
 * RESET_TOKEN_MINUTES and is single-use: using it deletes it, and
 * a successful reset deletes ALL sessions for the account, so
 * every other device is signed out at once.
 *
 * To stop reset emails being used to flood someone's inbox, at
 * most one link is sent per account every
 * RESET_RESEND_COOLDOWN_MINUTES.
 */

import { randomBytes, createHash } from "node:crypto";
import type { Transporter } from "nodemailer";
import { prisma } from "./prisma";
import { findUserByEmail } from "./auth";
import { SITE_URL, sendPasswordResetEmail } from "./authEmail";

/** A reset link is valid for 1 hour. */
export const RESET_TOKEN_MINUTES = 60;
/** Minutes between one reset email and the next, per account. */
export const RESET_RESEND_COOLDOWN_MINUTES = 5;

/** A random reset token and the hash stored in the database. */
export function newResetToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  return { token, tokenHash };
}

/** The hash stored in the database — never the token itself. */
export function hashResetToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Ask for a reset link. Sends only when the account exists and
 * is verified, and only when no link was sent in the last few
 * minutes. Always succeeds from the caller's point of view — the
 * route answers the same way whether a link went out or not.
 */
export async function requestPasswordReset(
  email: string,
  transporter?: Transporter,
  now = new Date(),
): Promise<{ ok: true; sent: boolean }> {
  if (!prisma) throw new Error("Account storage is not set up yet (DATABASE_URL is missing).");
  // The lookup goes through findUserByEmail: a dotted or "+"
  // variant of a Gmail address finds the canonical account, and
  // an account stored before Gmail normalisation is found via
  // the raw address and migrated to the normalised form.
  const user = await findUserByEmail(email);
  if (!user || !user.emailVerified) return { ok: true, sent: false };
  const latest = await prisma.passwordReset.findFirst({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
  });
  if (
    latest &&
    now.getTime() - latest.createdAt.getTime() < RESET_RESEND_COOLDOWN_MINUTES * 60 * 1000
  ) {
    return { ok: true, sent: false };
  }
  await prisma.passwordReset.deleteMany({ where: { userId: user.id } });
  const { token, tokenHash } = newResetToken();
  await prisma.passwordReset.create({
    data: {
      userId: user.id,
      tokenHash,
      expiresAt: new Date(now.getTime() + RESET_TOKEN_MINUTES * 60 * 1000),
      // Set explicitly (rather than the database default) so the
      // resend cooldown is measured from the same clock.
      createdAt: now,
    },
  });
  let sent = false;
  try {
    // Send to the stored address (migrated to normalised form
    // when the fallback found a pre-fix account) — the same inbox
    // either way, but the canonical address is what the account
    // holds now.
    const result = await sendPasswordResetEmail(
      user.email,
      `${SITE_URL}/reset-password?token=${token}`,
      RESET_TOKEN_MINUTES,
      transporter,
    );
    sent = result.sent;
  } catch (err) {
    console.error("password reset: could not send reset email", err);
  }
  return { ok: true, sent };
}

export type ConsumeResetResult =
  | { ok: true; userId: string }
  | { ok: false; reason: "invalid" | "expired" };

/**
 * Use a reset link to set a new password hash. An expired link is
 * deleted when it is found. On success the password changes, the
 * link is deleted, and every session for the account is deleted —
 * the student signs in again with the new password.
 */
export async function consumePasswordReset(
  token: string,
  newPasswordHash: string,
  now = new Date(),
): Promise<ConsumeResetResult> {
  if (!prisma) throw new Error("Account storage is not set up yet (DATABASE_URL is missing).");
  const row = await prisma.passwordReset.findUnique({
    where: { tokenHash: hashResetToken(token) },
  });
  if (!row) return { ok: false, reason: "invalid" };
  if (row.expiresAt.getTime() <= now.getTime()) {
    await prisma.passwordReset.delete({ where: { id: row.id } });
    return { ok: false, reason: "expired" };
  }
  await prisma.$transaction([
    prisma.user.update({ where: { id: row.userId }, data: { passwordHash: newPasswordHash } }),
    prisma.passwordReset.delete({ where: { id: row.id } }),
    prisma.session.deleteMany({ where: { userId: row.userId } }),
  ]);
  return { ok: true, userId: row.userId };
}
