import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { isChatRoomAdmin } from "@/lib/chatRooms";

/** Server helpers for private chat rooms. Every read/write
 * goes through a membership check: non-members cannot see
 * a room, its messages, its members or its files. The
 * platform admin moderates reported messages from the
 * secret admin instead of reading rooms directly. */

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function generateChatRoomCode(): string {
  const bytes = randomBytes(8);
  return [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

export async function uniqueChatRoomCode(): Promise<string> {
  if (!prisma) return generateChatRoomCode();
  for (let i = 0; i < 10; i++) {
    const code = generateChatRoomCode();
    const taken = await prisma.chatRoom.findUnique({
      where: { joinCode: code }, select: { id: true },
    }).catch(() => null);
    if (!taken) return code;
  }
  return generateChatRoomCode();
}

export type RoomMembership = {
  id: string; roomId: string; userId: string; role: string;
  joinedAt: Date; lastReadAt: Date;
  room: {
    id: string; name: string; description: string; joinRule: string;
    joinCode: string; ownerId: string; active: boolean; createdAt: Date;
    kind: string; dmPairKey: string | null;
  };
};

export async function getRoomMembership(
  roomId: string, userId: string,
): Promise<RoomMembership | null> {
  if (!prisma || !roomId || roomId.length > 100) return null;
  return prisma.chatRoomMember.findUnique({
    where: { roomId_userId: { roomId, userId } },
    include: { room: true },
  }).catch(() => null);
}

/** Room as its members see it. The join code is admin-only
 * data: plain members cannot leak a fresh invite. */
export function roomView(membership: RoomMembership, memberCount: number, unread = 0) {
  const room = membership.room;
  return {
    id: room.id,
    name: room.name,
    description: room.description,
    joinRule: room.joinRule,
    active: room.active,
    kind: room.kind,
    myRole: membership.role,
    memberCount,
    unread,
    ...(isChatRoomAdmin(membership.role) ? { joinCode: room.joinCode } : {}),
  };
}
