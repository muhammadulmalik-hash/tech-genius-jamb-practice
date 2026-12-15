/** Inbox friends + direct-message rules shared by API/tests.
 * A DM thread is a two-member ChatRoom with kind="dm", so the
 * proven private-room message engine (files, voice notes,
 * replies, reports, scope isolation) carries direct chats.
 * Only accepted friends may open or send in a DM thread. */

export const FRIEND_REREQUEST_COOLDOWN_MS = 24 * 60 * 60 * 1000;
/** Friend-request spam brake: max new requests per hour. */
export const FRIEND_REQUEST_HOURLY_LIMIT = 10;
export const TYPING_FRESH_MS = 6_000;

export type FriendshipStatus = "none" | "pending-outgoing" | "pending-incoming" | "friends" | "declined";

/** Canonical pair key so A-B and B-A are one friendship/thread. */
export function chatPairKey(a: string, b: string): string {
  return [a, b].sort().join(":");
}

export function friendshipStatusFor(
  row: { requesterId: string; addresseeId: string; status: string } | null | undefined,
  userId: string,
): FriendshipStatus {
  if (!row) return "none";
  if (row.status === "accepted") return "friends";
  if (row.status === "declined") return "declined";
  if (row.status === "pending")
    return row.requesterId === userId ? "pending-outgoing" : "pending-incoming";
  return "none";
}

/** Declined requester waits 24h before asking again. The
 * student who declined may send a fresh request at once. */
export function friendRerequestCooldownLeftMs(
  row: { requesterId: string; status: string; declinedAt: Date | null } | null | undefined,
  userId: string,
  nowMs: number = Date.now(),
): number {
  if (!row || row.status !== "declined" || row.requesterId !== userId || !row.declinedAt)
    return 0;
  return Math.max(0, row.declinedAt.getTime() + FRIEND_REREQUEST_COOLDOWN_MS - nowMs);
}

export function canSendFriendRequest(input: {
  selfId: string; targetId: string;
  status: FriendshipStatus;
  blockedEitherWay: boolean;
  cooldownLeftMs: number;
  requestsLastHour: number;
}): { ok: true } | { ok: false; error: string; status: number } {
  if (input.selfId === input.targetId)
    return { ok: false, error: "You cannot add yourself as a friend.", status: 400 };
  if (input.blockedEitherWay)
    return { ok: false, error: "You cannot send a friend request to this student.", status: 403 };
  if (input.status === "friends")
    return { ok: false, error: "You are already friends.", status: 409 };
  if (input.status === "pending-outgoing")
    return { ok: false, error: "Your friend request is already pending.", status: 409 };
  if (input.status === "pending-incoming")
    return { ok: false, error: "This student already sent you a request — accept it in your Inbox.", status: 409 };
  if (input.cooldownLeftMs > 0) {
    const hours = Math.ceil(input.cooldownLeftMs / (60 * 60 * 1000));
    return { ok: false, error: `Your last request was declined. You can ask again in about ${hours} hour${hours === 1 ? "" : "s"}.`, status: 429 };
  }
  if (input.requestsLastHour >= FRIEND_REQUEST_HOURLY_LIMIT)
    return { ok: false, error: "Too many friend requests. Wait a while before sending more.", status: 429 };
  return { ok: true };
}

/** Only accepted, unblocked friends may read/send a DM. */
export function canUseDirectChat(status: FriendshipStatus, blockedEitherWay: boolean): boolean {
  return status === "friends" && !blockedEitherWay;
}

export type DmReadState = "sent" | "delivered" | "read";

/** WhatsApp-style ticks for my DM message: read once the
 * friend opened the thread past it, delivered once their
 * app has polled the inbox/thread since it was sent. */
export function dmReadState(input: {
  createdAt: Date;
  friendLastReadAt: Date | null | undefined;
  friendLastSeenAt: Date | null | undefined;
}): DmReadState {
  if (input.friendLastReadAt && input.friendLastReadAt.getTime() >= input.createdAt.getTime())
    return "read";
  if (input.friendLastSeenAt && input.friendLastSeenAt.getTime() >= input.createdAt.getTime())
    return "delivered";
  return "sent";
}

export function isTypingFresh(typingAt: Date | null | undefined, nowMs: number = Date.now()): boolean {
  return Boolean(typingAt && nowMs - typingAt.getTime() < TYPING_FRESH_MS);
}

/** Last-message preview for the inbox chat list. */
export function dmPreview(message: {
  body: string; imageType: string | null; voiceType: string | null;
  fileName: string | null; mine: boolean;
} | null | undefined): string {
  if (!message) return "Say hello to start the conversation";
  const text = message.body.replace(/\s+/g, " ").trim();
  const core = text
    ? (text.length > 60 ? `${text.slice(0, 60)}…` : text)
    : message.voiceType ? "🎙 Voice note"
    : message.imageType ? "📷 Photo"
    : message.fileName ? `📎 ${message.fileName}` : "Message";
  return message.mine ? `You: ${core}` : core;
}
