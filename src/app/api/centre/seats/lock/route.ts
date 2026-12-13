import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { setSeatsLocked } from "@/lib/centre";

/** Owner locks/unlocks seat claiming for their centre. */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  let body: { centreId?: unknown; locked?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }); }
  if (typeof body.centreId !== "string" || typeof body.locked !== "boolean") {
    return NextResponse.json({ error: "Centre and locked state are needed." }, { status: 400 });
  }
  const result = await setSeatsLocked(user.id, body.centreId, body.locked);
  if (!result.ok) return NextResponse.json({ error: "That centre is not yours." }, { status: 403 });
  return NextResponse.json({ ok: true, seatsLocked: result.value.seatsLocked });
}
