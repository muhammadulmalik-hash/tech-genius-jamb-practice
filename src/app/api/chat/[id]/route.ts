import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin";
import { canDeleteChatMessage } from "@/lib/chat";
import { isChatRoomAdmin } from "@/lib/chatRooms";
import { getRoomMembership } from "@/lib/chatRooms.server";
import { canDirectChat, dmOtherMember } from "@/lib/chatFriends.server";

/** Delete a chatroom message: its author, or an admin. Soft
 * delete — students stop seeing it, moderation keeps the record. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await params;
  const message = await prisma.chatMessage.findUnique({
    where: { id }, select: { userId: true, roomId: true },
  });
  if (!message) return NextResponse.json({ error: "Message not found." }, { status: 404 });
  // Private room: its owner/admins delete any message there,
  // which also removes file/image access. Platform admin too.
  let roomAdmin = false;
  if (message.roomId) {
    const membership = await getRoomMembership(message.roomId, user.id);
    roomAdmin = membership?.room.kind === "dm" ? false : isChatRoomAdmin(membership?.role);
    if (membership?.room.kind === "dm" && !isAdminEmail(user.email)) {
      const other = await dmOtherMember(message.roomId, user.id);
      if (!other || !(await canDirectChat(user.id, other.userId)))
        return NextResponse.json({ error: "You can only message friends." }, { status: 403 });
    }
    if (!membership && !isAdminEmail(user.email))
      return NextResponse.json({ error: "You are not a member of this room." }, { status: 403 });
  }
  if (!roomAdmin && !canDeleteChatMessage(user.id, isAdminEmail(user.email), message.userId))
    return NextResponse.json({ error: "You can only delete your own messages." }, { status: 403 });
  await prisma.chatMessage.update({ where: { id }, data: { deletedAt: new Date() } });
  // A deleted message cannot stay pinned.
  await prisma.chatPin.deleteMany({ where: { messageId: id } }).catch(() => {});
  await prisma.chatReport.updateMany({ where: { messageId: id, status: "open" }, data: { status: "reviewed" } });
  return NextResponse.json({ ok: true });
}
