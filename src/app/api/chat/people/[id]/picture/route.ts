import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";

/** A student's profile photo for Inbox avatars, signed-in
 * users only. The photo is the one they chose for their
 * account/score card; no other profile data rides along. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await params;
  if (!id || id.length > 100) return NextResponse.json({ error: "No profile picture." }, { status: 404 });
  const row = await prisma.user.findUnique({
    where: { id }, select: { profilePicture: true, profilePictureType: true },
  }).catch(() => null);
  if (!row?.profilePicture || !row.profilePictureType)
    return NextResponse.json({ error: "No profile picture." }, { status: 404 });
  return new NextResponse(Buffer.from(row.profilePicture), {
    headers: {
      "Content-Type": row.profilePictureType,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
    },
  });
}
