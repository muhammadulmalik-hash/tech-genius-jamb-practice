/**
 * Brute-force and abuse limits — SERVER ONLY.
 *
 * Serverless instances do not share memory, so the counters live
 * in the database (AuthRateLimit, one row per key). A key counts
 * hits inside a window; when the cap is hit the key is blocked
 * for the block length. A block lasts exactly as long as its
 * window, so when a block expires the window has expired too and
 * the counter starts fresh.
 *
 * - Sign-in, per account: 5 failed attempts in 15 minutes →
 *   that account's sign-ins are blocked for 15 minutes. A
 *   successful sign-in clears the counter. Failures for an email
 *   with no account are counted against the IP only, so an
 *   attacker cannot fill the table with junk keys.
 * - Sign-in, per IP: 30 failed attempts in 15 minutes → that
 *   address is blocked for 15 minutes. Only failures count, so a
 *   classroom sharing one address and signing in fine is never
 *   blocked.
 * - Sign-up, per IP: 10 new accounts per hour → that address is
 *   blocked for an hour. 10 is generous on purpose: a class
 *   creating accounts together behind one school connection
 *   must not be stopped, while mass creation is.
 * - Code resend and forgot-password, per IP: 10 requests per
 *   hour each.
 * - Google sign-in callback, per IP: 30 failed callbacks in 15
 *   minutes → that address is blocked for 15 minutes. Only
 *   failures count — a student who cancels at Google is not
 *   counted at all.
 */

import { randomBytes } from "node:crypto";
import { prisma } from "./prisma";

export type RateLimitRule = {
  /** Hits allowed inside one window. */
  max: number;
  /** Window length in milliseconds. */
  windowMs: number;
  /** Block length in milliseconds once the cap is hit. */
  blockMs: number;
};

/** 5 failures in 15 minutes → blocked for 15 minutes. */
export const SIGNIN_ACCOUNT_RULE: RateLimitRule = {
  max: 5,
  windowMs: 15 * 60 * 1000,
  blockMs: 15 * 60 * 1000,
};

/** 30 failures in 15 minutes → blocked for 15 minutes. */
export const SIGNIN_IP_RULE: RateLimitRule = {
  max: 30,
  windowMs: 15 * 60 * 1000,
  blockMs: 15 * 60 * 1000,
};

/** 10 new accounts in 1 hour → blocked for 1 hour. */
export const SIGNUP_IP_RULE: RateLimitRule = {
  max: 10,
  windowMs: 60 * 60 * 1000,
  blockMs: 60 * 60 * 1000,
};

/** 10 resends in 1 hour → blocked for 1 hour. */
export const RESEND_IP_RULE: RateLimitRule = {
  max: 10,
  windowMs: 60 * 60 * 1000,
  blockMs: 60 * 60 * 1000,
};

/** 10 reset requests in 1 hour → blocked for 1 hour. */
export const FORGOT_IP_RULE: RateLimitRule = {
  max: 10,
  windowMs: 60 * 60 * 1000,
  blockMs: 60 * 60 * 1000,
};

/** 30 failed Google callbacks in 15 minutes → blocked for 15 minutes. */
export const GOOGLE_CALLBACK_IP_RULE: RateLimitRule = {
  max: 30,
  windowMs: 15 * 60 * 1000,
  blockMs: 15 * 60 * 1000,
};

/** 30 scorings in 1 hour per account → blocked for 1 hour.
 * Scoring re-reads and re-validates the banks, so it is the
 * most expensive thing a signed-in student can ask for — but
 * a real student only scores once per finished test (a mock is
 * 2 hours), so 30 an hour is generous and only stops abuse. */
export const ATTEMPTS_USER_RULE: RateLimitRule = {
  max: 30,
  windowMs: 60 * 60 * 1000,
  blockMs: 60 * 60 * 1000,
};

/** 120 scorings in 1 hour per address → blocked for 1 hour.
 * Generous on purpose: a classroom behind one school
 * connection scores a mock each, and they must not be stopped
 * — while one address hammering the scorer is. */
export const ATTEMPTS_IP_RULE: RateLimitRule = {
  max: 120,
  windowMs: 60 * 60 * 1000,
  blockMs: 60 * 60 * 1000,
};

