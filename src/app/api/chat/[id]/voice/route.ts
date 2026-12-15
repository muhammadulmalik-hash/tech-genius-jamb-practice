import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { chatVoiceAccessible } from "@/lib/chat";
import { isAdminEmail } from "@/lib/admin";
import { getRoomMembership } from "@/lib/chatRooms.server";
import { canDirectChat, dmOtherMember } from "@/lib/chatFriends.server";

/** Voice-note bytes, signed-in users only (private-room
 * voice notes are members-only, platform admin excepted
 * for moderation). Deleted message = 404. Range requests
 * are honoured so phone players can seek. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await params;
  const message = await prisma.chatMessage.findUnique({
    where: { id }, select: { voice: true, voiceType: true, deletedAt: true, roomId: true },
  });
  if (!message?.voice || !chatVoiceAccessible(message))
    return NextResponse.json({ error: "Voice note not found." }, { status: 404 });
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
  const bytes = Buffer.from(message.voice);
  const headers: Record<string, string> = {
    "Content-Type": message.voiceType as string,
    "Cache-Control": "private, max-age=3600",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": "inline",
    "Accept-Ranges": "bytes",
  };
  const range = request.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/);
  if (range) {
    const start = range[1] ? Number(range[1]) : 0;
    const end = range[2] ? Math.min(Number(range[2]), bytes.length - 1) : bytes.length - 1;
    if (start > end || start >= bytes.length)
      return new NextResponse(null, { status: 416, headers: { "Content-Range": `bytes */${bytes.length}` } });
    return new NextResponse(bytes.subarray(start, end + 1), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${bytes.length}`, "Content-Length": String(end - start + 1) },
    });
  }
  return new NextResponse(bytes, { headers: { ...headers, "Content-Length": String(bytes.length) } });
}
