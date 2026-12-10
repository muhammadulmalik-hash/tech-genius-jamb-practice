/**
 * Email verification at sign-up — SERVER ONLY.
 *
 * Sign-up creates the account unverified and sends a 6-digit code
 * to the email. The account cannot sign in until the code is
 * entered. Only the SHA-256 hash of the code is stored — the same
 * principle as session tokens, so a leaked database cannot verify
 * anyone's email.
 *
 * - One live code per student: issuing a new code deletes the old
 *   ones. A code expires after VERIFICATION_CODE_MINUTES.
 * - 5 wrong guesses kill the code: the student must request a new
 *   one. The count lives on the token row, so it survives a
 *   server restart.
 * - A fresh code cannot be requested within
 *   RESEND_COOLDOWN_SECONDS of the last one.
 * - Verifying is single-use: the token row is deleted on success.
 */

import { randomInt, createHash, timingSafeEqual } from "node:crypto";
import type { Transporter } from "nodemailer";
import { prisma } from "./prisma";
import { findUserByEmail } from "./auth";
import { sendSigninCodeEmail, sendVerificationCodeEmail } from "./authEmail";

/** A code is valid for 20 minutes. */
export const VERIFICATION_CODE_MINUTES = 20;
/** Wrong guesses before the code is dead. */
export const MAX_VERIFICATION_ATTEMPTS = 5;
/** Seconds between one code and the next. */
export const RESEND_COOLDOWN_SECONDS = 60;

/** A 6-digit code, never starting with 0. */
export function newVerificationCode(): string {
  return String(randomInt(100000, 1000000));
}

/** The hash stored in the database — never the code itself. */
export function hashVerificationCode(code: string): string {
  return createHash("sha256").update(code).digest("hex");
}

export type IssueCodeResult =
  | { ok: true; emailSent: boolean }
  | { ok: false; reason: "cooldown"; retryAfterSeconds: number };

/**
 * Issue a fresh code for a student: delete any old codes, store
 * the new one hashed, and email it. Returns emailSent false when
 * the mail setup is missing or the send fails — the account
 * stays, and the student can ask for a new code from the
 * verification page.
 *
 * The kind picks the email wording: "signup" for the code sent
 * at account creation, "signin" for the code sent after a
 * correct password at sign-in. Same code, same expiry, same
 * limits — only the wording differs.
 */
async function issueCode(
  userId: string,
  email: string,
  kind: "signup" | "signin",
  transporter?: Transporter,
  now = new Date(),
): Promise<IssueCodeResult> {
  if (!prisma) throw new Error("Account storage is not set up yet (DATABASE_URL is missing).");
  const latest = await prisma.verificationToken.findFirst({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });
  if (latest) {
    const ageSeconds = Math.floor((now.getTime() - latest.createdAt.getTime()) / 1000);
    if (ageSeconds < RESEND_COOLDOWN_SECONDS) {
      return {
        ok: false,
        reason: "cooldown",
        retryAfterSeconds: RESEND_COOLDOWN_SECONDS - ageSeconds,
      };
    }
  }
  await prisma.verificationToken.deleteMany({ where: { userId } });
  const code = newVerificationCode();
  await prisma.verificationToken.create({
    data: {
      userId,
      codeHash: hashVerificationCode(code),
      expiresAt: new Date(now.getTime() + VERIFICATION_CODE_MINUTES * 60 * 1000),
      // Set explicitly (rather than the database default) so the
      // resend cooldown is measured from the same clock.
      createdAt: now,
    },
  });
  let emailSent = false;
  try {
    const sendCodeEmail =
      kind === "signin" ? sendSigninCodeEmail : sendVerificationCodeEmail;
    const sent = await sendCodeEmail(email, code, VERIFICATION_CODE_MINUTES, transporter);
    emailSent = sent.sent;
  } catch (err) {
    console.error("verification: could not send code", err);
  }
  return { ok: true, emailSent };
}

/** Issue a fresh sign-up code — the code sent at account creation. */
export async function issueVerificationCode(
  userId: string,
  email: string,
  transporter?: Transporter,
  now = new Date(),
): Promise<IssueCodeResult> {
  return issueCode(userId, email, "signup", transporter, now);
}

/** Issue a fresh sign-in code — the code sent after a correct
 * password at sign-in. Same code, same expiry, same limits as
 * the sign-up code; only the email wording is for signing in. */
export async function issueSigninCode(
  userId: string,
  email: string,
  transporter?: Transporter,
  now = new Date(),
): Promise<IssueCodeResult> {
  return issueCode(userId, email, "signin", transporter, now);
}

export type VerifyCodeResult =
  | { ok: true; userId: string }
  | { ok: false; reason: "invalid" | "expired" | "locked" };

/**
 * The shared code check behind both verifyCode (sign-up) and
 * verifySigninCode (sign-in): find the account, find its live
 * code, and check the given code against the stored hash.
 * Wrong guesses are counted on the token; the 5th wrong guess
 * deletes it. An expired code is deleted when it is found. On
 * success the token is NOT deleted here — the caller deletes it
 * together with whatever else the success means (marking the
 * email verified, or opening a session), so the two writes stay
 * in one step.
 */
async function checkCode(
  user: { id: string },
  code: string,
  now: Date,
): Promise<
  | { ok: true; userId: string; tokenId: string }
  | { ok: false; reason: "invalid" | "expired" | "locked" }
