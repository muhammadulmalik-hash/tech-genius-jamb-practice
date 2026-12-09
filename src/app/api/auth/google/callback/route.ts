import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { ATTRIBUTION_COOKIE, parseAttributionCookieValue } from "@/lib/attribution";
import { createSession } from "@/lib/auth";
import {
  GOOGLE_CALLBACK_IP_RULE,
  clearLimit,
  clientIp,
  googleCallbackIpKey,
  isBlocked,
  recordHit,
} from "@/lib/rateLimit";
import {
  GOOGLE_NEXT_COOKIE,
  GOOGLE_STATE_COOKIE,
  exchangeGoogleCode,
  fetchGoogleUserinfo,
  isGoogleConfigured,
  isSafeNextPath,
  resolveGoogleAccount,
  statesMatch,
} from "@/lib/googleAuth";
import { sendWelcomeEmailOnce } from "@/lib/welcomeEmail";

/**
 * Google's way back: the student arrives with a code (or with an
 * error, when they cancelled at Google). The state is checked
 * against the cookie set when the flow started; the code is
 * exchanged for the student's Google identity; Google must say
 * the email is verified. Then the account is found or created
 * and the student is signed in through the same session path as
 * password sign-in — one session per account.
 *
 * Failures are counted against the caller's address (30 in 15
 * minutes blocks it), exactly like failed password sign-ins.
 * A student who cancelled at Google is not counted — that is a
 * choice, not a failure.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const signinUrl = new URL("/signin", request.url);
  const fail = (error: string) => {
    signinUrl.searchParams.set("error", error);
    return NextResponse.redirect(signinUrl);
  };
  if (!prisma) return fail("unavailable");
  if (!isGoogleConfigured()) return fail("google-unavailable");

  // The student said no at Google — back to sign-in, no counting.
  if (url.searchParams.get("error")) return fail("google-cancelled");

  const ipKey = googleCallbackIpKey(clientIp(request));
  const blocked = await isBlocked(ipKey);
  if (blocked.blocked) {
    signinUrl.searchParams.set("error", "too-many-attempts");
    signinUrl.searchParams.set("retry", String(blocked.retryAfterSeconds));
    return NextResponse.redirect(signinUrl);
  }

  const store = await cookies();
  const expectedState = store.get(GOOGLE_STATE_COOKIE)?.value ?? "";
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";
  // The state cookie is single-use: clear it (and the return
  // path) whatever happens next, so a replayed callback cannot
  // reuse it.
  const clearStateCookies = (response: NextResponse) => {
    response.cookies.set(GOOGLE_STATE_COOKIE, "", { path: "/api/auth/google/callback", maxAge: 0 });
    response.cookies.set(GOOGLE_NEXT_COOKIE, "", { path: "/api/auth/google/callback", maxAge: 0 });
    return response;
  };
  if (!expectedState || !state || !statesMatch(state, expectedState)) {
    await recordHit(ipKey, GOOGLE_CALLBACK_IP_RULE);
    return clearStateCookies(fail("google-state"));
  }
  if (!code) {
    await recordHit(ipKey, GOOGLE_CALLBACK_IP_RULE);
    return clearStateCookies(fail("google-failed"));
  }
  const exchanged = await exchangeGoogleCode(code);
  if (!exchanged.ok) {
    await recordHit(ipKey, GOOGLE_CALLBACK_IP_RULE);
    return clearStateCookies(fail("google-failed"));
  }
  const userinfo = await fetchGoogleUserinfo(exchanged.accessToken);
  if (!userinfo.ok) {
    await recordHit(ipKey, GOOGLE_CALLBACK_IP_RULE);
    return clearStateCookies(fail("google-failed"));
  }
  const profile = userinfo.profile;
  if (!profile.emailVerified) {
    await recordHit(ipKey, GOOGLE_CALLBACK_IP_RULE);
    return clearStateCookies(fail("google-unverified"));
  }
  // First-touch attribution: the tg_attribution cookie from the
  // landing (the tagged marketing link) is stored on a new account
  // and fills the blanks when Google links to an existing one.
  const account = await resolveGoogleAccount(
    profile,
    parseAttributionCookieValue(store.get(ATTRIBUTION_COOKIE)?.value ?? null),
  );
  await createSession(account.userId);
  // Best-effort welcome, only when this sign-in created a
  // brand-new account: linking Google to an existing account, or
  // signing in again, sends nothing. A failed welcome never
  // breaks sign-in — the student is already signed in by now.
  if (account.isNew) {
    await sendWelcomeEmailOnce(prisma, {
      userId: account.userId,
      studentName: profile.name || profile.email.split("@")[0],
      studentEmail: profile.email,
    });
  }
  await clearLimit(ipKey);
  const next = store.get(GOOGLE_NEXT_COOKIE)?.value;
  const destination =
    account.isNew || account.needsOnboarding
      ? "/onboarding"
      : isSafeNextPath(next)
        ? next
        : "/account";
  return clearStateCookies(NextResponse.redirect(new URL(destination, request.url)));
}
