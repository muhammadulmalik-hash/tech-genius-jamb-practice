/** Chatroom rules shared by the API and its tests. */
import { sniffProfilePictureType, type ProfilePictureType } from "./profilePicture";
export const CHAT_MAX_LENGTH = 500;
/** Platform admin may drop lengthy messages (owner's rule):
 * 10,000 characters sanity cap in public/private/DM. */
export const CHAT_ADMIN_MAX_LENGTH = 10_000;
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
  /** Quoted original was a voice note. */
  hasVoice?: boolean;
  /** Quoted original was a Tech Genius Bot message. */
  isBot?: boolean;
};

/** A message as the chatroom page displays it. */
export type ChatMessageView = {
  id: string; body: string; name: string; mine: boolean; createdAt: string; hasImage?: boolean;
  /** Scope the message belongs to: null = public chatroom,
   * a room id = that private room. The client filters on
   * this so a late poll response from one view can never
   * sync another view's messages into the open one. */
  roomId?: string | null;
  /** Voice note attachment (public + private rooms). */
  voice?: { duration: number };
  /** Private-room file attachment (download, never inline). */
  file?: { name: string; type: string; size: number; sizeLabel: string };
  /** Author id, sent only to admins so they can ban from a message. */
  authorId?: string;
  /** Quoted original when this message is a reply. */
  replyTo?: ChatQuoteView | null;
  /** Tech Genius Bot message: UI shows a BOT label. */
  isBot?: boolean;
  /** DM read ticks for my messages: sent/delivered/read. */
  readState?: "sent" | "delivered" | "read";
};

export const CHAT_DELETED_QUOTE = "This message was deleted";
export const CHAT_QUOTE_EXCERPT_MAX = 140;

/**
 * Quote data for a reply. A deleted (or missing) original is
 * fully redacted: no author, no text, no image — only the
 * deleted note, so replies never leak removed content.
 */
