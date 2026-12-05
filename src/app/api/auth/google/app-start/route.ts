import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  buildGoogleAuthUrl,
  createGoogleAppAuthFlow,
  googleAppCallbackUrl,
  isGoogleConfigured,
  isSafeNextPath,
  isValidCodeChallenge,
  isValidGoogleAppState,
} from "@/lib/googleAuth";

/**
 * Start native-app Google sign-in (POST): the Android app sends
 * the state + S256 code_challenge it generated, with the return
 * path. The pending flow is stored for 10 minutes and Google's
 * authorization URL comes back — the app opens it in the system
 * browser (Custom Tab). The verifier never travels here; only
 * its challenge does.
 *
 * Google is not configured — or the site has no account storage
 * — the app gets a plain JSON error, never a crash.
 */
export async function POST(request: Request) {
  if (!prisma) {
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
  if (!isGoogleConfigured()) {
    return NextResponse.json({ error: "google-unavailable" }, { status: 503 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid-request" }, { status: 400 });
  }
  if (typeof body !== "object" || body === null) {
    return NextResponse.json({ error: "invalid-request" }, { status: 400 });
  }
  const { state, codeChallenge, next } = body as Record<string, unknown>;
  if (!isValidGoogleAppState(state) || !isValidCodeChallenge(codeChallenge)) {
    return NextResponse.json({ error: "invalid-request" }, { status: 400 });
  }
  const destination = isSafeNextPath(next) ? next : "/account";
  await createGoogleAppAuthFlow(state, codeChallenge, destination);
  return NextResponse.json({
    authUrl: buildGoogleAuthUrl(state, {
      codeChallenge,
      redirectUri: googleAppCallbackUrl(),
    }),
  });
}
