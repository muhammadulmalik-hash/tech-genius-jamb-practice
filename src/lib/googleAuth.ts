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
 *
 * NATIVE APP (Android, Capacitor) — the same Google sign-in, but
 * the system browser cannot share the WebView's state cookie, so
 * the web flow's cookie check cannot work there. Instead the app
 * runs a PKCE flow (see the app-* routes):
 * - app-start stores the app's state + S256 code challenge in
 *   GoogleAppAuthFlow (10 minutes) and returns Google's URL.
 * - app-callback only redirects the browser to the app's deep
 *   link (com.techgenius.jambpractice://auth/google) with the
 *   code + state — it exchanges nothing and creates no session.
 * - app-exchange checks the state, verifies the code_verifier
 *   against the stored challenge, deletes the flow (single-use),
 *   exchanges the code, and returns a one-time handoff token
 *   (only its hash is stored, 5 minutes).
 * - app-finish consumes that token, creates the session exactly
 *   as the web callback does, and redirects into the app.
 * The verifier is never in the authorization URL — only its
 * challenge — and the code is exchanged only with the matching
 * verifier. The web flow is untouched.
 */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  attributionFillBlanks,
  EMPTY_ATTRIBUTION,
  toAttributionFields,
  type Attribution,
} from "./attribution";
import { findUserByEmail, normaliseEmail } from "./auth";
import { prisma } from "./prisma";
import { SITE_URL } from "./authEmail";
import { syncContactToResend } from "./resendAudience";

/** Google's authorization page. */
export const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
/** Google's code-for-token endpoint. */
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
/** Google's identity endpoint (OpenID Connect userinfo). */
export const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";

/** The random state token lives this long in its cookie. */
export const GOOGLE_STATE_MINUTES = 10;
/** A pending native-app flow lives this long in the database. */
export const GOOGLE_APP_FLOW_MINUTES = 10;
/** A handoff token lives this long in the database. */
export const GOOGLE_HANDOFF_MINUTES = 5;
/** The Android app's deep-link scheme (see app-callback). */
export const GOOGLE_APP_SCHEME = "com.techgenius.jambpractice";
/** Name of the cookie holding the state token. */
export const GOOGLE_STATE_COOKIE = "tg-jamb-google-state";
/** Name of the cookie holding the return path after sign-in. */
export const GOOGLE_NEXT_COOKIE = "tg-jamb-google-next";

/** The exact redirect URI registered with Google. */
export function googleCallbackUrl(): string {
  return `${SITE_URL}/api/auth/google/callback`;
}

/** The redirect URI for the native app's PKCE flow: Google sends
 * the code here, and this route only forwards it to the app's
 * deep link. Registered with Google alongside the web callback. */
export function googleAppCallbackUrl(): string {
  return `${SITE_URL}/api/auth/google/app-callback`;
}

/** The deep link the app listens for, e.g.
 * com.techgenius.jambpractice://auth/google?code=...&state=...
 * (or ?error=...&state=... when Google refused). */
