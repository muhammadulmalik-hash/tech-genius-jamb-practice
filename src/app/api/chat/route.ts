import { NextResponse, after } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin";
import { CHAT_ANNOUNCEMENT_ID, CHAT_BANNED_MESSAGE, CHAT_PAGE_SIZE, canPostToChat, chatCooldownRetryAfterSeconds, chatQuoteView, splitChatPage, validateChatCaption, validateChatImage, validateChatReplyTarget, validateChatVoice } from "@/lib/chat";
import { CHAT_IP_RULE, chatIpKey, clientIp, isBlocked, recordHit, retryAfterMessage } from "@/lib/rateLimit";
import { chatPushPreview } from "@/lib/push";
import { sendChatPush } from "@/lib/push.server";
import { getBotStatus, maybeRunChatBot, noteStudentMessage } from "@/lib/chatBot.server";
import { canPostInRoom, formatChatFileSize, validateChatRoomFile } from "@/lib/chatRooms";
import { getRoomMembership, roomView } from "@/lib/chatRooms.server";
import { dmReadState, isTypingFresh } from "@/lib/chatFriends";
import { canDirectChat, dmOtherMember, personView } from "@/lib/chatFriends.server";
import { canPinChatMessage } from "@/lib/chatPin";
import { getChatPinned } from "@/lib/chatPin.server";

/** Student chatroom: every signed-in user reads and posts.
 * GET latest messages (oldest first for display), or with
 * ?before=<messageId> the next older batch before that message
 * (cursor pagination for "Load older messages"). Deleted
 * messages are never returned; the latest-batch response also
 * carries recently deleted ids so deletions disappear from
 * history a student already loaded. POST one message.
 * Spam brakes: one message per user every 10 seconds, a
 * per-address cap, no links/phone numbers, and the same
 * message twice in a minute is refused. */
