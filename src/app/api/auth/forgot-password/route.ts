import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isValidEmail, normaliseEmail } from "@/lib/auth";
import {
  clientIp,
  forgotIpKey,
  FORGOT_IP_RULE,
  isBlocked,
  recordHit,
  retryAfterMessage,
} from "@/lib/rateLimit";
import { requestPasswordReset } from "@/lib/passwordReset";

function unavailable() {
  return NextResponse.json(
    { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
    { status: 503 },
  );
}

const GENERIC_MESSAGE = "If an account exists for that email, a reset email was sent.";

/**
 * Ask for a password reset. The answer is ALWAYS the same,
 * whether or not the email exists — the endpoint never reveals
 * which emails have accounts. A link is only sent for an
 * existing, verified account. At most 10 requests per hour from
 * one address.
 */
export async function POST(request: Request) {
  if (!prisma) return unavailable();
  const ipKey = forgotIpKey(clientIp(request));
  const blocked = await isBlocked(ipKey);
  if (blocked.blocked) {
    return NextResponse.json(
      { error: `Too many reset requests. ${retryAfterMessage(blocked.retryAfterSeconds)}` },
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
    return NextResponse.json({ ok: true, message: GENERIC_MESSAGE });
  }
  await recordHit(ipKey, FORGOT_IP_RULE);
  // Pass the raw address: requestPasswordReset normalises it and
  // falls back to the raw form for accounts stored before Gmail
  // normalisation.
  await requestPasswordReset(rawEmail);
  return NextResponse.json({ ok: true, message: GENERIC_MESSAGE });
}
