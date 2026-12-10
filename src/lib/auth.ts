/**
 * Email + password accounts — simple and robust, no third party.
 *
 * - Passwords are hashed with scrypt (Node's built-in crypto) and a
 *   random salt; the hash string carries the salt and parameters, so
 *   verification needs nothing else. Minimum 12 characters.
 * - A session is a random token kept only in the student's httpOnly
 *   cookie; only its SHA-256 hash is stored in the database, so a
 *   leaked database cannot be used to impersonate anyone.
 * - Sessions last 30 days. Signing out deletes the row.
 *
 * Server only: never import this module from a browser page.
 */

import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import type { User } from "@prisma/client";
import { cache } from "react";
import { cookies } from "next/headers";
import { prisma } from "./prisma";
import { withDbRetry } from "./dbRetry";

const scrypt = promisify(scryptCb);

/** Name of the session cookie. */
export const SESSION_COOKIE = "tg-jamb-session";
/** Sessions last 30 days — the same length as one subscription month. */
export const SESSION_DAYS = 30;
export const MIN_PASSWORD_LENGTH = 12;

/** Basic email shape check — the database uniqueness is the real guard. */
export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export function normaliseEmail(email: string): string {
  const cleaned = email.trim().toLowerCase();
  const at = cleaned.lastIndexOf("@");
  if (at === -1) return cleaned;
  const domain = cleaned.slice(at + 1);
  if (domain !== "gmail.com" && domain !== "googlemail.com") {
    // Outside Gmail, dots and "+" tags are significant — a dotted
    // Yahoo or Outlook address is a different mailbox. Leave the
    // local part exactly as typed.
    return cleaned;
  }
  // Gmail ignores dots in the local part and anything after a "+",
  // and googlemail.com is the same inbox as gmail.com. Without
  // this, kennedy@gmail.com, ke.n.nedy@gmail.com and
  // kennedy+1@gmail.com are three accounts for one inbox — and
  // each new account gets another 10 free answers before the
  // paywall, so one person can practise forever without paying.
  // Email verification does not stop it: every variant lands in
  // the same inbox, so each one verifies fine.
  const local = cleaned.slice(0, at);
  const bare = local.split("+")[0].replace(/\./g, "");
  return `${bare}@gmail.com`;
}

/**
 * Find an account by email, allowing for addresses stored before
 * Gmail normalisation existed.
 *
 * Accounts created before this fix may be stored with dots or a
 * "+" tag (e.g. john.doe@gmail.com). A sign-in with that address
 * now normalises to johndoe@gmail.com and would miss the stored
 * row, so when the normalised lookup finds nothing, the raw
 * trimmed/lowercased address is tried as well. When the fallback
 * finds the account, its stored email is updated to the
 * normalised form (lazy migration) so the next sign-in hits the
 * normalised path straight away.
 *
 * Existing duplicate accounts are NOT merged or deleted here: if
 * two accounts already exist for variants of one address, the
 * normalised lookup finds the canonical one first and the variant
 * account is left alone — merging touches subscriptions and
 * attempt history and needs a human decision. If the migration
 * update fails because another account already owns the
 * normalised address, the legacy account is returned as-is.
 */
export async function findUserByEmail(email: string): Promise<User | null> {
  if (!prisma) return null;
  const normalised = normaliseEmail(email);
  const user = await prisma.user.findUnique({ where: { email: normalised } });
  if (user) return user;
  const raw = email.trim().toLowerCase();
  if (raw === normalised) return null;
  const legacy = await prisma.user.findUnique({ where: { email: raw } });
  if (!legacy) return null;
  try {
    await prisma.user.update({
      where: { id: legacy.id },
      data: { email: normalised },
    });
    return { ...legacy, email: normalised };
  } catch {
    return legacy;
  }
}

/** Hash a password with scrypt + a random salt. Format: scrypt$salt$hash.
 * Node's scrypt defaults (N=16384, r=8, p=1) are used, so the hash
 * string carries only the salt — verification needs nothing else. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  return `scrypt$${salt.toString("hex")}$${derived.toString("hex")}`;
}

/** True only when the password matches the stored hash. A null
 * hash never matches — there is no password to check against. */
export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  if (!stored) return false;
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, saltHex, hashHex] = parts;
  const derived = (await scrypt(password, Buffer.from(saltHex, "hex"), 64)) as Buffer;
  const expected = Buffer.from(hashHex, "hex");
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

/** A random session token (hex) and the SHA-256 hash stored in the DB. */
export function newSessionToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  return { token, tokenHash };
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function sessionExpiry(): Date {
  return new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
}

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  course: string | null;
  jambSubjects: string[];
};

/**
 * The signed-in student, from the session cookie — or null when
 * there is no cookie, the session expired, or the database is not
 * set up. Server components and API routes use this; pages that
 * need an account redirect when it returns null.
 *
 * Cached per request: the header (layout) and the page both ask
 * for the signed-in student, and without this the homepage would
 * hit the database twice for the same session. The cache lives
 * only for one request, so a session ended on another device is
 * still rejected on the very next request — the single-session
 * rule is not weakened.
 */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  if (!prisma) return null;
  const db = prisma;
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await withDbRetry(() =>
    db.session.findUnique({
      where: { tokenHash: hashSessionToken(token) },
      include: { user: true },
    }),
  );
  if (!session || session.expiresAt <= new Date()) return null;
  return {
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
    course: session.user.course,
    jambSubjects: session.user.jambSubjects,
  };
});

/** Create a session row and set its cookie. Returns the user id.
 * One account holds at most one active session: signing in ends any
 * session the account already has, so the other device is logged out
 * and cannot keep using the account. A student who signs in on a
 * new device is signed out everywhere else at once. */
export async function createSession(userId: string): Promise<void> {
  if (!prisma) throw new Error("Account storage is not set up yet (DATABASE_URL is missing).");
  const { token, tokenHash } = newSessionToken();
  // End every session this account already has, then open the new
  // one, in a single transaction — the account is never left with
  // two sessions at once.
  await prisma.$transaction([
    prisma.session.deleteMany({ where: { userId } }),
    prisma.session.create({
      data: { userId, tokenHash, expiresAt: sessionExpiry() },
    }),
  ]);
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: sessionExpiry(),
  });
}

/** Delete the current session row and clear its cookie. */
export async function destroySession(): Promise<void> {
  if (!prisma) return;
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    await prisma.session.deleteMany({ where: { tokenHash: hashSessionToken(token) } });
  }
  store.delete(SESSION_COOKIE);
}
