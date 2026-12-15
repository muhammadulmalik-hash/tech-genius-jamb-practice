import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { chatImageAccessible } from "@/lib/chat";
import { isAdminEmail } from "@/lib/admin";
import { getRoomMembership } from "@/lib/chatRooms.server";
import { canDirectChat, dmOtherMember } from "@/lib/chatFriends.server";

/** Chat image bytes, signed-in users only. Once the message is
 * deleted the image stops being accessible (404). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await params;
  const message = await prisma.chatMessage.findUnique({
    where: { id }, select: { image: true, imageType: true, deletedAt: true, roomId: true },
  });
  if (!message?.image || !chatImageAccessible(message))
    return NextResponse.json({ error: "Image not found." }, { status: 404 });
  // Private-room images are members-only (platform admin
  // may view for moderation from the secret admin).
  if (message.roomId && !isAdminEmail(user.email)) {
    const membership = await getRoomMembership(message.roomId, user.id);
    if (!membership)
      return NextResponse.json({ error: "You are not a member of this room." }, { status: 403 });
    if (membership.room.kind === "dm") {
      const other = await dmOtherMember(message.roomId, user.id);
      if (!other || !(await canDirectChat(user.id, other.userId)))
        return NextResponse.json({ error: "You can only message friends." }, { status: 403 });
    }
  }
  return new NextResponse(Buffer.from(message.image), { headers: {
    "Content-Type": message.imageType as string,
    "Cache-Control": "private, max-age=3600",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": "inline",
  }});
}