export function chatQuoteView(original: {
  id: string; body: string; imageType: string | null; voiceType?: string | null; deletedAt: Date | null; name: string; isBot?: boolean;
} | null | undefined): ChatQuoteView {
  if (!original || original.deletedAt)
    return { id: original?.id ?? "", name: "", excerpt: CHAT_DELETED_QUOTE, hasImage: false, deleted: true };
  const text = original.body.replace(/\s+/g, " ").trim();
  const excerpt = text
    ? (text.length > CHAT_QUOTE_EXCERPT_MAX ? `${text.slice(0, CHAT_QUOTE_EXCERPT_MAX)}…` : text)
    : original.voiceType ? "Voice note" : "Image";
  return { id: original.id, name: original.name, excerpt, hasImage: Boolean(original.imageType), ...(original.voiceType ? { hasVoice: true } : {}), deleted: false, ...(original.isBot ? { isBot: true } : {}) };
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
  scope?: string | null,
): ChatMessageView[] {
  const deleted = new Set(deletedIds);
  const byId = new Map<string, ChatMessageView>();
  // Scope guard (2026-12-15 leak): when a scope is given —
  // null for public, a room id for a private room — only
  // messages belonging to that exact scope may enter or
  // stay on screen. Public messages can never merge into a
  // private room, private into public, or room into room,
  // even if a stale poll response arrives after switching.
  const inScope = (m: ChatMessageView) =>
    scope === undefined || (m.roomId ?? null) === scope;
  for (const m of existing) if (!deleted.has(m.id) && inScope(m)) byId.set(m.id, m);
  for (const m of incoming) if (!deleted.has(m.id) && inScope(m)) byId.set(m.id, m);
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

/** Tidy a chat body: collapse runs of spaces/tabs and excess
 * blank lines, but PRESERVE line breaks so a lengthy admin
 * message keeps its paragraphs. */
export function normalizeChatBody(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function validateChatMessage(
  input: unknown,
  options: { allowLinksAndPhones?: boolean; isAdmin?: boolean } = {},
): ChatValidation {
  const raw = (input as { body?: unknown } | null)?.body;
  if (typeof raw !== "string") return { ok: false, error: "Write a message first." };
  const body = normalizeChatBody(raw);
  if (!body) return { ok: false, error: "Write a message first." };
  const maxLength = options.isAdmin ? CHAT_ADMIN_MAX_LENGTH : CHAT_MAX_LENGTH;
  if (body.length > maxLength)
    return { ok: false, error: `Keep it under ${maxLength.toLocaleString("en-NG")} characters.` };
  // Link spam / scam bait: no web addresses or phone-number
  // runs in the PUBLIC chatroom. Private rooms allow both
  // (owner's rule) — members chose to be there.
  if (!options.allowLinksAndPhones) {
    if (/https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|xyz|top|click|link)\b/i.test(body))
      return { ok: false, error: "Links are not allowed in the chatroom." };
    if (/(?:\+?\d[\s-]?){10,}/.test(body))
      return { ok: false, error: "Phone numbers are not allowed in the chatroom." };
  }
  return { ok: true, body };
}

export const CHAT_MAX_IMAGE_BYTES = 2 * 1024 * 1024;
/** Admin announcement sanity cap (was 500): lengthy allowed. */
export const CHAT_ANNOUNCEMENT_MAX_LENGTH = 5_000;
export const CHAT_ANNOUNCEMENT_ID = "chatroom";

/** Images only (JPG/PNG/WebP), max 2MB, magic bytes checked. */
export function validateChatImage(bytes: Uint8Array): { ok: true; type: ProfilePictureType } | { ok: false; error: string } {
  if (bytes.length === 0) return { ok: false, error: "Choose an image first." };
  if (bytes.length > CHAT_MAX_IMAGE_BYTES) return { ok: false, error: "Image is too large — choose one under 2 MB." };
  const type = sniffProfilePictureType(bytes);
  if (!type) return { ok: false, error: "Only JPG, PNG or WebP images are allowed." };
  return { ok: true, type };
}

export const CHAT_MAX_VOICE_BYTES = 25 * 1024 * 1024;
export const CHAT_MAX_VOICE_SECONDS = 600;

/** Sniff a recorded voice note by magic bytes. MediaRecorder
 * produces WebM/Opus (Chrome/Android) or MP4/M4A (Safari);
 * Ogg/Opus and MP3 are accepted too. Anything else — a renamed
 * image, APK, HTML — is refused, whatever the client claims. */
export function sniffChatVoiceType(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null;
  const ascii = (from: number, to: number) =>
    String.fromCharCode(...bytes.slice(from, to));
  // WebM/Matroska EBML header.
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3)
    return "audio/webm";
  if (ascii(0, 4) === "OggS") return "audio/ogg";
  // MP4/M4A: size + "ftyp" box.
  if (ascii(4, 8) === "ftyp") return "audio/mp4";
  if (ascii(0, 3) === "ID3" || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0))
    return "audio/mpeg";
  return null;
}

/** Voice note: max 10 minutes, max 25 MB, real audio bytes. */
export function validateChatVoice(
  bytes: Uint8Array, durationSeconds: unknown,
): { ok: true; type: string; duration: number } | { ok: false; error: string } {
  if (bytes.length === 0) return { ok: false, error: "Record a voice note first." };
  if (bytes.length > CHAT_MAX_VOICE_BYTES)
    return { ok: false, error: "Voice note is too large — keep it under 25 MB." };
  const duration = typeof durationSeconds === "string" ? Number(durationSeconds) : durationSeconds;
  if (typeof duration !== "number" || !Number.isFinite(duration) || duration < 1)
    return { ok: false, error: "That voice note was too short. Record again." };
  if (duration > CHAT_MAX_VOICE_SECONDS)
    return { ok: false, error: "Voice notes can be up to 10 minutes." };
  const type = sniffChatVoiceType(bytes);
  if (!type) return { ok: false, error: "That recording is not a supported voice note." };
  return { ok: true, type, duration: Math.round(duration) };
}

/** Deleted (or voiceless) messages serve no voice note. */
export function chatVoiceAccessible(message: { deletedAt: Date | null; voiceType: string | null } | null): boolean {
  return Boolean(message && !message.deletedAt && message.voiceType);
}

/** Caption may be empty only when an image is attached. */
export function validateChatCaption(
  raw: unknown, hasImage: boolean,
  options: { allowLinksAndPhones?: boolean; isAdmin?: boolean } = {},
): ChatValidation {
  if (typeof raw !== "string" || !raw.trim()) {
    return hasImage ? { ok: true, body: "" } : { ok: false, error: "Write a message first." };
  }
  return validateChatMessage({ body: raw }, options);
}

