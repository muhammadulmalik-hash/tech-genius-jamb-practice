/**
 * Sign in with Google — SERVER ONLY.
 *
 * Plain OAuth 2.0 authorization-code flow against Google's
 * endpoints (no extra library): the student taps "Continue with
 * Google", picks a Google account, Google sends them back with a
 * code, and this code exchanges it for the student's Google
 * identity. Identity only — the only scope is "openid email
 * profile", so no Google access or refresh token is stored and
 * nothing of the student's Google account is read beyond who
 * they are.
 *
 * - The `state` value is a random token kept in a short-lived
 *   httpOnly cookie and compared (timing-safe) on the callback,
 *   so a link that starts the flow on another site cannot finish
 *   it here. prompt=select_account makes Google always offer the
 *   account picker, because a student may have more than one
 *   Google account.
 * - Google's email_verified must be true, or the sign-in is
 *   refused — an unverified Google email proves nothing.
 * - One student, one account: the Google account is found by
 *   googleId, or linked to the account with the same email when
 *   one already exists (a password account that signs in with
 *   Google keeps its password too). Only when no account has
 *   that email is a new one created — verified at once, with no
 *   password. The session is created by the route through the
 *   same createSession as password sign-in, so the single-session
 *   rule applies identically.
 * - Until GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set,
 *   isGoogleConfigured is false: the button is hidden and both
 *   routes refuse, so a missing setup never crashes a sign-in.
 */

import { randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "./prisma";
import { SITE_URL } from "./authEmail";

/** Google's authorization page. */
export const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
/** Google's code-for-token endpoint. */
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
/** Google's identity endpoint (OpenID Connect userinfo). */
export const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";

/** The random state token lives this long in its cookie. */
export const GOOGLE_STATE_MINUTES = 10;
/** Name of the cookie holding the state token. */
export const GOOGLE_STATE_COOKIE = "tg-jamb-google-state";
/** Name of the cookie holding the return path after sign-in. */
export const GOOGLE_NEXT_COOKIE = "tg-jamb-google-next";

/** The exact redirect URI registered with Google. */
export function googleCallbackUrl(): string {
  return `${SITE_URL}/api/auth/google/callback`;
}

/** True only when both Google OAuth credentials are set. */
export function isGoogleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

/** A fresh random state token (hex). */
export function newGoogleState(): string {
  return randomBytes(32).toString("hex");
}

/**
 * The Google sign-in URL for this state. prompt=select_account
 * always shows the account picker. Throws when Google is not
 * configured — the route checks first, so this never runs live
 * without credentials.
 */
export function buildGoogleAuthUrl(state: string): string {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) throw new Error("Google sign-in is not set up yet (GOOGLE_CLIENT_ID is missing).");
  const url = new URL(GOOGLE_AUTH_URL);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", googleCallbackUrl());
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("prompt", "select_account");
  return url.toString();
}

/** Timing-safe comparison of two state values — false when they
 * differ in length, so no length leak either. */
export function statesMatch(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, "utf8");
  const bBuf = Buffer.from(b, "utf8");
  if (aBuf.length !== bBuf.length) return false;
  return timingSafeEqual(aBuf, bBuf);
}

/**
 * A return path is safe only when it stays on this site: it must
 * start with one slash (never two, and never a backslash, so it
 * cannot be read as another site). The sign-in form's `next`
 * travels through here on its way into the cookie.
 */
export function isSafeNextPath(path: unknown): path is string {
  if (typeof path !== "string" || !path.startsWith("/")) return false;
  if (path.startsWith("//") || path.includes("\\")) return false;
  return true;
}

export type GoogleProfile = {
  /** Google's stable account id ("sub"). */
  sub: string;
  email: string;
  emailVerified: boolean;
  /** May be empty — the caller falls back to the email's local part. */
  name: string;
};

type FetchFn = typeof fetch;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Exchange the authorization code for an access token. The
 * token is used once, immediately, to fetch the profile — it is
 * never stored. */
export async function exchangeGoogleCode(
  code: string,
  fetchFn: FetchFn = fetch,
): Promise<{ ok: true; accessToken: string } | { ok: false; reason: "exchange" }> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return { ok: false, reason: "exchange" };
  let res: Response;
  try {
    res = await fetchFn(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: googleCallbackUrl(),
        grant_type: "authorization_code",
      }),
    });
  } catch {
    return { ok: false, reason: "exchange" };
  }
  if (!res.ok) return { ok: false, reason: "exchange" };
  const data: unknown = await res.json().catch(() => null);
  if (!isRecord(data) || typeof data.access_token !== "string" || !data.access_token) {
    return { ok: false, reason: "exchange" };
  }
  return { ok: true, accessToken: data.access_token };
}

/** Fetch who the access token belongs to. Only the shape is
 * trusted: a response without a Google id or an email is refused. */
export async function fetchGoogleUserinfo(
  accessToken: string,
  fetchFn: FetchFn = fetch,
): Promise<
  | { ok: true; profile: GoogleProfile }
  | { ok: false; reason: "userinfo" }
> {
  let res: Response;
  try {
    res = await fetchFn(GOOGLE_USERINFO_URL, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  } catch {
    return { ok: false, reason: "userinfo" };
  }
  if (!res.ok) return { ok: false, reason: "userinfo" };
  const data: unknown = await res.json().catch(() => null);
  if (!isRecord(data) || typeof data.sub !== "string" || !data.sub) {
    return { ok: false, reason: "userinfo" };
  }
  if (typeof data.email !== "string" || !data.email) {
    return { ok: false, reason: "userinfo" };
  }
  return {
    ok: true,
    profile: {
      sub: data.sub,
      email: data.email.trim().toLowerCase(),
      emailVerified: data.email_verified === true,
      name: typeof data.name === "string" ? data.name.trim() : "",
    },
  };
}

export type GoogleAccountResult = {
  userId: string;
  /** True only when no account had this email before. */
  isNew: boolean;
  /** True when the student already needs to pick a course. */
  needsOnboarding: boolean;
};

/**
 * Find or create the student for a verified Google profile.
 * The profile's email must already be verified by Google — the
 * caller checks emailVerified before calling this.
 *
 * - By googleId: the student signed in with Google before.
 * - By email: a password account with this email links the
 *   Google id to itself (and becomes verified, because Google
 *   has just proved the email) — never a second account.
 * - Otherwise a new account is created: verified at once, no
 *   password, name from Google (or the email's local part when
 *   Google sent no name).
 */
export async function resolveGoogleAccount(profile: GoogleProfile): Promise<GoogleAccountResult> {
  if (!prisma) throw new Error("Account storage is not set up yet (DATABASE_URL is missing).");
  const byGoogleId = await prisma.user.findFirst({ where: { googleId: profile.sub } });
  if (byGoogleId) {
    return { userId: byGoogleId.id, isNew: false, needsOnboarding: !byGoogleId.course };
  }
  const byEmail = await prisma.user.findUnique({ where: { email: profile.email } });
  if (byEmail) {
    const linked = await prisma.user.update({
      where: { id: byEmail.id },
      data: { googleId: profile.sub, emailVerified: true },
    });
    return { userId: linked.id, isNew: false, needsOnboarding: !linked.course };
  }
  const name = profile.name || profile.email.split("@")[0] || "Student";
  const created = await prisma.user.create({
    data: {
      name,
      email: profile.email,
      passwordHash: null,
      googleId: profile.sub,
      emailVerified: true,
    },
  });
  return { userId: created.id, isNew: true, needsOnboarding: true };
}
