import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getRoomMembership } from "@/lib/chatRooms.server";
import { canDirectChat, dmOtherMember } from "@/lib/chatFriends.server";

/** DM typing heartbeat: composer posts while typing; the
 * friend's 2-second poll reads typingAt and shows "typing…". */
export async function POST(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }); }
  const roomId = typeof (input as { roomId?: unknown })?.roomId === "string"
    ? (input as { roomId: string }).roomId.slice(0, 100) : "";
  const membership = roomId ? await getRoomMembership(roomId, user.id) : null;
  if (!membership || membership.room.kind !== "dm")
    return NextResponse.json({ error: "That chat was not found." }, { status: 403 });
  const other = await dmOtherMember(roomId, user.id);
  if (!other || !(await canDirectChat(user.id, other.userId)))
    return NextResponse.json({ error: "You can only message friends." }, { status: 403 });
  await prisma.chatRoomMember.update({
    where: { id: membership.id },
    data: { typingAt: new Date(), lastSeenAt: new Date() },
  }).catch(() => {});
  return NextResponse.json({ ok: true });
}
