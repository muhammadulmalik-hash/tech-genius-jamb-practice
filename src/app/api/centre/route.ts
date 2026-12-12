import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createCentre, listOwnedCentres, rotateJoinCode } from "@/lib/centre";

/**
 * Centre partner basics (Phase 2, §2.18): create a centre, list
 * your centres, rotate the join code. No seat pricing, no
 * payments — dashboard basics only.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  return NextResponse.json({ centres: await listOwnedCentres(user.id) });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  let body: { name?: unknown; rotateCentreId?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  if (typeof body.rotateCentreId === "string") {
    const rotated = await rotateJoinCode(user.id, body.rotateCentreId);
    if (!rotated.ok) {
      return NextResponse.json({ error: "That centre is not yours." }, { status: 403 });
    }
    return NextResponse.json({ joinCode: rotated.value.joinCode });
  }
  const name = typeof body.name === "string" ? body.name : "";
  const created = await createCentre(user.id, name);
  if (!created.ok) {
    return NextResponse.json(
      {
        error:
          created.error === "invalid-name"
            ? "Give the centre a name (2–80 characters)."
            : "Account storage is not set up yet.",
      },
      { status: created.error === "invalid-name" ? 400 : 503 },
    );
  }
  return NextResponse.json(created.value);
}
