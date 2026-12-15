import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import {
  canAdministerRoom, isChatRoomAdmin,
  validateChatRoomDescription, validateChatRoomJoinRule, validateChatRoomName,
} from "@/lib/chatRooms";
import { getRoomMembership, roomView, uniqueChatRoomCode } from "@/lib/chatRooms.server";

/** One private room for its members: details, member list,
 * and (room admins only) pending join requests + join code.
 * Non-members get 403 and learn nothing about the room. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await params;
  const membership = await getRoomMembership(id, user.id);
  if (!membership) return NextResponse.json({ error: "You are not a member of this room." }, { status: 403 });
  if (membership.room.kind === "dm")
    return NextResponse.json({ error: "Direct chats are managed from your Inbox." }, { status: 403 });
  const db = prisma;
  const members = await db.chatRoomMember.findMany({
    where: { roomId: id },
    include: { user: { select: { name: true } } },
    orderBy: { joinedAt: "asc" },
  });
  const admin = isChatRoomAdmin(membership.role);
  const requests = admin ? await db.chatRoomJoinRequest.findMany({
    where: { roomId: id, status: "pending" },
    include: { user: { select: { name: true } } },
    orderBy: { createdAt: "asc" },
  }) : [];
  return NextResponse.json({
    room: roomView(membership, members.length),
    members: members.map((m) => ({
      userId: m.userId, name: m.user.name, role: m.role, mine: m.userId === user.id,
    })),
    requests: requests.map((r) => ({ userId: r.userId, name: r.user.name })),
  });
}

/** Room settings, owner/admins only: name, description,
 * joining rule, lock/unlock group, reset join code.
 * Changing free -> request never removes existing members. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await params;
  const membership = await getRoomMembership(id, user.id);
  if (!membership) return NextResponse.json({ error: "You are not a member of this room." }, { status: 403 });
  if (membership.room.kind === "dm")
    return NextResponse.json({ error: "Direct chats are managed from your Inbox." }, { status: 403 });
  if (!canAdministerRoom(membership.role))
    return NextResponse.json({ error: "Only a room admin can change room settings." }, { status: 403 });
  let input: unknown;
  try { input = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }); }
  const raw = input as {
    name?: unknown; description?: unknown; joinRule?: unknown;
    active?: unknown; resetCode?: unknown;
  } | null;
  const data: Record<string, unknown> = {};
  if (raw?.name !== undefined) {
    const name = validateChatRoomName(raw.name);
    if (!name.ok) return NextResponse.json({ error: name.error }, { status: 400 });
    data.name = name.value;
  }
  if (raw?.description !== undefined) {
    const description = validateChatRoomDescription(raw.description);
    if (!description.ok) return NextResponse.json({ error: description.error }, { status: 400 });
    data.description = description.value;
  }
  if (raw?.joinRule !== undefined) {
    const joinRule = validateChatRoomJoinRule(raw.joinRule);
    if (!joinRule.ok) return NextResponse.json({ error: joinRule.error }, { status: 400 });
    data.joinRule = joinRule.value;
  }
  if (raw?.active !== undefined) {
    if (typeof raw.active !== "boolean")
      return NextResponse.json({ error: "Invalid room state." }, { status: 400 });
    data.active = raw.active;
  }
  if (raw?.resetCode === true) data.joinCode = await uniqueChatRoomCode();
  if (Object.keys(data).length === 0)
    return NextResponse.json({ error: "Nothing to change." }, { status: 400 });
  const room = await prisma.chatRoom.update({ where: { id }, data });
  const memberCount = await prisma.chatRoomMember.count({ where: { roomId: id } });
  return NextResponse.json({
    ok: true,
    room: roomView({ ...membership, room }, memberCount),
  });
}

/** Delete the group permanently, owner/admins only. Members,
 * requests and messages cascade away; the code stops working. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await params;
  const membership = await getRoomMembership(id, user.id);
  if (!membership) return NextResponse.json({ error: "You are not a member of this room." }, { status: 403 });
  if (membership.room.kind === "dm")
    return NextResponse.json({ error: "Direct chats are managed from your Inbox." }, { status: 403 });
  if (!canAdministerRoom(membership.role))
    return NextResponse.json({ error: "Only a room admin can delete this room." }, { status: 403 });
  await prisma.chatRoom.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
