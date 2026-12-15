import { prisma } from "@/lib/prisma";
import { canUseDirectChat, chatPairKey, friendshipStatusFor } from "@/lib/chatFriends";
import { uniqueChatRoomCode } from "@/lib/chatRooms.server";

/** Server helpers for Inbox friends + DM threads. Every DM
 * read/write re-checks accepted friendship and blocks, so
 * unfriending/blocking closes the thread immediately. */

export type PersonView = {
  userId: string; name: string; course: string | null;
  hasPicture: boolean; pictureUpdatedAt: string | null;
};

export function personView(user: {
  id: string; name: string; course: string | null;
  profilePictureUpdatedAt: Date | null;
}): PersonView {
  // Never email/phone: name, course and photo only.
  return {
    userId: user.id, name: user.name, course: user.course,
    hasPicture: Boolean(user.profilePictureUpdatedAt),
    pictureUpdatedAt: user.profilePictureUpdatedAt?.toISOString() ?? null,
  };
}

export const PERSON_SELECT = {
  id: true, name: true, course: true, profilePictureUpdatedAt: true,
} as const;

export async function getFriendship(a: string, b: string) {
  if (!prisma) return null;
  return prisma.chatFriendship.findUnique({
    where: { pairKey: chatPairKey(a, b) },
  }).catch(() => null);
}

export async function isBlockedEitherWay(a: string, b: string): Promise<boolean> {
  if (!prisma) return false;
  const row = await prisma.chatBlock.findFirst({
    where: {
      OR: [
        { blockerId: a, blockedId: b },
        { blockerId: b, blockedId: a },
      ],
    },
    select: { id: true },
  }).catch(() => null);
  return Boolean(row);
}

/** May these two students use their DM thread right now? */
export async function canDirectChat(a: string, b: string): Promise<boolean> {
  const [friendship, blocked] = await Promise.all([
    getFriendship(a, b), isBlockedEitherWay(a, b),
  ]);
  return canUseDirectChat(friendshipStatusFor(friendship, a), blocked);
}

/** The pair's DM thread, created on first use (accept/open).
 * Membership rows for both friends; kind="dm" keeps it out
 * of the private-room list, limits and code joining. */
export async function ensureDmThread(a: string, b: string) {
  if (!prisma) return null;
  const pairKey = chatPairKey(a, b);
  const existing = await prisma.chatRoom.findUnique({
    where: { dmPairKey: pairKey }, select: { id: true },
  }).catch(() => null);
  if (existing) return existing;
  try {
    return await prisma.chatRoom.create({
      data: {
        name: "Direct message", description: "", joinRule: "request",
        joinCode: await uniqueChatRoomCode(), ownerId: a,
        kind: "dm", dmPairKey: pairKey,
        members: {
          create: [
            { userId: a, role: "member" },
            { userId: b, role: "member" },
          ],
        },
      },
      select: { id: true },
    });
  } catch {
    // Racing accept/open created it first.
    return prisma.chatRoom.findUnique({
      where: { dmPairKey: pairKey }, select: { id: true },
    }).catch(() => null);
  }
}

/** Other member of a DM thread, or null if not a DM of mine. */
export async function dmOtherMember(roomId: string, userId: string) {
  if (!prisma) return null;
  const room = await prisma.chatRoom.findUnique({
    where: { id: roomId }, select: { kind: true },
  }).catch(() => null);
  if (!room || room.kind !== "dm") return null;
  const members = await prisma.chatRoomMember.findMany({
    where: { roomId },
    select: {
      userId: true, lastReadAt: true, lastSeenAt: true, typingAt: true,
      user: { select: PERSON_SELECT },
    },
  }).catch(() => []);
  if (!members.some((m) => m.userId === userId)) return null;
  return members.find((m) => m.userId !== userId) ?? null;
}
