import { prisma } from "@/lib/prisma";
import { isAdminEmail } from "@/lib/admin";
import { getRoomMembership } from "@/lib/chatRooms.server";
import { canDirectChat, dmOtherMember } from "@/lib/chatFriends.server";
import {
  canPinChatMessage, chatPinScopeKey, chatPinnedView,
  type ChatPinScopeKind, type ChatPinnedView,
} from "@/lib/chatPin";

/** Server side of pinned messages. One pin per scope
 * (public / private room / DM thread). Membership and
 * friendship are re-checked on every pin read/write, so
 * removed members and blocked/unfriended students cannot
 * see or change a pin. Pinning sends no push and touches
 * no read state, so badges are unaffected. */

export type ChatPinAccess =
  | { ok: true; scopeKey: string; scopeKind: ChatPinScopeKind; canPin: boolean }
  | { ok: false; error: string; status: number };

export async function resolveChatPinAccess(input: {
  userId: string;
  userEmail: string;
  roomId: string | null;
}): Promise<ChatPinAccess> {
  const { userId, roomId } = input;
  const ban = prisma
    ? await prisma.chatBan.findUnique({
        where: { userId }, select: { id: true },
      }).catch(() => null)
    : null;
  const banned = Boolean(ban);
  const isPlatformAdmin = isAdminEmail(input.userEmail);
  if (!roomId) {
    return {
      ok: true,
      scopeKey: chatPinScopeKey(null),
      scopeKind: "public",
      canPin: canPinChatMessage({ scopeKind: "public", isPlatformAdmin, banned }),
    };
  }
  const membership = await getRoomMembership(roomId, userId);
  if (!membership)
    return { ok: false, error: "You are not a member of this room.", status: 403 };
  if (membership.room.kind === "dm") {
    const other = await dmOtherMember(roomId, userId);
    if (!other || !(await canDirectChat(userId, other.userId)))
      return { ok: false, error: "You can only message friends. Send a friend request first.", status: 403 };
    return {
      ok: true,
      scopeKey: chatPinScopeKey(roomId),
      scopeKind: "dm",
      canPin: canPinChatMessage({ scopeKind: "dm", isPlatformAdmin, roomRole: membership.role, banned }),
    };
  }
  return {
    ok: true,
    scopeKey: chatPinScopeKey(roomId),
    scopeKind: "group",
    canPin: canPinChatMessage({ scopeKind: "group", isPlatformAdmin, roomRole: membership.role, banned }),
  };
}

/** Current pin for a scope the caller already has access
 * to. A pin whose message was deleted (or moved scope) is
 * removed and reported as no pin — content never leaks. */
export async function getChatPinned(
  roomId: string | null,
): Promise<ChatPinnedView | null> {
  if (!prisma) return null;
  const scopeKey = chatPinScopeKey(roomId);
  const pin = await prisma.chatPin.findUnique({
    where: { scopeKey },
    select: {
      messageId: true,
      pinnedBy: { select: { name: true } },
      message: {
        select: {
          id: true, body: true, roomId: true, imageType: true,
          voiceType: true, voiceDuration: true, fileName: true,
          deletedAt: true, isBot: true,
          user: { select: { name: true } },
        },
      },
    },
  }).catch(() => null);
  if (!pin) return null;
  const view = chatPinnedView(
    { messageId: pin.messageId, pinnedByName: pin.pinnedBy?.name },
    pin.message ? { ...pin.message, name: pin.message.user.name } : null,
    roomId,
  );
  if (!view) {
    // Deleted/cross-scope pin: clean it up so the bar and
    // the row disappear together.
    await prisma.chatPin.deleteMany({ where: { scopeKey } }).catch(() => {});
    return null;
  }
  return view;
}
