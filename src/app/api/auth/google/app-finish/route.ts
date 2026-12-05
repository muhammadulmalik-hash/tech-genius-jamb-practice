import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createSession } from "@/lib/auth";
import { consumeGoogleAppHandoffToken, isSafeNextPath } from "@/lib/googleAuth";

/**
 * Finish native-app Google sign-in, step 2 (GET): the app's
 * WebView navigates here with the one-time handoff token from
 * app-exchange. The token must exist and be fresh — it is
 * deleted as it is consumed, so it can never create two
 * sessions. The session is created exactly as the web callback
 * does (same createSession, so the single-session rule applies),
 * its cookie is set on the redirect, and the student lands on
 * the stored destination, signed in inside the app.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const signinUrl = new URL("/signin", request.url);
  const fail = (error: string) => {
    signinUrl.searchParams.set("error", error);
    return NextResponse.redirect(signinUrl);
  };
  if (!prisma) return fail("unavailable");
  const token = url.searchParams.get("token") ?? "";
  if (!token) return fail("google-state");
  const consumed = await consumeGoogleAppHandoffToken(token);
  if (!consumed.ok) return fail("google-state");
  await createSession(consumed.userId);
  const destination = isSafeNextPath(consumed.destination)
    ? consumed.destination
    : "/account";
  return NextResponse.redirect(new URL(destination, request.url));
}