> {
  if (!prisma) throw new Error("Account storage is not set up yet (DATABASE_URL is missing).");
  const token = await prisma.verificationToken.findFirst({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
  });
  if (!token) return { ok: false, reason: "invalid" };
  if (token.expiresAt.getTime() <= now.getTime()) {
    await prisma.verificationToken.delete({ where: { id: token.id } });
    return { ok: false, reason: "expired" };
  }
  if (token.attempts >= MAX_VERIFICATION_ATTEMPTS) {
    await prisma.verificationToken.delete({ where: { id: token.id } });
    return { ok: false, reason: "locked" };
  }
  const given = Buffer.from(hashVerificationCode(code), "hex");
  const expected = Buffer.from(token.codeHash, "hex");
  const matches = given.length === expected.length && timingSafeEqual(given, expected);
  if (!matches) {
    const attempts = token.attempts + 1;
    if (attempts >= MAX_VERIFICATION_ATTEMPTS) {
      await prisma.verificationToken.delete({ where: { id: token.id } });
      return { ok: false, reason: "locked" };
    }
    await prisma.verificationToken.update({
      where: { id: token.id },
      data: { attempts },
    });
    return { ok: false, reason: "invalid" };
  }
  return { ok: true, userId: user.id, tokenId: token.id };
}

/**
 * Check a code for an email. Success deletes the token and marks
 * the account verified — the code can never be used again.
 *
 * There is deliberately no shortcut for an already-verified
 * account: a code is the only thing that verifies, and a used
 * code is gone. Otherwise anyone who knows an email could sign
 * in as that account with any six digits.
 */
export async function verifyCode(
  email: string,
  code: string,
  now = new Date(),
): Promise<VerifyCodeResult> {
  if (!prisma) throw new Error("Account storage is not set up yet (DATABASE_URL is missing).");
  // The lookup goes through findUserByEmail: a dotted or "+"
  // variant of a Gmail address finds the canonical account, and
  // an account stored before Gmail normalisation is found via
  // the raw address and migrated to the normalised form.
  const user = await findUserByEmail(email);
  if (!user) return { ok: false, reason: "invalid" };
  const checked = await checkCode(user, code, now);
  if (!checked.ok) return checked;
  await prisma.$transaction([
    prisma.verificationToken.delete({ where: { id: checked.tokenId } }),
    prisma.user.update({ where: { id: user.id }, data: { emailVerified: true } }),
  ]);
  return { ok: true, userId: user.id };
}

/**
 * Check a sign-in code: the code sent after a correct password
 * at sign-in. Same rules as the sign-up code — 6 digits, 20
 * minutes, 5 wrong guesses kill it, single-use — but it does
 * NOT touch emailVerified: the account is already verified, and
 * the code only proves the signer holds the inbox.
 *
 * A Google-only account has no password, so it can never reach
 * the code step — but the check refuses it anyway, so a code
 * alone can never sign in as an account that has no password.
 */
export async function verifySigninCode(
  email: string,
  code: string,
  now = new Date(),
): Promise<VerifyCodeResult> {
  if (!prisma) throw new Error("Account storage is not set up yet (DATABASE_URL is missing).");
  const user = await findUserByEmail(email);
  if (!user || !user.passwordHash) return { ok: false, reason: "invalid" };
  const checked = await checkCode(user, code, now);
  if (!checked.ok) return checked;
  await prisma.verificationToken.delete({ where: { id: checked.tokenId } });
  return { ok: true, userId: user.id };
}

export type ResendResult =
  | { ok: true; sent: boolean }
  | { ok: false; reason: "cooldown"; retryAfterSeconds: number };

/**
 * Send a fresh code to an unverified account. For an unknown
 * email, or one already verified, nothing is sent — the caller
 * answers the same way either way, so the response never reveals
 * whether the email exists.
 */
export async function resendVerificationCode(
  email: string,
  transporter?: Transporter,
  now = new Date(),
): Promise<ResendResult> {
  if (!prisma) throw new Error("Account storage is not set up yet (DATABASE_URL is missing).");
  const user = await findUserByEmail(email);
  if (!user || user.emailVerified) return { ok: true, sent: false };
  // Send to the stored address (migrated to normalised form when
  // the fallback found a pre-fix account) — the same inbox either
  // way, but the canonical address is what the account holds now.
  const issued = await issueVerificationCode(user.id, user.email, transporter, now);
  if (!issued.ok) return issued;
  return { ok: true, sent: issued.emailSent };
}

/**
 * Send a fresh sign-in code to a VERIFIED account that signs in
 * with a password. For an unknown email, an unverified account,
 * or a Google-only account (no password), nothing is sent — the
 * caller answers the same way either way, so the response never
 * reveals whether the email exists or how the account signs in.
 */
export async function resendSigninCode(
  email: string,
  transporter?: Transporter,
  now = new Date(),
): Promise<ResendResult> {
  if (!prisma) throw new Error("Account storage is not set up yet (DATABASE_URL is missing).");
  const user = await findUserByEmail(email);
  if (!user || !user.emailVerified || !user.passwordHash) return { ok: true, sent: false };
  // Send to the stored address (migrated to normalised form when
  // the fallback found a pre-fix account) — the same inbox either
  // way, but the canonical address is what the account holds now.
  const issued = await issueSigninCode(user.id, user.email, transporter, now);
  if (!issued.ok) return issued;
  return { ok: true, sent: issued.emailSent };
}
