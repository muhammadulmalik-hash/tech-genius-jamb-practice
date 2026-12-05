import { NextResponse } from "next/server";
import { googleAppAuthDeepLink } from "@/lib/googleAuth";

/**
 * Google's way back for the native app — a pure redirector. It
 * exchanges nothing and creates no session: it hands the code
 * (or Google's error, when the student cancelled) to the app
 * through its deep link, and the app finishes the flow itself
 * via app-exchange. The browser tab this lands in is left
 * behind; the app is where the student ends up signed in.
 *
 * A callback with no state at all cannot belong to the app, so
 * it falls back to the web sign-in page with the state error.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const state = url.searchParams.get("state") ?? "";
  const error = url.searchParams.get("error") ?? "";
  const code = url.searchParams.get("code") ?? "";
  if (!state) {
    const signinUrl = new URL("/signin", request.url);
    signinUrl.searchParams.set("error", "google-state");
    return NextResponse.redirect(signinUrl);
  }
  if (error) {
    return NextResponse.redirect(googleAppAuthDeepLink({ error, state }));
  }
  if (!code) {
    return NextResponse.redirect(
      googleAppAuthDeepLink({ error: "google-failed", state }),
    );
  }
  return NextResponse.redirect(googleAppAuthDeepLink({ code, state }));
}
