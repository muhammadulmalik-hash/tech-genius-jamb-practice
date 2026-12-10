import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { findUserByEmail, isValidEmail, normaliseEmail, verifyPassword } from "@/lib/auth";
import {
  clearLimit,
  clientIp,
  isBlocked,
  recordHit,
  retryAfterMessage,
  signinAccountKey,
  signinIpKey,
  SIGNIN_ACCOUNT_RULE,
  SIGNIN_IP_RULE,
} from "@/lib/rateLimit";
import { issueVerificationCode } from "@/lib/verification";

function unavailable() {
  return NextResponse.json(
    { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
    { status: 503 },
  );
}

/**
 * Sign in with email + password — step 1 of 2. The error never
 * says whether the email or the password was wrong — both
 * failures read the same.
 *
 * A correct password does NOT open a session: it earns a
 * 6-digit code to the email, exactly as at sign-up, and only
 * entering that code (see /api/auth/signin/verify) signs the
 * student in. No session, cookie or token is created here.
 *
 * Brute-force limits: 5 wrong passwords in 15 minutes blocks
 * that account's sign-ins for 15 minutes, and 30 wrong passwords
 * in 15 minutes from one address blocks that address. A
 * successful password clears the account's failure count. A
 * correct password for an UNVERIFIED email does not send a
 * sign-in code — it answers 403 and points at verification
 * instead.
 */
export async function POST(request: Request) {
  if (!prisma) return unavailable();
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const data = body as { email?: unknown; password?: unknown };
  const rawEmail = typeof data.email === "string" ? data.email : "";
  const email = normaliseEmail(rawEmail);
  const password = typeof data.password === "string" ? data.password : "";
  if (!isValidEmail(email) || !password) {
    return NextResponse.json({ error: "Enter your email and password." }, { status: 400 });
  }
  const accountKey = signinAccountKey(email);
  const ipKey = signinIpKey(clientIp(request));
  const [accountBlocked, ipBlocked] = await Promise.all([
    isBlocked(accountKey),
    isBlocked(ipKey),
  ]);
  if (accountBlocked.blocked || ipBlocked.blocked) {
    const retryAfterSeconds = Math.max(
      accountBlocked.retryAfterSeconds,
      ipBlocked.retryAfterSeconds,
    );
    return NextResponse.json(
      { error: `Too many sign-in attempts. ${retryAfterMessage(retryAfterSeconds)}` },
      { status: 429 },
    );
  }
  // The lookup goes through findUserByEmail: a dotted or "+"
  // variant of a Gmail address finds the canonical account, and
  // an account stored before Gmail normalisation is found via
  // the raw address and migrated to the normalised form.
  const user = await findUserByEmail(rawEmail);
  const wrong = NextResponse.json(
    { error: "That email and password do not match an account." },
    { status: 401 },
  );
  if (!user) {
    await recordHit(ipKey, SIGNIN_IP_RULE);
    return wrong;
  }
  if (!(await verifyPassword(password, user.passwordHash))) {
    await recordHit(accountKey, SIGNIN_ACCOUNT_RULE);
    await recordHit(ipKey, SIGNIN_IP_RULE);
    return wrong;
  }
  if (!user.emailVerified) {
    return NextResponse.json(
      {
        error: "Please verify your email before signing in.",
        needsVerification: true,
        email,
      },
      { status: 403 },
    );
  }
  await clearLimit(accountKey);
  // The password was right, but the student is not signed in
  // yet: a fresh code goes to the email, and only entering it
  // opens the session. A code asked for within a minute of the
  // last one is refused — the student already has a live code.
  const issued = await issueVerificationCode(user.id, user.email);
  if (!issued.ok) {
    return NextResponse.json(
      { error: "A code was just sent to that email. Wait a minute before asking again." },
      { status: 429 },
    );
  }
  return NextResponse.json({
    ok: true,
    needsSigninCode: true,
    email,
    emailSent: issued.emailSent,
  });
}
