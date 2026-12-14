/** Chatroom rules shared by the API and its tests. */
import { sniffProfilePictureType, type ProfilePictureType } from "./profilePicture";
export const CHAT_MAX_LENGTH = 500;
export const CHAT_PAGE_SIZE = 100;
/** One message per user every 10 seconds (owner's rule). */
export const CHAT_COOLDOWN_MS = 10_000;

/**
 * Seconds the user must still wait before posting again, based
 * on when their last message was sent. 0 means they may post
 * now — including exactly 10 seconds after the last message.
 * The API passes the latest message even if it was deleted, so
 * deleting a message does not reset the wait.
 */
export function chatCooldownRetryAfterSeconds(
  lastMessageAt: Date | null | undefined,
  nowMs: number = Date.now(),
): number {
  if (!lastMessageAt) return 0;
  const remainingMs = lastMessageAt.getTime() + CHAT_COOLDOWN_MS - nowMs;
  return remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;
}

export type ChatValidation = { ok: true; body: string } | { ok: false; error: string };

/** Quoted original shown inside a reply (swipe-to-reply). */
export type ChatQuoteView = {
  id: string; name: string; excerpt: string; hasImage: boolean; deleted: boolean;
};

/** A message as the chatroom page displays it. */
export type ChatMessageView = {
  id: string; body: string; name: string; mine: boolean; createdAt: string; hasImage?: boolean;
  /** Author id, sent only to admins so they can ban from a message. */
  authorId?: string;
  /** Quoted original when this message is a reply. */
  replyTo?: ChatQuoteView | null;
};

export const CHAT_DELETED_QUOTE = "This message was deleted";
export const CHAT_QUOTE_EXCERPT_MAX = 140;

/**
 * Quote data for a reply. A deleted (or missing) original is
 * fully redacted: no author, no text, no image — only the
 * deleted note, so replies never leak removed content.
 */
export function chatQuoteView(original: {
  id: string; body: string; imageType: string | null; deletedAt: Date | null; name: string;
} | null | undefined): ChatQuoteView {
  if (!original || original.deletedAt)
    return { id: original?.id ?? "", name: "", excerpt: CHAT_DELETED_QUOTE, hasImage: false, deleted: true };
  const text = original.body.replace(/\s+/g, " ").trim();
  const excerpt = text
    ? (text.length > CHAT_QUOTE_EXCERPT_MAX ? `${text.slice(0, CHAT_QUOTE_EXCERPT_MAX)}…` : text)
    : "Image";
  return { id: original.id, name: original.name, excerpt, hasImage: Boolean(original.imageType), deleted: false };
}

/** Shape-check the reply target id sent by the composer. */
export function validateChatReplyTarget(raw: unknown):
  { ok: true; replyToId: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined || raw === "") return { ok: true, replyToId: null };
  if (typeof raw !== "string" || raw.length > 100)
    return { ok: false, error: "That message is no longer available to reply to." };
  return { ok: true, replyToId: raw };
}

/**
 * Split a newest-first query result fetched with one extra row
 * (pageSize + 1) into the page to show and whether older
 * messages remain beyond it. The extra row itself is not shown;
 * it only proves there is another older batch to load.
 */
export function splitChatPage<T>(rowsNewestFirst: T[], pageSize: number = CHAT_PAGE_SIZE): { rows: T[]; hasMore: boolean } {
  return { rows: rowsNewestFirst.slice(0, pageSize), hasMore: rowsNewestFirst.length > pageSize };
}

/**
 * Merge a freshly fetched batch (latest poll or an older batch)
 * into the messages already on screen, without dropping older
 * history the student loaded. Duplicates collapse by id (the
 * fresh copy wins), ids the server reports as recently deleted
 * are removed wherever they sit, and the result is in
 * chronological order (createdAt, then id as tie-break).
 */
export function mergeChatMessages(
  existing: ChatMessageView[],
  incoming: ChatMessageView[],
  deletedIds: string[] = [],
): ChatMessageView[] {
  const deleted = new Set(deletedIds);
  const byId = new Map<string, ChatMessageView>();
  for (const m of existing) if (!deleted.has(m.id)) byId.set(m.id, m);
  for (const m of incoming) if (!deleted.has(m.id)) byId.set(m.id, m);
  // A reply whose quoted original was just deleted must stop
  // showing its content, even if the reply itself is older
  // history outside the latest batch.
  for (const [id, m] of byId) {
    if (m.replyTo && !m.replyTo.deleted && deleted.has(m.replyTo.id))
      byId.set(id, { ...m, replyTo: { id: m.replyTo.id, name: "", excerpt: CHAT_DELETED_QUOTE, hasImage: false, deleted: true } });
  }
  return [...byId.values()].sort((a, b) =>
    a.createdAt === b.createdAt ? (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
      : (a.createdAt < b.createdAt ? -1 : 1));
}

export function validateChatMessage(input: unknown): ChatValidation {
  const raw = (input as { body?: unknown } | null)?.body;
  if (typeof raw !== "string") return { ok: false, error: "Write a message first." };
  const body = raw.replace(/\s+/g, " ").trim();
  if (!body) return { ok: false, error: "Write a message first." };
  if (body.length > CHAT_MAX_LENGTH)
    return { ok: false, error: `Keep it under ${CHAT_MAX_LENGTH} characters.` };
  // Link spam / scam bait: no web addresses or phone-number runs.
  if (/https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|xyz|top|click|link)\b/i.test(body))
    return { ok: false, error: "Links are not allowed in the chatroom." };
  if (/(?:\+?\d[\s-]?){10,}/.test(body))
    return { ok: false, error: "Phone numbers are not allowed in the chatroom." };
  return { ok: true, body };
}

