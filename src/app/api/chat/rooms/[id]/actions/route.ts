import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import {
  CHAT_ROOM_JOIN_LIMIT, CHAT_ROOM_MEMBER_CAP,
  canManageRoomMember, isChatRoomAdmin, nextRoomOwner,
} from "@/lib/chatRooms";
import { getRoomMembership } from "@/lib/chatRooms.server";

/** Member management inside one private room:
 * leave (owner passes to oldest admin/member; last member
 * leaving deletes the room), remove, promote, demote, and
 * accept/reject join requests. Room admins only, except
 * leaving, which any member may do. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await params;
  const membership = await getRoomMembership(id, user.id);
  if (!membership) return NextResponse.json({ error: "You are not a member of this room." }, { status: 403 });
  if (membership.room.kind === "dm")
    return NextResponse.json({ error: "Direct chats are managed from your Inbox." }, { status: 403 });
  let input: unknown;
  try { input = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }); }
  const raw = input as { action?: unknown; userId?: unknown } | null;
  const action = raw?.action;
  const targetId = typeof raw?.userId === "string" ? raw.userId : "";
  const db = prisma;

  if (action === "leave") {
    const members = await db.chatRoomMember.findMany({
      where: { roomId: id }, orderBy: { joinedAt: "asc" },
    });
    if (members.length <= 1) {
      await db.chatRoom.delete({ where: { id } }).catch(() => {});
      return NextResponse.json({ ok: true, left: true, roomDeleted: true });
    }
    await db.$transaction(async (tx) => {
      if (membership.role === "owner") {
        const next = nextRoomOwner(members, user.id);
        if (next) {
          await tx.chatRoomMember.update({
            where: { id: next.id }, data: { role: "owner" },
          });
          await tx.chatRoom.update({ where: { id }, data: { ownerId: next.userId } });
        }
      }
      await tx.chatRoomMember.delete({ where: { id: membership.id } });
    });
    return NextResponse.json({ ok: true, left: true });
  }

  if (action === "accept" || action === "reject") {
    if (!isChatRoomAdmin(membership.role))
      return NextResponse.json({ error: "Only a room admin can decide join requests." }, { status: 403 });
    const joinRequest = await db.chatRoomJoinRequest.findUnique({
      where: { roomId_userId: { roomId: id, userId: targetId } },
    });
    if (!joinRequest || joinRequest.status !== "pending")
      return NextResponse.json({ error: "That join request is no longer pending." }, { status: 404 });
    if (action === "reject") {
      await db.chatRoomJoinRequest.update({
        where: { id: joinRequest.id }, data: { status: "rejected" },
      });
      return NextResponse.json({ ok: true, rejected: true });
    }
    // Locked group: admins can still accept join requests.
    const [memberCount, joined] = await Promise.all([
      db.chatRoomMember.count({ where: { roomId: id } }),
      db.chatRoomMember.count({ where: { userId: targetId, room: { kind: "group" } } }),
    ]);
    if (memberCount >= CHAT_ROOM_MEMBER_CAP)
      return NextResponse.json({ error: "This room is full." }, { status: 400 });
    if (joined >= CHAT_ROOM_JOIN_LIMIT)
      return NextResponse.json(
        { error: `That student is already in ${CHAT_ROOM_JOIN_LIMIT} private rooms.` },
        { status: 400 });
    await db.$transaction(async (tx) => {
      await tx.chatRoomMember.create({
        data: { roomId: id, userId: targetId, role: "member" },
      });
      await tx.chatRoomJoinRequest.delete({ where: { id: joinRequest.id } });
    });
    return NextResponse.json({ ok: true, accepted: true });
  }

  if (action === "remove" || action === "promote" || action === "demote") {
    const target = await db.chatRoomMember.findUnique({
      where: { roomId_userId: { roomId: id, userId: targetId } },
    });
    if (!target) return NextResponse.json({ error: "That student is not in this room." }, { status: 404 });
    if (!canManageRoomMember({
      actorRole: membership.role, actorId: user.id,
      targetRole: target.role, targetId, action,
    }))
      return NextResponse.json({ error: "You cannot do that to that member." }, { status: 403 });
    if (action === "remove") {
      await db.chatRoomMember.delete({ where: { id: target.id } });
    } else {
      await db.chatRoomMember.update({
        where: { id: target.id },
        data: { role: action === "promote" ? "admin" : "member" },
      });
    }
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown room action." }, { status: 400 });
}
