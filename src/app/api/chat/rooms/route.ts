import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import {
  CHAT_ROOM_CREATE_LIMIT, CHAT_ROOM_JOIN_LIMIT,
  validateChatRoomDescription, validateChatRoomJoinRule, validateChatRoomName,
} from "@/lib/chatRooms";
import { roomView, uniqueChatRoomCode } from "@/lib/chatRooms.server";

/** Private rooms the student belongs to (created + joined),
 * plus their pending join requests. Rooms are never listed
 * publicly — only memberships and own requests appear. */
export async function GET() {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const db = prisma;
  const memberships = await db.chatRoomMember.findMany({
    where: { userId: user.id, room: { kind: "group" } },
    include: { room: true },
    orderBy: { joinedAt: "asc" },
  }).catch(() => []);
  // Grouped counts: two queries total instead of two per room.
  const roomIds = memberships.map((m) => m.roomId);
  const [memberGroups, unreadGroups] = roomIds.length === 0 ? [[], []] : await Promise.all([
    db.chatRoomMember.groupBy({
      by: ["roomId"], where: { roomId: { in: roomIds } }, _count: { _all: true },
    }).catch(() => []),
    db.chatMessage.groupBy({
      by: ["roomId"],
      where: {
        deletedAt: null, userId: { not: user.id },
        OR: memberships.map((m) => ({
          roomId: m.roomId, createdAt: { gt: m.lastReadAt },
        })),
      },
      _count: { _all: true },
    }).catch(() => []),
  ]);
  const memberCountByRoom = new Map(memberGroups.map((g) => [g.roomId, g._count._all]));
  const unreadByRoom = new Map(unreadGroups.map((g) => [g.roomId, Math.min(g._count._all, 100)]));
  const rooms = memberships.map((m) =>
    roomView(m, memberCountByRoom.get(m.roomId) ?? 0, unreadByRoom.get(m.roomId) ?? 0));
  const requests = await db.chatRoomJoinRequest.findMany({
    where: { userId: user.id, status: "pending" },
    include: { room: { select: { id: true, name: true } } },
    orderBy: { createdAt: "asc" },
  }).catch(() => []);
  return NextResponse.json({
    rooms,
    pendingRequests: requests.map((r) => ({ roomId: r.roomId, roomName: r.room.name })),
    limits: { create: CHAT_ROOM_CREATE_LIMIT, join: CHAT_ROOM_JOIN_LIMIT },
  });
}

/** Create a private room; the creator becomes its owner. */
export async function POST(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }); }
  const raw = input as { name?: unknown; description?: unknown; joinRule?: unknown } | null;
  const name = validateChatRoomName(raw?.name);
  if (!name.ok) return NextResponse.json({ error: name.error }, { status: 400 });
  const description = validateChatRoomDescription(raw?.description);
  if (!description.ok) return NextResponse.json({ error: description.error }, { status: 400 });
  const joinRule = validateChatRoomJoinRule(raw?.joinRule ?? "free");
  if (!joinRule.ok) return NextResponse.json({ error: joinRule.error }, { status: 400 });
  const db = prisma;
  const [owned, joined] = await Promise.all([
    db.chatRoom.count({ where: { ownerId: user.id, kind: "group" } }),
    db.chatRoomMember.count({ where: { userId: user.id, room: { kind: "group" } } }),
  ]);
  if (owned >= CHAT_ROOM_CREATE_LIMIT)
    return NextResponse.json(
      { error: `You can create at most ${CHAT_ROOM_CREATE_LIMIT} private rooms.` }, { status: 400 });
  if (joined >= CHAT_ROOM_JOIN_LIMIT)
    return NextResponse.json(
      { error: `You are already in ${CHAT_ROOM_JOIN_LIMIT} private rooms — leave one first.` },
      { status: 400 });
  const room = await db.chatRoom.create({
    data: {
      name: name.value, description: description.value,
      joinRule: joinRule.value, joinCode: await uniqueChatRoomCode(),
      ownerId: user.id,
      members: { create: { userId: user.id, role: "owner" } },
    },
  });
  return NextResponse.json({
    ok: true,
    room: {
      id: room.id, name: room.name, description: room.description,
      joinRule: room.joinRule, active: true, myRole: "owner",
      memberCount: 1, unread: 0, joinCode: room.joinCode,
    },
  });
}
