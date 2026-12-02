import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  createSession,
  hashPassword,
  isValidEmail,
  MIN_PASSWORD_LENGTH,
  normaliseEmail,
} from "@/lib/auth";

function unavailable() {
  return NextResponse.json(
    { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
    { status: 503 },
  );
}

/**
 * Create an account: name, email, password (minimum 12 characters).
 * The student is signed in at once and sent to onboarding, where
 * they pick their course.
 */
export async function POST(request: Request) {
  if (!prisma) return unavailable();
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const data = body as { name?: unknown; email?: unknown; password?: unknown };
  const name = typeof data.name === "string" ? data.name.trim() : "";
  const email = typeof data.email === "string" ? normaliseEmail(data.email) : "";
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
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return NextResponse.json(
      { error: "An account with that email already exists — sign in instead." },
      { status: 409 },
    );
  }
  const user = await prisma.user.create({
    data: { name, email, passwordHash: await hashPassword(password) },
  });
  await createSession(user.id);
  return NextResponse.json({ ok: true, user: { id: user.id, name: user.name, email: user.email } });
}
