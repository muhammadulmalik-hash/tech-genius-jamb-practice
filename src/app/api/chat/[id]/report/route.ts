import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { CHAT_REPORT_RULE, chatReportKey, isBlocked, recordHit, retryAfterMessage } from "@/lib/rateLimit";
import { getRoomMembership } from "@/lib/chatRooms.server";
import { canDirectChat, dmOtherMember } from "@/lib/chatFriends.server";

/** Report a chatroom message for admin moderation. One report
 * per student per message; reporting your own is refused. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const key = chatReportKey(user.id);
  const blocked = await isBlocked(key);
  if (blocked.blocked)
    return NextResponse.json({ error: `Too many reports. ${retryAfterMessage(blocked.retryAfterSeconds)}` }, { status: 429 });
  const { id } = await params;
  const message = await prisma.chatMessage.findUnique({
    where: { id }, select: { userId: true, deletedAt: true, roomId: true },
  });
  if (!message || message.deletedAt) return NextResponse.json({ error: "Message not found." }, { status: 404 });
  if (message.roomId) {
    const membership = await getRoomMembership(message.roomId, user.id);
    if (!membership)
      return NextResponse.json({ error: "You are not a member of this room." }, { status: 403 });
    if (membership.room.kind === "dm") {
      const other = await dmOtherMember(message.roomId, user.id);
      if (!other || !(await canDirectChat(user.id, other.userId)))
        return NextResponse.json({ error: "You can only message friends." }, { status: 403 });
    }
  }
  if (message.userId === user.id) return NextResponse.json({ error: "That is your own message — delete it instead." }, { status: 400 });
  await recordHit(key, CHAT_REPORT_RULE);
  await prisma.chatReport.upsert({
    where: { messageId_reporterId: { messageId: id, reporterId: user.id } },
    create: { messageId: id, reporterId: user.id },
    update: {},
  });
  return NextResponse.json({ ok: true });
}