export const CHAT_MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const CHAT_ANNOUNCEMENT_MAX_LENGTH = 500;
export const CHAT_ANNOUNCEMENT_ID = "chatroom";

/** Images only (JPG/PNG/WebP), max 2MB, magic bytes checked. */
export function validateChatImage(bytes: Uint8Array): { ok: true; type: ProfilePictureType } | { ok: false; error: string } {
  if (bytes.length === 0) return { ok: false, error: "Choose an image first." };
  if (bytes.length > CHAT_MAX_IMAGE_BYTES) return { ok: false, error: "Image is too large — choose one under 2 MB." };
  const type = sniffProfilePictureType(bytes);
  if (!type) return { ok: false, error: "Only JPG, PNG or WebP images are allowed." };
  return { ok: true, type };
}

/** Caption may be empty only when an image is attached. */
export function validateChatCaption(raw: unknown, hasImage: boolean): ChatValidation {
  if (typeof raw !== "string" || !raw.trim()) {
    return hasImage ? { ok: true, body: "" } : { ok: false, error: "Write a message first." };
  }
  return validateChatMessage({ body: raw });
}

/** Admin announcement: plain text, length-limited, exempt from
 * student link/phone spam rules, rendered escaped by React. */
export function validateChatAnnouncement(input: unknown): ChatValidation {
  const raw = (input as { body?: unknown } | null)?.body;
  if (typeof raw !== "string") return { ok: false, error: "Write the announcement first." };
  const body = raw.replace(/\s+/g, " ").trim();
  if (!body) return { ok: false, error: "Write the announcement first." };
  if (body.length > CHAT_ANNOUNCEMENT_MAX_LENGTH)
    return { ok: false, error: `Keep the announcement under ${CHAT_ANNOUNCEMENT_MAX_LENGTH} characters.` };
  return { ok: true, body };
}

/** Author deletes own message; admin deletes any; others report. */
export function canDeleteChatMessage(userId: string, isAdmin: boolean, messageUserId: string): boolean {
  return userId === messageUserId || isAdmin;
}

/** Deleted (or imageless) messages serve no image. */
export function chatImageAccessible(message: { deletedAt: Date | null; imageType: string | null } | null): boolean {
  return Boolean(message && !message.deletedAt && message.imageType);
}

export const CHAT_BANNED_MESSAGE =
  "You have been banned from posting in the chatroom for violating the rules.";

/** Banned students read and report, but cannot post or upload. */
export function canPostToChat(ban: { id: string } | null | undefined): boolean {
  return !ban;
}

/** Replying is posting: banned students cannot reply either. */
export function canReplyToChat(ban: { id: string } | null | undefined): boolean {
  return canPostToChat(ban);
}

/** Only an admin may ban, never themselves, never another admin. */
export function validateChatBanTarget(input: {
  actorId: string; actorIsAdmin: boolean; targetId: string; targetIsAdmin: boolean;
}): { ok: true } | { ok: false; error: string; status: number } {
  if (!input.actorIsAdmin) return { ok: false, error: "Only an admin can ban a user.", status: 403 };
  if (input.targetId === input.actorId) return { ok: false, error: "You cannot ban yourself.", status: 400 };
  if (input.targetIsAdmin) return { ok: false, error: "Admin accounts cannot be banned.", status: 400 };
  return { ok: true };
}

/** Optional ban reason shown to the banned student. */
export function validateChatBanReason(raw: unknown): { ok: true; reason: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined || raw === "") return { ok: true, reason: null };
  if (typeof raw !== "string") return { ok: false, error: "Invalid ban reason." };
  const reason = raw.replace(/\s+/g, " ").trim();
  if (!reason) return { ok: true, reason: null };
  if (reason.length > 300) return { ok: false, error: "Keep the ban reason under 300 characters." };
  return { ok: true, reason };
}
