import { NextResponse, after } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin";
import { CHAT_ANNOUNCEMENT_ID, CHAT_BANNED_MESSAGE, CHAT_PAGE_SIZE, canPostToChat, chatCooldownRetryAfterSeconds, chatQuoteView, splitChatPage, validateChatCaption, validateChatImage, validateChatReplyTarget } from "@/lib/chat";
import { CHAT_IP_RULE, chatIpKey, clientIp, isBlocked, recordHit, retryAfterMessage } from "@/lib/rateLimit";
import { chatPushPreview } from "@/lib/push";
import { sendChatPush } from "@/lib/push.server";
import { getBotStatus, maybeRunChatBot, noteStudentMessage } from "@/lib/chatBot.server";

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
  const before = new URL(request.url).searchParams.get("before");
  let olderThan: { createdAt: Date; id: string } | null = null;
  if (before !== null) {
    if (!before || before.length > 100)
      return NextResponse.json({ error: "Could not load older messages." }, { status: 400 });
    // Cursor lookup ignores deletedAt: the oldest shown message
    // may have been deleted since it loaded, and it must still
    // work as the boundary for the batch before it.
    const cursor = await prisma.chatMessage.findUnique({
      where: { id: before }, select: { createdAt: true, id: true },
    });
    if (!cursor) return NextResponse.json({ error: "Could not load older messages." }, { status: 400 });
    olderThan = cursor;
  }
  // Tech Genius Bot: a due prompt/reply/closing posts before
  // the latest batch is read, so it appears in this poll.
  if (!olderThan) await maybeRunChatBot();
  const fetched = await prisma.chatMessage.findMany({
    where: {
      deletedAt: null,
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
    select: { id: true, body: true, userId: true, imageType: true, isBot: true, createdAt: true, user: { select: { name: true } },
      replyTo: { select: { id: true, body: true, imageType: true, isBot: true, deletedAt: true, user: { select: { name: true } } } } },
  });
  const { rows, hasMore } = splitChatPage(fetched);
  const deletedIds = olderThan ? [] : (await prisma.chatMessage.findMany({
    where: { deletedAt: { not: null } },
    orderBy: { deletedAt: "desc" },
    take: CHAT_PAGE_SIZE,
    select: { id: true },
  })).map((m) => m.id);
  const announcement = olderThan ? null : await prisma.chatAnnouncement.findUnique({
    where: { id: CHAT_ANNOUNCEMENT_ID }, select: { body: true, updatedAt: true },
  }).catch(() => null);
  // Banned students still read everything; the ban only stops
  // posting/uploading (enforced in POST below).
  const ban = await prisma.chatBan.findUnique({
    where: { userId: user.id }, select: { reason: true },
  }).catch(() => null);
  const admin = isAdminEmail(user.email);
  return NextResponse.json({
    me: user.id,
    isAdmin: admin,
    banned: ban ? { reason: ban.reason } : null,
    hasMore,
    deletedIds,
    announcement: announcement ? { body: announcement.body, updatedAt: announcement.updatedAt.toISOString() } : null,
    // Bot session status is admin-only control data.
    ...(admin ? { bot: await getBotStatus() } : {}),
    messages: rows.reverse().map((m) => ({
      id: m.id, body: m.body, name: m.user.name, mine: m.userId === user.id, isBot: m.isBot,
      ...(admin ? { authorId: m.userId } : {}),
      hasImage: Boolean(m.imageType),
      // Quote carries author name/excerpt only — never the
      // original author's id or email for normal students.
      replyTo: m.replyTo ? chatQuoteView({ ...m.replyTo, name: m.replyTo.user.name }) : null,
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
  const ipKey = chatIpKey(clientIp(request));
  const blocked = await isBlocked(ipKey);
  if (blocked.blocked)
    return NextResponse.json({ error: `You are sending too fast. ${retryAfterMessage(blocked.retryAfterSeconds)}` }, { status: 429 });
  let captionRaw: unknown = null;
  let replyToRaw: unknown = null;
  let image: { bytes: Uint8Array<ArrayBuffer>; type: string } | null = null;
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
  } else {
    let input: unknown;
    try { input = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }); }
    captionRaw = (input as { body?: unknown } | null)?.body;
    replyToRaw = (input as { replyToId?: unknown } | null)?.replyToId;
  }
  const replyTarget = validateChatReplyTarget(replyToRaw);
  if (!replyTarget.ok) return NextResponse.json({ error: replyTarget.error }, { status: 400 });
  const parsed = validateChatCaption(captionRaw, Boolean(image));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  // Cooldown, duplicate check and insert in ONE transaction
  // under a per-user advisory lock, so two racing sends (double
  // tap, two tabs) cannot both slip past the 10-second wait.
  // The last message counts even if deleted — deleting must
  // not reset the wait.
  const result = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`chat:user:${user.id}`}))`;
    const last = await tx.chatMessage.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    const retryAfterSeconds = chatCooldownRetryAfterSeconds(last?.createdAt);
    if (retryAfterSeconds > 0) return { kind: "cooldown" as const, retryAfterSeconds };
    if (parsed.body) {
      const duplicate = await tx.chatMessage.findFirst({
        where: { userId: user.id, body: parsed.body, createdAt: { gt: new Date(Date.now() - 60_000) } },
        select: { id: true },
      });
      if (duplicate) return { kind: "duplicate" as const };
    }
    // Reply target must be a live chatroom message; replying
    // to a deleted or nonexistent message is refused.
    let replyToIsBot = false;
    if (replyTarget.replyToId) {
      const original = await tx.chatMessage.findUnique({
        where: { id: replyTarget.replyToId }, select: { deletedAt: true, isBot: true },
      });
      if (!original || original.deletedAt) return { kind: "invalidReply" as const };
      replyToIsBot = original.isBot;
    }
    const row = await tx.chatMessage.create({ data: {
      userId: user.id, body: parsed.body,
      image: image?.bytes ?? null, imageType: image?.type ?? null,
      replyToId: replyTarget.replyToId,
    } });
    return { kind: "sent" as const, id: row.id, replyToIsBot };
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
  // Bot: student activity resumes prompts; replying to or
  // mentioning the bot queues one helpful reply. Best-effort.
  await noteStudentMessage({
    userId: user.id, userName: user.name,
    body: parsed.body, messageId: result.id, replyToIsBot: result.replyToIsBot,
    isAdmin: isAdminEmail(user.email),
  });
  // Live push to opted-in installed-app devices of other
  // students, after the response so posting is never slowed
  // or blocked by push delivery. Throttled per device.
  after(async () => {
    await sendChatPush({
      senderId: user.id,
      payload: chatPushPreview({
        senderName: user.name, body: parsed.body, hasImage: Boolean(image),
      }),
    }).catch(() => {});
  });
  return NextResponse.json({ ok: true, id: result.id });
}