/** WAEC scoring, per account: 30 in 1 hour → blocked for 1 hour.
 * Same cap as the JAMB scorer, on separate keys — a WAEC
 * submission never eats a JAMB scoring budget, and a JAMB one
 * never eats a WAEC budget. A real student scores once per
 * finished paper, so 30 an hour is generous and only stops abuse. */
export const WAEC_SCORING_USER_RULE: RateLimitRule = {
  max: 30,
  windowMs: 60 * 60 * 1000,
  blockMs: 60 * 60 * 1000,
};

/** WAEC scoring, per address: 120 in 1 hour → blocked for 1 hour.
 * Same classroom reasoning as the JAMB scorer, on a separate key. */
export const WAEC_SCORING_IP_RULE: RateLimitRule = {
  max: 120,
  windowMs: 60 * 60 * 1000,
  blockMs: 60 * 60 * 1000,
};

/** WAEC answer saving, per account: 600 in 1 hour → blocked for
 * 1 hour. A save fires on every pick (debounced), so the cap has
 * to be far above the scorer's once-per-paper 30: a student
 * answering a whole paper saves at most once per question, and
 * 600 covers several papers an hour with room to spare — while
 * still stopping an automated hammering of the endpoint. On a
 * WAEC-only key, so a WAEC save never eats a JAMB budget. */
export const WAEC_ANSWERS_USER_RULE: RateLimitRule = {
  max: 600,
  windowMs: 60 * 60 * 1000,
  blockMs: 60 * 60 * 1000,
};

/** WAEC answer saving, per address: 1200 in 1 hour → blocked for
 * 1 hour. Same classroom reasoning as the scorer, doubled for
 * the per-pick save rate, on a WAEC-only key. */
export const WAEC_ANSWERS_IP_RULE: RateLimitRule = {
  max: 1200,
  windowMs: 60 * 60 * 1000,
  blockMs: 60 * 60 * 1000,
};

/** Level-check diagnosis, per account: 30 in 1 hour → blocked
 * for 1 hour. A real student diagnoses once per level check;
 * the cap stops the endpoint being used as an answer oracle by
 * resubmitting varied answers. On its own key, so a diagnosis
 * never eats a scoring budget. */
export const LEVEL_CHECK_USER_RULE: RateLimitRule = {
  max: 30,
  windowMs: 60 * 60 * 1000,
  blockMs: 60 * 60 * 1000,
};

/** Level-check diagnosis, per address: 120 in 1 hour → blocked
 * for 1 hour. Same classroom reasoning as the scorer. */
export const LEVEL_CHECK_IP_RULE: RateLimitRule = {
  max: 120,
  windowMs: 60 * 60 * 1000,
  blockMs: 60 * 60 * 1000,
};

/** Chatroom posting, per address: 30 in 1 minute (classroom-safe).
 * Per account the brake is stricter and lives in the chat route:
 * one message every 10 seconds (see CHAT_COOLDOWN_MS in chat.ts). */
export const CHAT_IP_RULE: RateLimitRule = { max: 30, windowMs: 60 * 1000, blockMs: 5 * 60 * 1000 };
/** Chatroom reports, per account: 10 in 1 hour. */
export const CHAT_REPORT_RULE: RateLimitRule = { max: 10, windowMs: 60 * 60 * 1000, blockMs: 60 * 60 * 1000 };

export function signinAccountKey(email: string): string {
  return `signin:account:${email}`;
}

export function signinIpKey(ip: string): string {
  return `signin:ip:${ip}`;
}

export function signupIpKey(ip: string): string {
  return `signup:ip:${ip}`;
}

export function resendIpKey(ip: string): string {
  return `verify-resend:ip:${ip}`;
}

export function forgotIpKey(ip: string): string {
  return `forgot:ip:${ip}`;
}

export function googleCallbackIpKey(ip: string): string {
  return `google-callback:ip:${ip}`;
}

export function attemptsUserKey(userId: string): string {
  return `attempts:user:${userId}`;
}

export function attemptsIpKey(ip: string): string {
  return `attempts:ip:${ip}`;
}

export function waecScoringUserKey(userId: string): string {
  return `waec-scoring:user:${userId}`;
}

export function waecScoringIpKey(ip: string): string {
  return `waec-scoring:ip:${ip}`;
}

