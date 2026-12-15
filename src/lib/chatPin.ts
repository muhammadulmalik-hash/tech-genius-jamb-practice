/** Pinned message rules (owner request 2026-12-15).
 * ONE pinned message per scope: the public chatroom, each
 * private room, and each Inbox DM thread. Pinning another
 * message replaces the previous pin in that scope. */

export type ChatPinScopeKind = "public" | "group" | "dm";

/** Storage key for a scope's single pin row. */
export function chatPinScopeKey(roomId: string | null | undefined): string {
  return roomId ? `room:${roomId}` : "public";
}

export type ChatPinnedView = {
  id: string;
  name: string;
  preview: string;
  kind: "text" | "image" | "voice" | "file";
  isBot?: boolean;
  pinnedByName?: string;
};

/**
 * Who may pin/unpin:
 * - Public chatroom: platform admin only.
 * - Private room: room owner/admin only.
 * - Inbox DM: either friend in the thread.
 * A platform-banned student may not pin/unpin anywhere
 * (they can still read a pin they are entitled to see).
 * Membership/friendship itself is checked server-side
 * before this rule is applied.
 */
export function canPinChatMessage(input: {
  scopeKind: ChatPinScopeKind;
  isPlatformAdmin: boolean;
  roomRole?: string | null;
  banned?: boolean;
}): boolean {
  if (input.banned) return false;
  if (input.scopeKind === "public") return input.isPlatformAdmin;
  if (input.scopeKind === "dm") return true;
  return input.roomRole === "owner" || input.roomRole === "admin";
}

export const CHAT_PIN_PREVIEW_MAX = 140;

/** Preview label for the pinned bar: caption/text when there
 * is any, otherwise the attachment kind (voice/image/file). */
export function chatPinPreview(message: {
  body: string;
  imageType?: string | null;
  voiceType?: string | null;
  voiceDuration?: number | null;
  fileName?: string | null;
}): { preview: string; kind: ChatPinnedView["kind"] } {
  const text = message.body.replace(/\s+/g, " ").trim();
  const kind: ChatPinnedView["kind"] = message.voiceType
    ? "voice"
    : message.fileName
      ? "file"
      : message.imageType
        ? "image"
        : "text";
  if (text)
    return {
      kind,
      preview: text.length > CHAT_PIN_PREVIEW_MAX
        ? `${text.slice(0, CHAT_PIN_PREVIEW_MAX)}…`
        : text,
    };
  if (kind === "voice") {
    const s = Math.max(0, Math.round(message.voiceDuration ?? 0));
    return { kind, preview: s > 0 ? `🎙 Voice note · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : "🎙 Voice note" };
  }
  if (kind === "file") return { kind, preview: `📎 ${message.fileName}` };
  if (kind === "image") return { kind, preview: "🖼 Image" };
  return { kind, preview: "Message" };
}

/**
 * Pinned bar data, or null when there is nothing safe to
 * show: no pin, the pinned message was deleted, or it sits
 * in a different scope than the one being read. Deleted
 * content is never leaked through the pin.
 */
export function chatPinnedView(
  pin: { messageId: string; pinnedByName?: string } | null | undefined,
  message: {
    id: string; body: string; roomId: string | null;
    imageType: string | null; voiceType: string | null;
    voiceDuration: number | null; fileName: string | null;
    deletedAt: Date | null; isBot: boolean; name: string;
  } | null | undefined,
  scopeRoomId: string | null,
): ChatPinnedView | null {
  if (!pin || !message || message.id !== pin.messageId) return null;
  if (message.deletedAt || message.roomId !== scopeRoomId) return null;
  const { preview, kind } = chatPinPreview(message);
  return {
    id: message.id,
    name: message.name,
    preview,
    kind,
    ...(message.isBot ? { isBot: true } : {}),
    ...(pin.pinnedByName ? { pinnedByName: pin.pinnedByName } : {}),
  };
}
