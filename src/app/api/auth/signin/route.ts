import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createSession, isValidEmail, normaliseEmail, verifyPassword } from "@/lib/auth";

function unavailable() {
  return NextResponse.json(
    { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
    { status: 503 },
  );
}

/**
 * Sign in with email + password. The error never says whether the
 * email or the password was wrong — both failures read the same.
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
  const email = typeof data.email === "string" ? normaliseEmail(data.email) : "";
  const password = typeof data.password === "string" ? data.password : "";
  if (!isValidEmail(email) || !password) {
    return NextResponse.json({ error: "Enter your email and password." }, { status: 400 });
  }
  const user = await prisma.user.findUnique({ where: { email } });
  const wrong = NextResponse.json(
    { error: "That email and password do not match an account." },
    { status: 401 },
  );
  if (!user) return wrong;
  if (!(await verifyPassword(password, user.passwordHash))) return wrong;
  await createSession(user.id);
  return NextResponse.json({ ok: true, user: { id: user.id, name: user.name, email: user.email } });
}
