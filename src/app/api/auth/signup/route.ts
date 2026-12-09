import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  attributionFillBlanks,
  readAttributionCookie,
  toAttributionFields,
} from "@/lib/attribution";
import { findUserByEmail, hashPassword, isValidEmail, MIN_PASSWORD_LENGTH, normaliseEmail } from "@/lib/auth";
import { isCommonPassword } from "@/lib/commonPasswords";
import {
  clientIp,
  isBlocked,
  recordHit,
  retryAfterMessage,
  signupIpKey,
  SIGNUP_IP_RULE,
} from "@/lib/rateLimit";
import { issueVerificationCode } from "@/lib/verification";

function unavailable() {
  return NextResponse.json(
    { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
    { status: 503 },
  );
}

/**
 * Create an account: name, email, password (minimum 12 characters,
 * not a common password). The account starts UNVERIFIED and no
 * session is created — a 6-digit code goes to the email, and only
 * entering it (see /api/auth/verify) activates the account.
 *
 * - At most 10 accounts per hour from one address, to stop mass
 *   creation. A classroom sharing one connection is fine.
 * - An already-registered VERIFIED email still gets a 409.
 * - An already-registered UNVERIFIED email gets a fresh code
 *   instead (same response as a new sign-up), and the name and
 *   password are refreshed — the student may have mistyped them.
 *   No new account is counted for the per-address cap.
 */
export async function POST(request: Request) {
  if (!prisma) return unavailable();
  const ipKey = signupIpKey(clientIp(request));
  const blocked = await isBlocked(ipKey);
  if (blocked.blocked) {
    return NextResponse.json(
      {
        error: `Too many accounts created from this device. ${retryAfterMessage(blocked.retryAfterSeconds)}`,
      },
      { status: 429 },
    );
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const data = body as { name?: unknown; email?: unknown; password?: unknown };
  const name = typeof data.name === "string" ? data.name.trim() : "";
  const rawEmail = typeof data.email === "string" ? data.email : "";
  const email = normaliseEmail(rawEmail);
  const password = typeof data.password === "string" ? data.password : "";
  if (!name) return NextResponse.json({ error: "Enter your name." }, { status: 400 });
  if (!isValidEmail(email)) {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return NextResponse.json(
      { error: `Your password must be at least ${MIN_PASSWORD_LENGTH} characters.` },
      { status: 400 },
    );
  }
  if (isCommonPassword(password)) {
    return NextResponse.json(
      { error: "That password is too common — pick a harder one." },
      { status: 400 },
    );
  }
  // The lookup goes through findUserByEmail so a dotted or "+"
  // variant of an already-registered Gmail address is rejected
  // too — and so an unverified account stored before Gmail
  // normalisation is refreshed instead of duplicated.
  const existing = await findUserByEmail(rawEmail);
  if (existing) {
    if (existing.emailVerified) {
      return NextResponse.json(
        { error: "An account with that email already exists — sign in instead." },
        { status: 409 },
      );
    }
    // First-touch attribution: an unverified account that was
    // created without a tagged link picks up this landing's tags;
    // an account that already has them keeps them.
    const fill = attributionFillBlanks(
      { source: existing.utmSource, medium: existing.utmMedium, campaign: existing.utmCampaign },
      readAttributionCookie(request.headers.get("cookie")),
    );
    await prisma.user.update({
      where: { id: existing.id },
      data: { name, passwordHash: await hashPassword(password), ...(fill ?? {}) },
    });
    const issued = await issueVerificationCode(existing.id, email);
    if (!issued.ok) {
      return NextResponse.json(
        { error: "A code was just sent to that email. Wait a minute before asking again." },
        { status: 429 },
      );
    }
    return NextResponse.json({
      ok: true,
      needsVerification: true,
      email,
      emailSent: issued.emailSent,
    });
  }
  const user = await prisma.user.create({
    data: {
      name,
      email,
      passwordHash: await hashPassword(password),
      ...toAttributionFields(readAttributionCookie(request.headers.get("cookie"))),
    },
  });
  await recordHit(ipKey, SIGNUP_IP_RULE);
  const issued = await issueVerificationCode(user.id, email);
  if (!issued.ok) {
    // A brand-new account has no earlier code, so this cannot
    // happen — but never hide a 429 behind a success.
    return NextResponse.json(
      { error: "A code was just sent to that email. Wait a minute before asking again." },
      { status: 429 },
    );
  }
  return NextResponse.json({
    ok: true,
    needsVerification: true,
    email,
    emailSent: issued.emailSent,
  });
}
