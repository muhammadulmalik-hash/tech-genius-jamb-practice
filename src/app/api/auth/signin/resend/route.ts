import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isValidEmail, normaliseEmail } from "@/lib/auth";
import {
  clientIp,
  isBlocked,
  recordHit,
  resendIpKey,
  RESEND_IP_RULE,
  retryAfterMessage,
} from "@/lib/rateLimit";
import { resendSigninCode } from "@/lib/verification";

function unavailable() {
  return NextResponse.json(
    { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
    { status: 503 },
  );
}

/**
 * Send a fresh sign-in code. The answer is always the same —
 * "Check your inbox for a new code." — whether or not a code
 * was sent, so the response never reveals which emails have
 * accounts. At most 10 requests per hour from one address, and
 * a fresh code cannot be asked for within a minute of the last
 * one.
 */
export async function POST(request: Request) {
  if (!prisma) return unavailable();
  const ipKey = resendIpKey(clientIp(request));
  const blocked = await isBlocked(ipKey);
  if (blocked.blocked) {
    return NextResponse.json(
      { error: `Too many code requests. ${retryAfterMessage(blocked.retryAfterSeconds)}` },
      { status: 429 },
    );
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const data = body as { email?: unknown };
  const rawEmail = typeof data.email === "string" ? data.email : "";
  const email = normaliseEmail(rawEmail);
  if (!isValidEmail(email)) {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  }
  await recordHit(ipKey, RESEND_IP_RULE);
  // Pass the raw address: resendSigninCode normalises it and
  // falls back to the raw form for accounts stored before Gmail
  // normalisation.
  const result = await resendSigninCode(rawEmail);
  if (!result.ok) {
    return NextResponse.json(
      { error: "A code was just sent to that email. Wait a minute before asking again." },
      { status: 429 },
    );
  }
  return NextResponse.json({
    ok: true,
    message: "Check your inbox for a new code.",
  });
}
