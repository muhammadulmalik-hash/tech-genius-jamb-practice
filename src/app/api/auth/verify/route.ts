import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createSession, isValidEmail, normaliseEmail } from "@/lib/auth";
import { verifyCode } from "@/lib/verification";
import { sendWelcomeEmailOnce } from "@/lib/welcomeEmail";
import { syncContactToResend } from "@/lib/resendAudience";

function unavailable() {
  return NextResponse.json(
    { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
    { status: 503 },
  );
}

/**
 * Enter the 6-digit code sent at sign-up. A correct code marks
 * the email verified and signs the student in at once, straight
 * to onboarding. A wrong, expired or used-up code gets a plain
 * error — never any detail about what exists in the database.
 */
export async function POST(request: Request) {
  if (!prisma) return unavailable();
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const data = body as { email?: unknown; code?: unknown };
  const rawEmail = typeof data.email === "string" ? data.email : "";
  const email = normaliseEmail(rawEmail);
  const code = typeof data.code === "string" ? data.code.trim() : "";
  if (!isValidEmail(email) || !/^\d{6}$/.test(code)) {
    return NextResponse.json({ error: "Enter the 6-digit code we sent to your email." }, { status: 400 });
  }
  // Pass the raw address: verifyCode normalises it and falls back
  // to the raw form for accounts stored before Gmail normalisation.
  const result = await verifyCode(rawEmail, code);
  if (!result.ok) {
    if (result.reason === "expired") {
      return NextResponse.json(
        { error: "That code has expired. Request a new one." },
        { status: 400 },
      );
    }
    if (result.reason === "locked") {
      return NextResponse.json(
        { error: "Too many wrong codes — that code no longer works. Request a new one." },
        { status: 400 },
      );
    }
    return NextResponse.json(
      { error: "That code is not correct. Check it and try again." },
      { status: 400 },
    );
  }
  await createSession(result.userId);
  // Best-effort welcome for email + password sign-ups only: the
  // account is verified and the student is signed in by now, so a
  // failed welcome never breaks this response. Google accounts
  // have no password and never confirm a code — they get their
  // welcome from the Google callback instead.
  try {
    const user = await prisma.user.findUnique({
      where: { id: result.userId },
      select: { name: true, email: true, passwordHash: true },
    });
    if (user) {
      // Verified registration joins the Resend audience at once,
      // so broadcasts reach every registered student.
      await syncContactToResend({ email: user.email, name: user.name });
    }
    if (user?.passwordHash) {
      await sendWelcomeEmailOnce(prisma, {
        userId: result.userId,
        studentName: user.name,
        studentEmail: user.email,
      });
    }
  } catch (err) {
    console.error("welcome email: could not send welcome", err);
  }
  return NextResponse.json({ ok: true });
}
