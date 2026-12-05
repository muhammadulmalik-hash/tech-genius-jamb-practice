import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  GOOGLE_NEXT_COOKIE,
  GOOGLE_STATE_COOKIE,
  GOOGLE_STATE_MINUTES,
  buildGoogleAuthUrl,
  isGoogleConfigured,
  isSafeNextPath,
  newGoogleState,
} from "@/lib/googleAuth";

/**
 * Start "Sign in with Google": create a random state token, keep
 * it in a short-lived httpOnly cookie, and send the student to
 * Google's account picker. The return path (where the student was
 * headed, e.g. /mock) travels in a second cookie so the callback
 * can send them on after signing in.
 *
 * Google is not configured — or the site has no account storage
 * — the student is sent back to sign-in with a plain reason,
 * never a crash.
 */
export async function GET(request: Request) {
  const signinUrl = new URL("/signin", request.url);
  if (!prisma) {
    signinUrl.searchParams.set("error", "unavailable");
    return NextResponse.redirect(signinUrl);
  }
  if (!isGoogleConfigured()) {
    signinUrl.searchParams.set("error", "google-unavailable");
    return NextResponse.redirect(signinUrl);
  }
  const url = new URL(request.url);
  const next = url.searchParams.get("next");
  const state = newGoogleState();
  const response = NextResponse.redirect(buildGoogleAuthUrl(state));
  const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/api/auth/google/callback",
    maxAge: GOOGLE_STATE_MINUTES * 60,
  };
  response.cookies.set(GOOGLE_STATE_COOKIE, state, cookieOptions);
  if (isSafeNextPath(next)) {
    response.cookies.set(GOOGLE_NEXT_COOKIE, next, cookieOptions);
  }
  return response;
}
