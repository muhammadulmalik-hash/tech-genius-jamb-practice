import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  consumeGoogleAppAuthFlow,
  exchangeGoogleCode,
  fetchGoogleUserinfo,
  googleAppCallbackUrl,
  isGoogleConfigured,
  isValidCodeVerifier,
  isValidGoogleAppState,
  issueGoogleAppHandoffToken,
  resolveGoogleAccount,
} from "@/lib/googleAuth";
import { sendWelcomeEmailOnce } from "@/lib/welcomeEmail";

/**
 * Finish native-app Google sign-in, step 1 (POST): the app sends
 * the code + state from the deep link and the code_verifier it
 * kept. The pending flow must exist, be fresh, and the verifier
 * must match the stored challenge — the flow is deleted as it is
 * consumed, so it can never be replayed. Then the code is
 * exchanged (with the verifier, and the app-callback redirect
 * URI Google expects), the Google account is resolved exactly as
 * in the web flow, and a one-time handoff token comes back.
 * The token itself is never in a URL; app-finish trades it for
 * the session inside the app's WebView.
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
  const { code, state, codeVerifier } = body as Record<string, unknown>;
  if (
    typeof code !== "string" ||
    !code ||
    !isValidGoogleAppState(state) ||
    !isValidCodeVerifier(codeVerifier)
  ) {
    return NextResponse.json({ error: "invalid-request" }, { status: 400 });
  }
  const flow = await consumeGoogleAppAuthFlow(state, codeVerifier);
  if (!flow.ok) {
    return NextResponse.json(
      { error: flow.reason === "expired" ? "expired-flow" : "invalid-flow" },
      { status: 400 },
    );
  }
  const exchanged = await exchangeGoogleCode(code, fetch, {
    codeVerifier,
    redirectUri: googleAppCallbackUrl(),
  });
  if (!exchanged.ok) {
    return NextResponse.json({ error: "google-failed" }, { status: 400 });
  }
  const userinfo = await fetchGoogleUserinfo(exchanged.accessToken);
  if (!userinfo.ok) {
    return NextResponse.json({ error: "google-failed" }, { status: 400 });
  }
  const profile = userinfo.profile;
  if (!profile.emailVerified) {
    return NextResponse.json({ error: "google-unverified" }, { status: 400 });
  }
  const account = await resolveGoogleAccount(profile);
  // Best-effort welcome, only when this sign-in created a
  // brand-new account — same rule as the web callback. A failed
  // welcome never breaks sign-in.
  if (account.isNew) {
    await sendWelcomeEmailOnce(prisma, {
      userId: account.userId,
      studentName: profile.name || profile.email.split("@")[0],
      studentEmail: profile.email,
    });
  }
  const destination =
    account.isNew || account.needsOnboarding ? "/onboarding" : flow.next;
  const handoffToken = await issueGoogleAppHandoffToken(account.userId, destination);
  return NextResponse.json({ handoffToken });
}