/** Admin announcement: plain text, length-limited, exempt from
 * student link/phone spam rules, rendered escaped by React. */
export function validateChatAnnouncement(input: unknown): ChatValidation {
  const raw = (input as { body?: unknown } | null)?.body;
  if (typeof raw !== "string") return { ok: false, error: "Write the announcement first." };
  const body = normalizeChatBody(raw);
  if (!body) return { ok: false, error: "Write the announcement first." };
  if (body.length > CHAT_ANNOUNCEMENT_MAX_LENGTH)
    return { ok: false, error: `Keep the announcement under ${CHAT_ANNOUNCEMENT_MAX_LENGTH.toLocaleString("en-NG")} characters.` };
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

/** Header badge poll: light enough to run on every page. */
// Header badge poll: 60s keeps the badge fresh enough
// while cutting unread-check database operations by 67%.
export const CHAT_UNREAD_POLL_MS = 60_000;
/** Badge display cap: counts above this show as "99+". */
export const CHAT_UNREAD_BADGE_MAX = 99;

/** Red badge label, or null when there is nothing unread. */
export function formatChatUnreadBadge(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  return count > CHAT_UNREAD_BADGE_MAX ? `${CHAT_UNREAD_BADGE_MAX}+` : String(Math.floor(count));
}

/**
 * Unread = other students' live messages after the reader's
 * last-read point. Own messages never badge their sender and
 * deleted messages do not count. A null read point means the
 * student has never opened the chatroom (e.g. a brand-new
 * account): every available message from other students is
 * unread, so the badge shows there are messages to check.
 * The API mirrors this with an indexed query capped at 100
 * rows (enough for the 99+ badge).
 */
export function countChatUnread(
  messages: { userId: string; deletedAt: Date | null; createdAt: Date }[],
  userId: string,
  lastReadAt: Date | null,
): number {
  return messages.filter(
    (m) => m.userId !== userId && !m.deletedAt &&
      (lastReadAt === null || m.createdAt.getTime() > lastReadAt.getTime()),
  ).length;
}

/** A new/changed announcement also badges (+1) until the
 * chatroom is opened — except for the admin who posted it.
 * A null read point (never opened the chatroom) means any
 * current announcement is unseen. */
export function chatAnnouncementUnread(
  announcement: { updatedAt: Date; updatedById: string | null } | null | undefined,
  userId: string,
  announcementReadAt: Date | null,
): boolean {
  return Boolean(
    announcement &&
    announcement.updatedById !== userId &&
    (announcementReadAt === null ||
      announcement.updatedAt.getTime() > announcementReadAt.getTime()),
  );
}

export type ChatReadMark = { through: Date | null; announcementThrough: Date | null };

/** Shape-check a mark-read request; future dates clamp to now
 * so a skewed phone clock cannot hide future messages. */
export function validateChatReadMark(
  input: unknown,
  now: Date = new Date(),
): { ok: true; mark: ChatReadMark } | { ok: false; error: string } {
  const raw = input as { through?: unknown; announcementThrough?: unknown } | null;
  const parse = (value: unknown): Date | null | undefined => {
    if (value === null || value === undefined || value === "") return null;
    if (typeof value !== "string") return undefined;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return undefined;
    return date.getTime() > now.getTime() ? now : date;
  };
  const through = parse(raw?.through);
  const announcementThrough = parse(raw?.announcementThrough);
  if (through === undefined || announcementThrough === undefined || (!through && !announcementThrough))
    return { ok: false, error: "Could not mark the chatroom as read." };
  return { ok: true, mark: { through, announcementThrough } };
}

/**
 * Apply a mark-read: each point only ever moves forward, so a
 * stale tab marking an older point cannot resurrect a badge
 * the student already cleared. Missing fields keep their
 * existing point; a first-ever mark (the student opening the
 * chatroom) baselines missing fields at now.
 */
export function nextChatReadState(
  existing: { lastReadAt: Date; announcementReadAt: Date } | null,
  mark: ChatReadMark,
  now: Date = new Date(),
): { lastReadAt: Date; announcementReadAt: Date } {
  const later = (a: Date, b: Date | null) => (b && b.getTime() > a.getTime() ? b : a);
  return {
    lastReadAt: later(existing?.lastReadAt ?? now, mark.through),
    announcementReadAt: later(existing?.announcementReadAt ?? now, mark.announcementThrough),
  };
}
