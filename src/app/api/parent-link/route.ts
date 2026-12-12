import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createParentLink, listParentLinks, revokeParentLink } from "@/lib/parentLink";

/**
 * Parent progress links (Phase 2, §2.20). The signed-in student
 * creates and revokes their own links; the plain token is returned
 * once at creation and never stored. The parent view itself is the
 * /parent/[token] page — read-only, no account, aggregates only.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const links = await listParentLinks(user.id);
  return NextResponse.json({
    links: links.map((l) => ({
      id: l.id,
      label: l.label,
      expiresAt: l.expiresAt.toISOString(),
      revokedAt: l.revokedAt?.toISOString() ?? null,
      createdAt: l.createdAt.toISOString(),
    })),
  });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  let label: string | undefined;
  try {
    const body = (await request.json()) as { label?: unknown };
    if (typeof body.label === "string") label = body.label;
  } catch {
    // No body is fine: an unlabelled link.
  }
  const result = await createParentLink(user.id, label);
  if (!result.ok) {
    return NextResponse.json(
      {
        error:
          result.error === "too-many-links"
            ? "You already have 3 live parent links. Revoke one before creating another."
            : "Account storage is not set up yet.",
      },
      { status: result.error === "too-many-links" ? 409 : 503 },
    );
  }
  return NextResponse.json({
    id: result.id,
    path: `/parent/${result.token}`,
    expiresAt: result.expiresAt.toISOString(),
  });
}

export async function DELETE(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  let id = "";
  try {
    const body = (await request.json()) as { id?: unknown };
    if (typeof body.id === "string") id = body.id;
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  if (!id) return NextResponse.json({ error: "Which link?" }, { status: 400 });
  const revoked = await revokeParentLink(user.id, id);
  return NextResponse.json({ ok: revoked });
}
