/** Private chat room rules shared by the API and its tests.
 * Rooms are joined by room code only (no invite link), never
 * publicly listed. The creator is the room owner-admin. */

export const CHAT_ROOM_CREATE_LIMIT = 3;
export const CHAT_ROOM_JOIN_LIMIT = 10;
export const CHAT_ROOM_MEMBER_CAP = 200;
export const CHAT_ROOM_NAME_MAX = 60;
export const CHAT_ROOM_DESCRIPTION_MAX = 200;
/** A rejected join request may be re-sent after 24 hours. */
export const CHAT_ROOM_REREQUEST_COOLDOWN_MS = 24 * 60 * 60 * 1000;
/** Private-room file attachments: any type except APK.
 * Bytes live in the database like chat images, so the cap
 * is 10 MB — large enough for documents/audio/short video
 * without bloating every backup and query. */
export const CHAT_ROOM_FILE_MAX_BYTES = 10 * 1024 * 1024;

export type ChatRoomRole = "owner" | "admin" | "member";
export type ChatRoomJoinRule = "free" | "request";

export function isChatRoomAdmin(role: string | null | undefined): boolean {
  return role === "owner" || role === "admin";
}

type Validation = { ok: true; value: string } | { ok: false; error: string };

function spamCheck(text: string): string | null {
  if (/https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|xyz|top|click|link)\b/i.test(text))
    return "Links are not allowed here.";
  if (/(?:\+?\d[\s-]?){10,}/.test(text))
    return "Phone numbers are not allowed here.";
  return null;
}

export function validateChatRoomName(raw: unknown): Validation {
  if (typeof raw !== "string") return { ok: false, error: "Give the room a name." };
  const name = raw.replace(/\s+/g, " ").trim();
  if (!name) return { ok: false, error: "Give the room a name." };
  if (name.length > CHAT_ROOM_NAME_MAX)
    return { ok: false, error: `Keep the room name under ${CHAT_ROOM_NAME_MAX} characters.` };
  const spam = spamCheck(name);
  if (spam) return { ok: false, error: spam };
  return { ok: true, value: name };
}

export function validateChatRoomDescription(raw: unknown): Validation {
  if (raw === null || raw === undefined || raw === "") return { ok: true, value: "" };
  if (typeof raw !== "string") return { ok: false, error: "Invalid room description." };
  const description = raw.replace(/\s+/g, " ").trim();
  if (description.length > CHAT_ROOM_DESCRIPTION_MAX)
    return { ok: false, error: `Keep the description under ${CHAT_ROOM_DESCRIPTION_MAX} characters.` };
  const spam = spamCheck(description);
  if (spam) return { ok: false, error: spam };
  return { ok: true, value: description };
}

export function validateChatRoomJoinRule(raw: unknown):
  { ok: true; value: ChatRoomJoinRule } | { ok: false; error: string } {
  if (raw === "free" || raw === "request") return { ok: true, value: raw };
  return { ok: false, error: "Choose how people join: freely with the code, or by request." };
}

/** Join codes are typed by hand, so normalise case/spaces. */
export function normalizeChatRoomCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.toUpperCase().replace(/[\s-]/g, "");
  return /^[A-Z0-9]{6,12}$/.test(code) ? code : null;
}

/** Who may do what to whom inside a room. The owner can
 * remove/promote/demote anyone except themselves; admins
 * can remove plain members and promote them, but cannot
 * touch the owner or other admins; members manage nobody. */
export function canManageRoomMember(input: {
  actorRole: string | null | undefined;
  actorId: string;
  targetRole: string | null | undefined;
  targetId: string;
  action: "remove" | "promote" | "demote";
}): boolean {
  const { actorRole, actorId, targetRole, targetId, action } = input;
  if (!actorRole || !targetRole || actorId === targetId) return false;
  if (action === "demote") return actorRole === "owner" && targetRole === "admin";
  if (action === "promote")
    return isChatRoomAdmin(actorRole) && targetRole === "member";
  // remove
  if (actorRole === "owner") return targetRole !== "owner";
  if (actorRole === "admin") return targetRole === "member";
  return false;
}

/** Lock/delete/settings/request decisions: room
 * owner and admins. Plain members and non-members cannot. */
export function canAdministerRoom(role: string | null | undefined): boolean {
  return isChatRoomAdmin(role);
}

/** Locked group (active=false): only room admins post;
 * plain members read. Joining/requesting still works.
 * Platform ban is checked separately and overrides. */
export function canPostInRoom(active: boolean, role: string | null | undefined): boolean {
  return active || isChatRoomAdmin(role);
}

/** When the owner leaves, ownership passes to the oldest
 * remaining admin, else the oldest remaining member.
 * Returns null when nobody remains (room is deleted). */
export function nextRoomOwner<T extends { userId: string; role: string; joinedAt: Date }>(
  members: T[],
  leavingUserId: string,
): T | null {
  const rest = members
    .filter((m) => m.userId !== leavingUserId)
    .sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime());
  return rest.find((m) => m.role === "admin") ?? rest[0] ?? null;
}

/** Rejected requesters wait out the cooldown before asking
 * again; pending requests simply stay pending. */