export async function GET(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const before = params.get("before");
  const roomId = params.get("room");
  // Private room: members only, enforced on every read.
  // Public chatroom is roomId = null, exactly as before.
  const membership = roomId ? await getRoomMembership(roomId, user.id) : null;
  if (roomId && !membership)
    return NextResponse.json({ error: "You are not a member of this room." }, { status: 403 });
  // DM thread: only accepted, unblocked friends may read.
  const isDm = membership?.room.kind === "dm";
  const dmOther = isDm && roomId ? await dmOtherMember(roomId, user.id) : null;
  if (isDm && (!dmOther || !(await canDirectChat(user.id, dmOther.userId))))
    return NextResponse.json({ error: "You can only message friends. Send a friend request first." }, { status: 403 });
  let olderThan: { createdAt: Date; id: string } | null = null;
  if (before !== null) {
    if (!before || before.length > 100)
      return NextResponse.json({ error: "Could not load older messages." }, { status: 400 });
    // Cursor lookup ignores deletedAt: the oldest shown message
    // may have been deleted since it loaded, and it must still
    // work as the boundary for the batch before it.
    const cursor = await prisma.chatMessage.findUnique({
      where: { id: before }, select: { createdAt: true, id: true, roomId: true },
    });
    // A cursor from another room (or public) must not page
    // this room's history.
    if (cursor && cursor.roomId !== (roomId ?? null))
      return NextResponse.json({ error: "Could not load older messages." }, { status: 400 });
    if (!cursor) return NextResponse.json({ error: "Could not load older messages." }, { status: 400 });
    olderThan = cursor;
  }
  // Tech Genius Bot: a due first-message welcome posts
  // before the latest batch is read, so it appears here.
  if (!olderThan && !roomId) await maybeRunChatBot();
  const fetched = await prisma.chatMessage.findMany({
    where: {
      deletedAt: null,
      roomId: roomId ?? null,
      ...(olderThan ? {
        OR: [
          { createdAt: { lt: olderThan.createdAt } },
          { createdAt: olderThan.createdAt, id: { lt: olderThan.id } },
        ],
      } : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    // One extra row proves whether another older batch exists.
    take: CHAT_PAGE_SIZE + 1,
    select: { id: true, body: true, userId: true, roomId: true, imageType: true, voiceType: true, voiceDuration: true, fileName: true, fileType: true, fileSize: true, isBot: true, createdAt: true, user: { select: { name: true } },
      replyTo: { select: { id: true, body: true, imageType: true, voiceType: true, isBot: true, deletedAt: true, roomId: true, user: { select: { name: true } } } } },
  });
  const { rows, hasMore } = splitChatPage(fetched);
  const deletedIds = olderThan ? [] : (await prisma.chatMessage.findMany({
    where: { deletedAt: { not: null }, roomId: roomId ?? null },
    orderBy: { deletedAt: "desc" },
    take: CHAT_PAGE_SIZE,
    select: { id: true },
  })).map((m) => m.id);
  const announcement = olderThan || roomId ? null : await prisma.chatAnnouncement.findUnique({
    where: { id: CHAT_ANNOUNCEMENT_ID }, select: { body: true, updatedAt: true },
  }).catch(() => null);
  // Banned students still read everything; the ban only stops
  // posting/uploading (enforced in POST below).
  const ban = await prisma.chatBan.findUnique({
    where: { userId: user.id }, select: { reason: true },
  }).catch(() => null);
  const admin = isAdminEmail(user.email);
  // Opening a private room clears its unread: the read
  // point moves to now whenever the latest batch is read.
  // Read-point write throttled to once per 10 seconds per
  // member (polls run every 2s): badge/read-tick freshness
  // stays within seconds, writes drop by about 80%.
  if (membership && !olderThan &&
      Date.now() - membership.lastReadAt.getTime() >= 10_000)
    await prisma.chatRoomMember.update({
      where: { id: membership.id },
      data: { lastReadAt: new Date(), lastSeenAt: new Date() },
    }).catch(() => {});
  // Pinned message for this scope (one per public/room/DM).
  // Membership/friendship already enforced above, so the pin
  // is only ever read by students entitled to the scope.
  // Older-batch reads skip it; the latest poll keeps it fresh.
  const pinned = olderThan ? undefined : await getChatPinned(roomId ?? null);
  const canPin = canPinChatMessage({
    scopeKind: !membership ? "public" : isDm ? "dm" : "group",
    isPlatformAdmin: admin,
    roomRole: membership?.role,
    banned: Boolean(ban),
  });
  const roomMemberCount = membership
    ? await prisma.chatRoomMember.count({ where: { roomId: membership.roomId } }).catch(() => 0)
    : 0;
  return NextResponse.json({
    ...(membership ? { room: roomView(membership, roomMemberCount) } : {}),
    ...(isDm && dmOther ? {
      dm: {
        friend: personView(dmOther.user),
        typing: isTypingFresh(dmOther.typingAt),
      },
    } : {}),
    me: user.id,
    isAdmin: admin,
    banned: ban ? { reason: ban.reason } : null,
    hasMore,
    deletedIds,
    ...(pinned !== undefined ? { pinned, canPin } : {}),
    announcement: announcement ? { body: announcement.body, updatedAt: announcement.updatedAt.toISOString() } : null,
    // Bot On/Off status is admin-only control data.
    ...(admin && !roomId ? { bot: await getBotStatus() } : {}),
    messages: rows.reverse().map((m) => ({
      id: m.id, body: m.body, name: m.user.name, mine: m.userId === user.id, isBot: m.isBot,
      // Scope tag so the client can refuse to merge a stale
      // response into a different view (public vs private).
      roomId: m.roomId,
      ...(admin ? { authorId: m.userId } : {}),
      hasImage: Boolean(m.imageType),
      ...(m.voiceType ? { voice: { duration: m.voiceDuration ?? 0 } } : {}),
      ...(m.fileName ? { file: { name: m.fileName, type: m.fileType ?? "", size: m.fileSize ?? 0, sizeLabel: formatChatFileSize(m.fileSize ?? 0) } } : {}),
      // Quote carries author name/excerpt only — never the
      // original author's id or email for normal students.
      // A quote whose original sits in a different scope is
      // redacted, never shown across public/private lines.
      replyTo: m.replyTo
        ? (m.replyTo.roomId === (roomId ?? null)
          ? chatQuoteView({ ...m.replyTo, name: m.replyTo.user.name })
          : chatQuoteView({ ...m.replyTo, name: "", deletedAt: new Date() }))
        : null,
      ...(isDm && dmOther && m.userId === user.id ? {
        readState: dmReadState({
          createdAt: m.createdAt,
          friendLastReadAt: dmOther.lastReadAt,
          friendLastSeenAt: dmOther.lastSeenAt,
        }),
      } : {}),
      createdAt: m.createdAt.toISOString(),
    })),
  });
}

export async function POST(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  // Posting ban: text and image uploads both refused here,
  // even if the composer UI is bypassed. Reading still works.
  const ban = await prisma.chatBan.findUnique({
    where: { userId: user.id }, select: { id: true, reason: true },
  }).catch(() => null);
  if (!canPostToChat(ban))
    return NextResponse.json(
      { error: ban?.reason ? `${CHAT_BANNED_MESSAGE} Reason: ${ban.reason}` : CHAT_BANNED_MESSAGE, banned: true },
      { status: 403 },
    );
  // Private room posting: members only. Locked group
  // (active=false): only room admins post, members read.
  // The platform ban above applies to public + private alike
  // and overrides room-admin posting in a locked group.
  const roomId = new URL(request.url).searchParams.get("room");
  const membership = roomId ? await getRoomMembership(roomId, user.id) : null;
  if (roomId && !membership)
    return NextResponse.json({ error: "You are not a member of this room." }, { status: 403 });
  const isDm = membership?.room.kind === "dm";
  const dmOther = isDm && roomId ? await dmOtherMember(roomId, user.id) : null;
  if (isDm && (!dmOther || !(await canDirectChat(user.id, dmOther.userId))))
    return NextResponse.json({ error: "You can only message friends. Send a friend request first." }, { status: 403 });
  if (membership && !isDm && !canPostInRoom(membership.room.active, membership.role))
    return NextResponse.json(
      { error: "This group is locked. Only admins can send messages." },
      { status: 403 });
  const ipKey = chatIpKey(clientIp(request));
  const blocked = await isBlocked(ipKey);
  if (blocked.blocked)
    return NextResponse.json({ error: `You are sending too fast. ${retryAfterMessage(blocked.retryAfterSeconds)}` }, { status: 429 });
  let captionRaw: unknown = null;
  let replyToRaw: unknown = null;
  let image: { bytes: Uint8Array<ArrayBuffer>; type: string } | null = null;
  let attachment: { bytes: Uint8Array<ArrayBuffer>; name: string; type: string } | null = null;
  let voice: { bytes: Uint8Array<ArrayBuffer>; type: string; duration: number } | null = null;
  if ((request.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    const form = await request.formData().catch(() => null);
    if (!form) return NextResponse.json({ error: "Could not read that upload." }, { status: 400 });
    captionRaw = form.get("body");
    replyToRaw = form.get("replyToId");
    const file = form.get("image");
    if (file instanceof File && file.size > 0) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const check = validateChatImage(bytes);
      if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });
      image = { bytes: Uint8Array.from(bytes), type: check.type };
    }
    // Voice note (public + private rooms): recorded audio,
    // max 10 minutes / 25 MB, magic bytes checked server-side.
    const voiceUpload = form.get("voice");
    if (voiceUpload instanceof File && voiceUpload.size > 0) {
      if (image)
        return NextResponse.json({ error: "Send one attachment per message." }, { status: 400 });
      const bytes = new Uint8Array(await voiceUpload.arrayBuffer());
      const check = validateChatVoice(bytes, form.get("voiceDuration"));
      if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });
      voice = { bytes: Uint8Array.from(bytes), type: check.type, duration: check.duration };
    }
    // Private rooms only: one file of any type except APK
    // (max 10 MB). The public chatroom stays image-only, so
    // a file field there is refused, never stored.
    const upload = form.get("file");
    if (upload instanceof File && upload.size > 0) {
      if (!membership)
        return NextResponse.json(
          { error: "Files are only allowed in private rooms and direct chats. The public chatroom is image-only." },
          { status: 400 });
      if (image || voice)
        return NextResponse.json({ error: "Send one attachment per message." }, { status: 400 });
      const bytes = new Uint8Array(await upload.arrayBuffer());
      const check = validateChatRoomFile({ fileName: upload.name, bytes });
      if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });
      attachment = {
        bytes: Uint8Array.from(bytes), name: check.fileName,
        type: upload.type || "application/octet-stream",
      };
    }
  } else {
    let input: unknown;
    try { input = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }); }
    captionRaw = (input as { body?: unknown } | null)?.body;
    replyToRaw = (input as { replyToId?: unknown } | null)?.replyToId;
  }
  const replyTarget = validateChatReplyTarget(replyToRaw);
  if (!replyTarget.ok) return NextResponse.json({ error: replyTarget.error }, { status: 400 });
  const admin = isAdminEmail(user.email);
  const parsed = validateChatCaption(captionRaw, Boolean(image || attachment || voice), {
    // Private rooms/DM allow links+phones; platform admin is
    // exempt in public too and may drop lengthy messages
    // (10,000-char sanity cap). Students stay at 500.
    allowLinksAndPhones: Boolean(membership) || admin,
    isAdmin: admin,
  });
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  // Cooldown, duplicate check and insert in ONE transaction
  // under a per-user advisory lock, so two racing sends (double
  // tap, two tabs) cannot both slip past the 10-second wait.
  // The last message counts even if deleted — deleting must
  // not reset the wait.
  const result = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`chat:user:${user.id}`}))`;
    // No message countdown in private rooms (owner's rule):
    // rapid private messages are accepted. The public
    // chatroom keeps one message every 10 seconds, counted
    // from the last PUBLIC message (even if deleted).
    if (!membership) {
      const last = await tx.chatMessage.findFirst({
        where: { userId: user.id, roomId: null },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      });
      const retryAfterSeconds = chatCooldownRetryAfterSeconds(last?.createdAt);
      if (retryAfterSeconds > 0) return { kind: "cooldown" as const, retryAfterSeconds };
    }
    if (parsed.body && !voice) {
      const duplicate = await tx.chatMessage.findFirst({
        where: { userId: user.id, roomId: roomId ?? null, body: parsed.body, createdAt: { gt: new Date(Date.now() - 60_000) } },
        select: { id: true },
      });
      if (duplicate) return { kind: "duplicate" as const };
    }
    // Reply target must be a live chatroom message; replying
    // to a deleted or nonexistent message is refused.
    if (replyTarget.replyToId) {
      const original = await tx.chatMessage.findUnique({
        where: { id: replyTarget.replyToId }, select: { deletedAt: true, roomId: true },
      });
      if (!original || original.deletedAt || original.roomId !== (roomId ?? null))
        return { kind: "invalidReply" as const };
    }
    const row = await tx.chatMessage.create({ data: {
      userId: user.id, body: parsed.body, roomId: roomId ?? null,
      image: image?.bytes ?? null, imageType: image?.type ?? null,
      file: attachment?.bytes ?? null, fileName: attachment?.name ?? null,
      fileType: attachment?.type ?? null,
      fileSize: attachment ? attachment.bytes.length : null,
      voice: voice?.bytes ?? null, voiceType: voice?.type ?? null,
      voiceDuration: voice?.duration ?? null,
      replyToId: replyTarget.replyToId,
    } });
    return { kind: "sent" as const, id: row.id };
  });
  if (result.kind === "cooldown")
    return NextResponse.json(
      {
        error: `Wait ${result.retryAfterSeconds} second${result.retryAfterSeconds === 1 ? "" : "s"} before sending another message. One message every 10 seconds.`,
        retryAfterSeconds: result.retryAfterSeconds,
      },
      { status: 429, headers: { "Retry-After": String(result.retryAfterSeconds) } },
    );
  if (result.kind === "duplicate")
    return NextResponse.json({ error: "You just sent that message." }, { status: 409 });
  if (result.kind === "invalidReply")
    return NextResponse.json({ error: "That message is no longer available to reply to." }, { status: 400 });
  await recordHit(ipKey, CHAT_IP_RULE);
  // Bot: welcome only — a first-ever chatroom message
  // queues a one-time welcome. Best-effort.
  // Welcome bot is public-chatroom only, never private rooms.
  if (!membership) await noteStudentMessage({
    userId: user.id, userName: user.name,
    messageId: result.id,
    isAdmin: isAdminEmail(user.email),
  });
  // Live push to opted-in installed-app devices of other
  // students, after the response so posting is never slowed
  // or blocked by push delivery. Throttled per device.
  const db = prisma;
  after(async () => {
    // Private messages push only to that room's members;
    // tap opens the room. Public push is unchanged.
    const recipientUserIds = membership
      ? (await db.chatRoomMember.findMany({
          where: { roomId: membership.roomId, userId: { not: user.id } },
          select: { userId: true },
        }).catch(() => [])).map((m) => m.userId)
      : undefined;
    await sendChatPush({
      senderId: user.id,
      ...(recipientUserIds ? { recipientUserIds } : {}),
      payload: chatPushPreview({
        senderName: user.name, body: parsed.body,
        hasImage: Boolean(image), hasFile: Boolean(attachment), hasVoice: Boolean(voice),
        ...(membership && isDm ? {
          url: `/chatroom?section=inbox&roomId=${membership.roomId}`,
        } : membership ? {
          roomName: membership.room.name,
          url: `/chatroom?roomId=${membership.roomId}`,
        } : {}),
      }),
    }).catch(() => {});
  });
  return NextResponse.json({ ok: true, id: result.id });
}
