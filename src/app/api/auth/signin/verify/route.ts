import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createSession, isValidEmail, normaliseEmail } from "@/lib/auth";
import { verifySigninCode } from "@/lib/verification";

function unavailable() {
  return NextResponse.json(
    { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
    { status: 503 },
  );
}

/**
 * Step 2 of email + password sign-in: the 6-digit code sent
 * after the correct password. A correct code opens the session;
 * a wrong, expired or used-up code gets a plain error and no
 * session.
 *
 * The code itself is the guard — only 5 wrong guesses before
 * it dies, and a code only exists after a correct password — so
 * there is no separate rate limit here, just as the sign-up
 * verification has none.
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
  // Pass the raw address: verifySigninCode normalises it and
  // falls back to the raw form for accounts stored before Gmail
  // normalisation.
  const result = await verifySigninCode(rawEmail, code);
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
  const user = await prisma.user.findUnique({
    where: { id: result.userId },
    select: { id: true, name: true, email: true },
  });
  return NextResponse.json({
    ok: true,
    user: user ?? { id: result.userId },
  });
}