export function waecAnswersUserKey(userId: string): string {
  return `waec-answers:user:${userId}`;
}

export function waecAnswersIpKey(ip: string): string {
  return `waec-answers:ip:${ip}`;
}
export function levelCheckUserKey(userId: string): string {
  return `level-check:user:${userId}`;
}
export function levelCheckIpKey(ip: string): string {
  return `level-check:ip:${ip}`;
}

/** The caller's address: the LAST entry of x-forwarded-for,
 * else x-real-ip. Vercel appends the real client IP at the END
 * of x-forwarded-for, so the first entry is one the caller can
 * forge — trusting it let an attacker dodge the IP limits, or
 * get a victim's address blocked so they could not sign in.
 * When neither header is present there is no address to limit
 * by, so a fresh random value is returned: unrelated requests
 * must never share one key, or one abuser could block every
 * header-less request — and a block on a shared key would lock
 * out users who never did anything. (On Vercel the headers are
 * always present; this only bites in local dev and tests.) */
export function chatIpKey(ip: string): string { return `chat:ip:${ip}`; }
export function chatReportKey(userId: string): string { return `chat-report:user:${userId}`; }

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const entries = forwarded
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);
    const last = entries[entries.length - 1];
    if (last) return last;
  }
  const real = request.headers.get("x-real-ip");
  if (real?.trim()) return real.trim();
  return `unknown-${randomBytes(8).toString("hex")}`;
}

/** "Try again in 3 minutes." — never less than a minute. */
export function retryAfterMessage(retryAfterSeconds: number): string {
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  return minutes === 1 ? "Try again in a minute." : `Try again in ${minutes} minutes.`;
}

export type BlockCheck = { blocked: boolean; retryAfterSeconds: number };

const NOT_BLOCKED: BlockCheck = { blocked: false, retryAfterSeconds: 0 };

/** Is this key blocked right now? Never throws — without a
 * database there is nothing to count, so the answer is no. */
export async function isBlocked(key: string, now = new Date()): Promise<BlockCheck> {
  if (!prisma) return NOT_BLOCKED;
  const row = await prisma.authRateLimit.findUnique({ where: { key } });
  if (!row?.blockedUntil || row.blockedUntil.getTime() <= now.getTime()) {
    return NOT_BLOCKED;
  }
  return {
    blocked: true,
    retryAfterSeconds: Math.max(
      1,
      Math.ceil((row.blockedUntil.getTime() - now.getTime()) / 1000),
    ),
  };
}

/**
 * Record one hit against a key: a failed sign-in, or a created
 * account. A hit inside a fresh window starts the count at 1;
 * reaching the cap blocks the key. A hit that lands exactly on
 * the cap reports blocked, but the block bites on the NEXT
 * request — the caller checks isBlocked first, so the request
 * that trips the cap still goes through.
 */
export async function recordHit(
  key: string,
  rule: RateLimitRule,
  now = new Date(),
): Promise<BlockCheck> {
  if (!prisma) return NOT_BLOCKED;
  const row = await prisma.authRateLimit.findUnique({ where: { key } });
  const nowMs = now.getTime();
  if (!row || nowMs - row.windowStart.getTime() >= rule.windowMs) {
    await prisma.authRateLimit.upsert({
      where: { key },
      create: { key, count: 1, windowStart: now, blockedUntil: null },
      update: { count: 1, windowStart: now, blockedUntil: null },
    });
    return NOT_BLOCKED;
  }
  const count = row.count + 1;
  const blockedUntil = count >= rule.max ? new Date(nowMs + rule.blockMs) : row.blockedUntil;
  await prisma.authRateLimit.update({ where: { key }, data: { count, blockedUntil } });
  if (blockedUntil && blockedUntil.getTime() > nowMs) {
    return {
      blocked: true,
      retryAfterSeconds: Math.ceil((blockedUntil.getTime() - nowMs) / 1000),
    };
  }
  return NOT_BLOCKED;
}

/** Clear a key's counter — a successful sign-in clears the
 * account's failure count, so a real student is never locked
 * out by their own earlier typos. */
export async function clearLimit(key: string): Promise<void> {
  if (!prisma) return;
  await prisma.authRateLimit.deleteMany({ where: { key } });
}
