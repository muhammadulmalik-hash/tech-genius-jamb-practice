import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import {
  CHAT_ROOM_JOIN_LIMIT, CHAT_ROOM_MEMBER_CAP,
  chatRoomRequestCooldownLeftMs, normalizeChatRoomCode,
} from "@/lib/chatRooms";

/** Join a private room by its code only (no invite link;
 * the same code). Free rooms join at once; request rooms
 * record a pending request for a room admin to accept.
 * A wrong code reveals nothing about any room. */
export async function POST(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }); }
  const code = normalizeChatRoomCode((input as { code?: unknown } | null)?.code);
  if (!code) return NextResponse.json({ error: "Enter the room code." }, { status: 400 });
  const db = prisma;
  const room = await db.chatRoom.findUnique({ where: { joinCode: code } }).catch(() => null);
  if (!room || room.kind !== "group") return NextResponse.json({ error: "That room code was not found." }, { status: 404 });
  const existing = await db.chatRoomMember.findUnique({
    where: { roomId_userId: { roomId: room.id, userId: user.id } },
    select: { role: true },
  });
  if (existing)
    return NextResponse.json({ ok: true, status: "member", roomId: room.id, roomName: room.name });
  // Locked group: joining/requesting with the code still works;
  // new plain members can read, only admins post until unlocked.
  const joined = await db.chatRoomMember.count({ where: { userId: user.id, room: { kind: "group" } } });
  if (joined >= CHAT_ROOM_JOIN_LIMIT)
    return NextResponse.json(
      { error: `You are already in ${CHAT_ROOM_JOIN_LIMIT} private rooms — leave one first.` },
      { status: 400 });
  if (room.joinRule === "request") {
    const prior = await db.chatRoomJoinRequest.findUnique({
      where: { roomId_userId: { roomId: room.id, userId: user.id } },
    });
    if (prior?.status === "pending")
      return NextResponse.json({ ok: true, status: "pending", roomId: room.id, roomName: room.name });
    const cooldown = chatRoomRequestCooldownLeftMs(prior);
    if (cooldown > 0) {
      const hours = Math.ceil(cooldown / (60 * 60 * 1000));
      return NextResponse.json(
        { error: `Your last request was not accepted. You can ask again in about ${hours} hour${hours === 1 ? "" : "s"}.` },
        { status: 429 });
    }
    await db.chatRoomJoinRequest.upsert({
      where: { roomId_userId: { roomId: room.id, userId: user.id } },
      create: { roomId: room.id, userId: user.id, status: "pending" },
      update: { status: "pending" },
    });
    return NextResponse.json({ ok: true, status: "pending", roomId: room.id, roomName: room.name });
  }
  const memberCount = await db.chatRoomMember.count({ where: { roomId: room.id } });
  if (memberCount >= CHAT_ROOM_MEMBER_CAP)
    return NextResponse.json({ error: "This room is full." }, { status: 400 });
  await db.chatRoomMember.create({ data: { roomId: room.id, userId: user.id, role: "member" } });
  return NextResponse.json({ ok: true, status: "joined", roomId: room.id, roomName: room.name });
}
