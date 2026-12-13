import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { addMemberByEmail, removeMember } from "@/lib/centre";

/** Owner adds a student by email / removes a student. Owner only (checked in lib). */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  let body: { centreId?: unknown; email?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  if (typeof body.centreId !== "string" || typeof body.email !== "string") {
    return NextResponse.json({ error: "Centre and student email are needed." }, { status: 400 });
  }
  const result = await addMemberByEmail(user.id, body.centreId, body.email);
  if (!result.ok) {
    const status = result.error === "not-owner" ? 403 : result.error === "student-not-found" ? 404 : 503;
    const error =
      result.error === "not-owner"
        ? "That centre is not yours."
        : result.error === "student-not-found"
          ? "No student account with that email yet. Ask them to sign up first, or share your join code."
          : "Account storage is not set up yet.";
    return NextResponse.json({ error }, { status });
  }
  return NextResponse.json({ ok: true, studentName: result.value.studentName, seatGranted: result.value.seatGranted });
}

export async function DELETE(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  let body: { centreId?: unknown; studentId?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  if (typeof body.centreId !== "string" || typeof body.studentId !== "string") {
    return NextResponse.json({ error: "Centre and student are needed." }, { status: 400 });
  }
  const result = await removeMember(user.id, body.centreId, body.studentId);
  if (!result.ok) {
    return NextResponse.json({ error: "That centre is not yours." }, { status: 403 });
  }
  return NextResponse.json({ ok: result.value.removed });
}
