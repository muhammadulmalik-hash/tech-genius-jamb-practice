import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { joinCentreByCode } from "@/lib/centre";

/** A signed-in student joins a centre cohort with its join code. */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  let body: { code?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const code = typeof body.code === "string" ? body.code : "";
  const result = await joinCentreByCode(user.id, code);
  if (!result.ok) {
    return NextResponse.json(
      { error: "That join code does not match any centre. Check it with your centre." },
      { status: 404 },
    );
  }
  return NextResponse.json({ ok: true, centreName: result.value.centreName, seatGranted: result.value.seatGranted, seatEndsAt: result.value.seatEndsAt?.toISOString() ?? null });
}