export function chatRoomRequestCooldownLeftMs(
  request: { status: string; updatedAt: Date } | null | undefined,
  nowMs: number = Date.now(),
): number {
  if (!request || request.status !== "rejected") return 0;
  return Math.max(0, request.updatedAt.getTime() + CHAT_ROOM_REREQUEST_COOLDOWN_MS - nowMs);
}

/** Private unread for one room: other members' live
 * messages after the member's read point. */
export function countRoomUnread(
  messages: { userId: string; deletedAt: Date | null; createdAt: Date }[],
  userId: string,
  lastReadAt: Date,
): number {
  return messages.filter(
    (m) => m.userId !== userId && !m.deletedAt &&
      m.createdAt.getTime() > lastReadAt.getTime(),
  ).length;
}

/** Safe download filename: no paths, no header injection,
 * never empty. The extension is kept for the student's OS. */
export function safeChatFileName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[^A-Za-z0-9._ -]/g, "_").replace(/\s+/g, " ").trim()
    .replace(/^\.+/, "").slice(0, 120);
  return clean || "file";
}

function zipEntryNames(bytes: Uint8Array): string[] {
  // Scan local file headers (PK\x03\x04) for entry names.
  // Enough to spot an Android package even when renamed:
  // every APK carries AndroidManifest.xml at its root.
  const names: string[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i + 30 <= bytes.length; i++) {
    if (bytes[i] !== 0x50 || bytes[i + 1] !== 0x4b || bytes[i + 2] !== 0x03 || bytes[i + 3] !== 0x04)
      continue;
    const nameLen = view.getUint16(i + 26, true);
    const extraLen = view.getUint16(i + 28, true);
    if (nameLen === 0 || nameLen > 512 || i + 30 + nameLen > bytes.length) continue;
    let name = "";
    for (let j = 0; j < nameLen; j++) name += String.fromCharCode(bytes[i + 30 + j]);
    names.push(name);
    if (names.length > 2000) break;
    // Skip past this header so payload bytes that happen to
    // contain PK signatures are less likely to be scanned.
    i += 29 + nameLen + extraLen;
  }
  return names;
}

/** An APK is a ZIP whose root holds AndroidManifest.xml
 * (plus classes.dex / resources.arsc). Detect by content,
 * so renaming app.apk to app.zip does not slip through.
 * Plain ZIPs of documents have no such root entries. */
export function looksLikeApk(bytes: Uint8Array): boolean {
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return false;
  const names = zipEntryNames(bytes);
  return names.includes("AndroidManifest.xml") &&
    (names.some((n) => /^classes\d*\.dex$/.test(n)) || names.includes("resources.arsc"));
}

/** Private-room attachment: every file type except APK,
 * one file per message, max 10 MB. Blocked by extension
 * AND by Android-package content detection. */
export function validateChatRoomFile(input: {
  fileName: string;
  bytes: Uint8Array;
}): { ok: true; fileName: string } | { ok: false; error: string } {
  if (input.bytes.length === 0) return { ok: false, error: "Choose a file first." };
  if (input.bytes.length > CHAT_ROOM_FILE_MAX_BYTES)
    return { ok: false, error: "File is too large — choose one under 10 MB." };
  const fileName = safeChatFileName(input.fileName);
  if (/\.apk$/i.test(fileName) || looksLikeApk(input.bytes))
    return { ok: false, error: "APK files are not allowed in private rooms." };
  return { ok: true, fileName };
}

/** Human file size for the message bubble. */
export function formatChatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export type ChatTextSegment =
  | { kind: "text"; text: string }
  | { kind: "link"; text: string; href: string }
  | { kind: "phone"; text: string; href: string };

/** Split a private-room message into plain text, clickable
 * links and tappable phone numbers. Rendering stays React
 * text nodes + anchors (rel noopener noreferrer), so no
 * HTML injection is possible. Only http/https links are
 * made clickable; bare domains get an https:// href. */
export function linkifyChatText(body: string): ChatTextSegment[] {
  const pattern = /(https?:\/\/[^\s<]+|www\.[^\s<]+|\b[a-z0-9-]+\.(?:com|net|org|io|xyz|top|click|link)(?:\/[^\s<]*)?|\+?\d[\d\s-]{8,}\d)/gi;
  const segments: ChatTextSegment[] = [];
  let last = 0;
  for (const match of body.matchAll(pattern)) {
    const text = match[0].replace(/[.,;:!?)]+$/, "");
    const start = match.index ?? 0;
    if (start > last) segments.push({ kind: "text", text: body.slice(last, start) });
    const digits = text.replace(/\D/g, "");
    if (/^\d+$/.test(text.replace(/[\s+-]/g, "")) && digits.length >= 10 && digits.length <= 15) {
      segments.push({ kind: "phone", text, href: `tel:${text.startsWith("+") ? "+" : ""}${digits}` });
    } else {
      const href = /^https?:\/\//i.test(text) ? text : `https://${text}`;
      segments.push({ kind: "link", text, href });
    }
    last = start + text.length;
  }
  if (last < body.length) segments.push({ kind: "text", text: body.slice(last) });
  return segments.length ? segments : [{ kind: "text", text: body }];
}

