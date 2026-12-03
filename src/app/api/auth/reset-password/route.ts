import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashPassword, MIN_PASSWORD_LENGTH } from "@/lib/auth";
import { isCommonPassword } from "@/lib/commonPasswords";
import { consumePasswordReset } from "@/lib/passwordReset";

function unavailable() {
  return NextResponse.json(
    { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
    { status: 503 },
  );
}

/**
 * Use a reset link to set a new password (minimum 12 characters,
 * not a common password). A valid link signs nothing in — the
 * student signs in with the new password — and every other
 * session for the account is ended at once. An invalid or
 * expired link gets a plain error, never any detail.
 */
export async function POST(request: Request) {
  if (!prisma) return unavailable();
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const data = body as { token?: unknown; password?: unknown };
  const token = typeof data.token === "string" ? data.token.trim() : "";
  const password = typeof data.password === "string" ? data.password : "";
  if (!token) {
    return NextResponse.json(
      { error: "That reset link is not valid or has expired. Request a new one." },
      { status: 400 },
    );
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
  const result = await consumePasswordReset(token, await hashPassword(password));
  if (!result.ok) {
    return NextResponse.json(
      { error: "That reset link is not valid or has expired. Request a new one." },
      { status: 400 },
    );
  }
  return NextResponse.json({ ok: true });
}
