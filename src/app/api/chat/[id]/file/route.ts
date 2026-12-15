import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin";
import { safeChatFileName } from "@/lib/chatRooms";
import { getRoomMembership } from "@/lib/chatRooms.server";
import { canDirectChat, dmOtherMember } from "@/lib/chatFriends.server";

/** Private-room file download, room members only (platform
 * admin too, for moderation). Always an attachment with
 * nosniff, so HTML/SVG/scripts are never rendered inline.
 * A deleted message's file is gone (404). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await params;
  const message = await prisma.chatMessage.findUnique({
    where: { id },
    select: { file: true, fileName: true, fileType: true, deletedAt: true, roomId: true },
  });
  if (!message?.file || !message.fileName || message.deletedAt || !message.roomId)
    return NextResponse.json({ error: "File not found." }, { status: 404 });
  if (!isAdminEmail(user.email)) {
    const membership = await getRoomMembership(message.roomId, user.id);
    if (!membership)
      return NextResponse.json({ error: "You are not a member of this room." }, { status: 403 });
    if (membership.room.kind === "dm") {
      const other = await dmOtherMember(message.roomId, user.id);
      if (!other || !(await canDirectChat(user.id, other.userId)))
        return NextResponse.json({ error: "You can only message friends." }, { status: 403 });
    }
  }
  const name = safeChatFileName(message.fileName);
  return new NextResponse(Buffer.from(message.file), { headers: {
    "Content-Type": "application/octet-stream",
    "Content-Length": String(message.file.length),
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `attachment; filename="${name}"`,
  }});
}