export function googleAppAuthDeepLink(params: {
  code?: string;
  state?: string;
  error?: string;
}): string {
  const query = new URLSearchParams();
  if (params.code) query.set("code", params.code);
  if (params.error) query.set("error", params.error);
  if (params.state) query.set("state", params.state);
  return `${GOOGLE_APP_SCHEME}://auth/google?${query.toString()}`;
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
 *
 * The native app passes its PKCE challenge (codeChallenge) and
 * the app-callback redirect URI; the verifier itself is never
 * in this URL. With no options the web flow is exactly as before.
 */
export function buildGoogleAuthUrl(
  state: string,
  options?: { codeChallenge?: string; redirectUri?: string },
): string {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) throw new Error("Google sign-in is not set up yet (GOOGLE_CLIENT_ID is missing).");
  const url = new URL(GOOGLE_AUTH_URL);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", options?.redirectUri ?? googleCallbackUrl());
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("prompt", "select_account");
  if (options?.codeChallenge) {
    url.searchParams.set("code_challenge", options.codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");
  }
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
 * never stored.
 *
 * The native app passes its code_verifier and the app-callback
 * redirect URI: Google requires the token-exchange redirect_uri
 * to match the authorization request's, and the code to be
 * exchanged with the verifier that matches the challenge. */
export async function exchangeGoogleCode(
  code: string,
  fetchFn: FetchFn = fetch,
  options?: { codeVerifier?: string; redirectUri?: string },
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
        redirect_uri: options?.redirectUri ?? googleCallbackUrl(),
        grant_type: "authorization_code",
        ...(options?.codeVerifier ? { code_verifier: options.codeVerifier } : {}),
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
 *   has just proved the email) — never a second account. The
 *   lookup goes through findUserByEmail, so a dotted or "+"
 *   Gmail address finds the canonical account: Google returns
 *   the account's literal email (firstname.lastname@gmail.com),
 *   and without normalising it a second account would be
 *   created beside the password one — one inbox, two accounts,
 *   two free trials. A Google-created account stored before
 *   this fix with a dotted address is found by the raw email
 *   and migrated to the normalised form.
 * - Otherwise a new account is created: verified at once, no
 *   password, name from Google (or the email's local part when
 *   Google sent no name), stored under the normalised email.
 *   `attribution` (the tg_attribution cookie, read by the caller)
 *   is stored on a new account, and fills the blanks when Google
 *   is linked to an existing one — first touch wins, never
 *   overwritten. The native-app exchange passes none: the app has
 *   no browser landing to attribute.
 */
export async function resolveGoogleAccount(
  profile: GoogleProfile,
  attribution: Attribution = EMPTY_ATTRIBUTION,
): Promise<GoogleAccountResult> {
  if (!prisma) throw new Error("Account storage is not set up yet (DATABASE_URL is missing).");
  const byGoogleId = await prisma.user.findFirst({ where: { googleId: profile.sub } });
  if (byGoogleId) {
    return { userId: byGoogleId.id, isNew: false, needsOnboarding: !byGoogleId.course };
  }
  const byEmail = await findUserByEmail(profile.email);
  if (byEmail) {
    const fill = attributionFillBlanks(
      { source: byEmail.utmSource, medium: byEmail.utmMedium, campaign: byEmail.utmCampaign },
      attribution,
    );
    const linked = await prisma.user.update({
      where: { id: byEmail.id },
      data: { googleId: profile.sub, emailVerified: true, ...(fill ?? {}) },
    });
    // Google has just verified this email: join the Resend
    // audience (best-effort, never blocks sign-in).
    await syncContactToResend({ email: linked.email, name: linked.name });
    return { userId: linked.id, isNew: false, needsOnboarding: !linked.course };
  }
  const email = normaliseEmail(profile.email);
  const name = profile.name || email.split("@")[0] || "Student";
  const created = await prisma.user.create({
    data: {
      name,
      email,
      passwordHash: null,
      googleId: profile.sub,
      emailVerified: true,
      ...toAttributionFields(attribution),
    },
  });
  await syncContactToResend({ email: created.email, name: created.name });
  return { userId: created.id, isNew: true, needsOnboarding: true };
}

/* ------------------------------------------------------------------ */
/* Native-app PKCE + handoff (the app-* routes)                        */
/* ------------------------------------------------------------------ */

/**
 * The S256 code challenge for a verifier: SHA-256 of the ASCII
 * verifier, base64url-encoded without padding (RFC 7636 §4.2).
 * The client derives the same value with crypto.subtle — the
 * RFC 7636 Appendix B vector is covered in googleAuth.test.ts.
 */
export function pkceCodeChallenge(verifier: string): string {
  return createHash("sha256").update(verifier, "ascii").digest("base64url");
}

/** Timing-safe check that a verifier matches a stored S256
 * challenge — false when they differ in length, so no length
 * leak either. */
export function verifierMatchesChallenge(verifier: string, challenge: string): boolean {
  const derived = Buffer.from(pkceCodeChallenge(verifier), "utf8");
  const expected = Buffer.from(challenge, "utf8");
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

/** A state the app sends must be a short token, not an arbitrary
 * string — the app generates 64 hex characters. */
export function isValidGoogleAppState(state: unknown): state is string {
  return typeof state === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(state);
}

/** An S256 challenge is exactly 43 base64url characters. */
export function isValidCodeChallenge(challenge: unknown): challenge is string {
  return typeof challenge === "string" && /^[A-Za-z0-9_-]{43}$/.test(challenge);
}

/** A code_verifier is 43–128 characters from the unreserved set. */
export function isValidCodeVerifier(verifier: unknown): verifier is string {
  return typeof verifier === "string" && /^[A-Za-z0-9_~.-]{43,128}$/.test(verifier);
}

export type ConsumeAppFlowResult =
  | { ok: true; next: string }
  | { ok: false; reason: "invalid" | "expired" };

/**
 * Store a pending native-app authorization: the app's state and
 * S256 challenge, for GOOGLE_APP_FLOW_MINUTES. A repeated start
 * with the same state replaces the old one — the app only ever
 * has one live flow per state.
 */
export async function createGoogleAppAuthFlow(
  state: string,
  codeChallenge: string,
  next: string,
  now = new Date(),
): Promise<void> {
  if (!prisma) throw new Error("Account storage is not set up yet (DATABASE_URL is missing).");
  await prisma.googleAppAuthFlow.deleteMany({ where: { state } });
  await prisma.googleAppAuthFlow.create({
    data: {
      state,
      codeChallenge,
      next,
      expiresAt: new Date(now.getTime() + GOOGLE_APP_FLOW_MINUTES * 60 * 1000),
      createdAt: now,
    },
  });
}

/**
 * Consume a pending flow: it must exist, be fresh, and the
 * verifier must match the stored challenge. The row is deleted
 * on every terminal outcome — success, expiry, or a wrong
 * verifier — so a flow can never be exchanged twice or probed
 * repeatedly.
 */
export async function consumeGoogleAppAuthFlow(
  state: string,
  codeVerifier: string,
  now = new Date(),
): Promise<ConsumeAppFlowResult> {
  if (!prisma) throw new Error("Account storage is not set up yet (DATABASE_URL is missing).");
  const flow = await prisma.googleAppAuthFlow.findUnique({ where: { state } });
  if (!flow) return { ok: false, reason: "invalid" };
  if (flow.expiresAt.getTime() <= now.getTime()) {
    await prisma.googleAppAuthFlow.delete({ where: { id: flow.id } });
    return { ok: false, reason: "expired" };
  }
  if (!verifierMatchesChallenge(codeVerifier, flow.codeChallenge)) {
    await prisma.googleAppAuthFlow.delete({ where: { id: flow.id } });
    return { ok: false, reason: "invalid" };
  }
  await prisma.googleAppAuthFlow.delete({ where: { id: flow.id } });
  return { ok: true, next: flow.next };
}

/** A fresh handoff token (hex) — the raw token goes back to the
 * app over its own call; only its hash is ever stored. */
export function newGoogleAppHandoffToken(): string {
  return randomBytes(32).toString("hex");
}

/** The hash stored in the database — never the token itself. */
export function hashGoogleAppHandoffToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export type ConsumeHandoffResult =
  | { ok: true; userId: string; destination: string }
  | { ok: false; reason: "invalid" | "expired" };

/**
 * Issue a one-time handoff token for a resolved account, valid
 * for GOOGLE_HANDOFF_MINUTES. Returns the raw token — the caller
 * sends it to the app, and app-finish consumes it.
 */
export async function issueGoogleAppHandoffToken(
  userId: string,
  destination: string,
  now = new Date(),
): Promise<string> {
  if (!prisma) throw new Error("Account storage is not set up yet (DATABASE_URL is missing).");
  const token = newGoogleAppHandoffToken();
  await prisma.googleAppHandoffToken.create({
    data: {
      userId,
      tokenHash: hashGoogleAppHandoffToken(token),
      destination,
      expiresAt: new Date(now.getTime() + GOOGLE_HANDOFF_MINUTES * 60 * 1000),
      createdAt: now,
    },
  });
  return token;
}

/**
 * Consume a handoff token: it must exist and be fresh. The row
 * is deleted on success — and when found expired — so a token
 * can never create two sessions.
 */
export async function consumeGoogleAppHandoffToken(
  token: string,
  now = new Date(),
): Promise<ConsumeHandoffResult> {
  if (!prisma) throw new Error("Account storage is not set up yet (DATABASE_URL is missing).");
  const stored = await prisma.googleAppHandoffToken.findUnique({
    where: { tokenHash: hashGoogleAppHandoffToken(token) },
  });
  if (!stored) return { ok: false, reason: "invalid" };
  if (stored.expiresAt.getTime() <= now.getTime()) {
    await prisma.googleAppHandoffToken.delete({ where: { id: stored.id } });
    return { ok: false, reason: "expired" };
  }
  await prisma.googleAppHandoffToken.delete({ where: { id: stored.id } });
  return { ok: true, userId: stored.userId, destination: stored.destination };
}
