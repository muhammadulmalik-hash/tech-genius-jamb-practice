import { createHash, timingSafeEqual } from "node:crypto";
import { normaliseEmail } from "./auth";

/**
 * Hidden admin gate — SERVER ONLY.
 * The secret address segment is never stored in code: only its
 * SHA-256 hash is. Knowing/guessing the address is still not
 * enough — the signed-in account must also be an admin email.
 * ADMIN_EMAILS (comma-separated) overrides the owner defaults.
 */
const ADMIN_KEY_HASH =
  "0e6ae76d70f58d478a17688b2e64a345fca4182326f2eddea158256a7c3012db";
const DEFAULT_ADMIN_EMAILS = [
  "muhammadulmalik@gmail.com",
  "abdulmalikkabiru18@gmail.com",
];

export function verifyAdminKey(key: string, expectedHash = ADMIN_KEY_HASH): boolean {
  if (!key || key.length > 128) return false;
  const actual = createHash("sha256").update(key).digest();
  const expected = Buffer.from(expectedHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function adminEmails(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = env.ADMIN_EMAILS?.trim();
  const list = raw ? raw.split(",") : DEFAULT_ADMIN_EMAILS;
  return [...new Set(list.map((e) => normaliseEmail(e)).filter(Boolean))];
}

export function isAdminEmail(email: string | null | undefined, env?: NodeJS.ProcessEnv): boolean {
  if (!email) return false;
  return adminEmails(env).includes(normaliseEmail(email));
}

/** Where flag alerts go: first admin email. */
export function adminAlertEmail(env?: NodeJS.ProcessEnv): string {
  return adminEmails(env)[0];
}
