import { NextResponse, after } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin";
import {
  canSendFriendRequest, chatPairKey, dmPreview, friendRerequestCooldownLeftMs,
  friendshipStatusFor,
} from "@/lib/chatFriends";
import {
  PERSON_SELECT, canDirectChat, ensureDmThread, getFriendship,
  isBlockedEitherWay, personView,
} from "@/lib/chatFriends.server";
import { sendChatPush } from "@/lib/push.server";

/** Inbox: friend requests (top), chats with friends, and
 * Find people. No emails or phone numbers are ever returned.
 * GET ?q= searches available platform users by name/course. */
export async function GET(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const db = prisma;
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 60);

  const [friendships, blocks, ban] = await Promise.all([
    db.chatFriendship.findMany({
      where: { OR: [{ requesterId: user.id }, { addresseeId: user.id }] },
      include: {
        requester: { select: PERSON_SELECT },
        addressee: { select: PERSON_SELECT },
      },
      orderBy: { updatedAt: "desc" },
    }).catch(() => []),
    db.chatBlock.findMany({
      where: { OR: [{ blockerId: user.id }, { blockedId: user.id }] },
      include: { blocked: { select: PERSON_SELECT } },
    }).catch(() => []),
    db.chatBan.findUnique({ where: { userId: user.id }, select: { reason: true } }).catch(() => null),
  ]);
  const blockedIds = new Set(blocks.map((b) => b.blockerId === user.id ? b.blockedId : b.blockerId));
  const iBlocked = blocks.filter((b) => b.blockerId === user.id);

  const incoming = friendships
    .filter((f) => f.status === "pending" && f.addresseeId === user.id && !blockedIds.has(f.requesterId))
    .map((f) => ({ ...personView(f.requester), requestedAt: f.lastRequestedAt.toISOString() }));
  const outgoing = friendships
    .filter((f) => f.status === "pending" && f.requesterId === user.id && !blockedIds.has(f.addresseeId))
    .map((f) => ({ ...personView(f.addressee), requestedAt: f.lastRequestedAt.toISOString() }));
  const friends = friendships.filter((f) => f.status === "accepted" && !blockedIds.has(
    f.requesterId === user.id ? f.addresseeId : f.requesterId));

  // Chats with friends: DM thread, last message, unread.
  const chats = await Promise.all(friends.map(async (f) => {
    const other = f.requesterId === user.id ? f.addressee : f.requester;
    const thread = await db.chatRoom.findUnique({
      where: { dmPairKey: f.pairKey }, select: { id: true },
    }).catch(() => null);
    let lastMessage = null as null | {
      body: string; imageType: string | null; voiceType: string | null;
      fileName: string | null; userId: string; createdAt: Date;
    };
    let unread = 0;
    if (thread) {
      const myMembership = await db.chatRoomMember.findUnique({
        where: { roomId_userId: { roomId: thread.id, userId: user.id } },
        select: { lastReadAt: true },
      }).catch(() => null);
      const [last, unreadRows] = await Promise.all([
        db.chatMessage.findFirst({
          where: { roomId: thread.id, deletedAt: null },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: { body: true, imageType: true, voiceType: true, fileName: true, userId: true, createdAt: true },
        }).catch(() => null),
        db.chatMessage.findMany({
          where: {
            roomId: thread.id, deletedAt: null, userId: { not: user.id },
            ...(myMembership ? { createdAt: { gt: myMembership.lastReadAt } } : {}),
          },
          select: { id: true }, take: 100,
        }).catch(() => []),
      ]);
      lastMessage = last;
      unread = unreadRows.length;
    }
    return {
      ...personView(other),
      roomId: thread?.id ?? null,
      preview: dmPreview(lastMessage ? { ...lastMessage, mine: lastMessage.userId === user.id } : null),
      lastAt: lastMessage?.createdAt.toISOString() ?? f.updatedAt.toISOString(),
      unread,
    };
  }));
  chats.sort((a, b) => b.lastAt.localeCompare(a.lastAt));

  // Find people: available platform users, searchable.
  // Blocked either way and the bot/admin test accounts are
  // hidden; relationship state rides on each row.
  const statusByUser = new Map<string, string>();
  for (const f of friendships) {
    const otherId = f.requesterId === user.id ? f.addresseeId : f.requesterId;
    statusByUser.set(otherId, friendshipStatusFor(f, user.id));
  }
  const peopleRows = await db.user.findMany({
    where: {
      id: { not: user.id },
      ...(q ? {
        OR: [
          { name: { contains: q, mode: "insensitive" as const } },
          { course: { contains: q, mode: "insensitive" as const } },
        ],
      } : {}),
    },
    select: { ...PERSON_SELECT, email: true },
    orderBy: { name: "asc" },
    take: 80,
  }).catch(() => []);
  const people = peopleRows
    .filter((p) => !blockedIds.has(p.id) && !isAdminEmail(p.email) && !/bot/i.test(p.email))
    .slice(0, 50)
    .map((p) => ({ ...personView(p), status: statusByUser.get(p.id) ?? "none" }));

  // Polling the inbox counts as "seen" for delivered ticks.
  await db.chatRoomMember.updateMany({
    where: { userId: user.id, room: { kind: "dm" } },
    data: { lastSeenAt: new Date() },
  }).catch(() => {});

  return NextResponse.json({
    incoming, outgoing, chats, people,
    blocked: iBlocked.map((b) => personView(b.blocked)),
    banned: ban ? { reason: ban.reason } : null,
    unread: chats.reduce((sum, c) => sum + c.unread, 0) + incoming.length,
  });
}

/** Friend actions: request, accept, decline, cancel,
 * unfriend, block, unblock, open (DM thread for a friend). */
export async function POST(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }); }
  const raw = input as { action?: unknown; userId?: unknown } | null;
  const action = typeof raw?.action === "string" ? raw.action : "";
  const targetId = typeof raw?.userId === "string" ? raw.userId.slice(0, 100) : "";
  if (!targetId || targetId === user.id)
    return NextResponse.json({ error: "Choose a student first." }, { status: 400 });
  const db = prisma;
  const target = await db.user.findUnique({
    where: { id: targetId }, select: PERSON_SELECT,
  }).catch(() => null);
  if (!target) return NextResponse.json({ error: "That student was not found." }, { status: 404 });
  const pairKey = chatPairKey(user.id, targetId);
  const friendship = await getFriendship(user.id, targetId);
  const status = friendshipStatusFor(friendship, user.id);

  if (action === "request") {
    const [blocked, recent] = await Promise.all([
      isBlockedEitherWay(user.id, targetId),
      db.chatFriendship.count({
        where: { requesterId: user.id, lastRequestedAt: { gt: new Date(Date.now() - 3600_000) } },
      }).catch(() => 0),
    ]);
    const check = canSendFriendRequest({
      selfId: user.id, targetId, status, blockedEitherWay: blocked,
      cooldownLeftMs: friendRerequestCooldownLeftMs(friendship, user.id),
      requestsLastHour: recent,
    });
    if (!check.ok) return NextResponse.json({ error: check.error }, { status: check.status });
    await db.chatFriendship.upsert({
      where: { pairKey },
      create: { pairKey, requesterId: user.id, addresseeId: targetId, status: "pending" },
      update: {
        requesterId: user.id, addresseeId: targetId, status: "pending",
        declinedAt: null, lastRequestedAt: new Date(),
      },
    });
    after(async () => {
      await sendChatPush({
        senderId: user.id, recipientUserIds: [targetId], bypassThrottle: true,
        payload: {
          title: "Tech Genius Inbox",
          body: `${user.name} sent you a friend request`,
          url: "/chatroom?section=inbox", tag: "tg-inbox",
        },
      }).catch(() => {});
    });
    return NextResponse.json({ ok: true, status: "pending-outgoing" });
  }

  if (action === "accept") {
    if (!friendship || friendship.status !== "pending" || friendship.addresseeId !== user.id)
      return NextResponse.json({ error: "That friend request is no longer pending." }, { status: 404 });
    if (await isBlockedEitherWay(user.id, targetId))
      return NextResponse.json({ error: "You cannot accept this request." }, { status: 403 });
    await db.chatFriendship.update({
      where: { pairKey }, data: { status: "accepted", declinedAt: null },
    });
    const thread = await ensureDmThread(user.id, targetId);
    after(async () => {
      await sendChatPush({
        senderId: user.id, recipientUserIds: [targetId], bypassThrottle: true,
        payload: {
          title: "Tech Genius Inbox",
          body: `${user.name} accepted your friend request`,
          url: "/chatroom?section=inbox", tag: "tg-inbox",
        },
      }).catch(() => {});
    });
    return NextResponse.json({ ok: true, status: "friends", roomId: thread?.id ?? null });
  }

  if (action === "decline") {
    if (!friendship || friendship.status !== "pending" || friendship.addresseeId !== user.id)
      return NextResponse.json({ error: "That friend request is no longer pending." }, { status: 404 });
    await db.chatFriendship.update({
      where: { pairKey }, data: { status: "declined", declinedAt: new Date() },
    });
    return NextResponse.json({ ok: true, status: "declined" });
  }

  if (action === "cancel") {
    if (!friendship || friendship.status !== "pending" || friendship.requesterId !== user.id)
      return NextResponse.json({ error: "That friend request is no longer pending." }, { status: 404 });
    await db.chatFriendship.delete({ where: { pairKey } }).catch(() => {});
    return NextResponse.json({ ok: true, status: "none" });
  }

  if (action === "unfriend") {
    if (status !== "friends")
      return NextResponse.json({ error: "You are not friends with this student." }, { status: 400 });
    await db.chatFriendship.delete({ where: { pairKey } }).catch(() => {});
    return NextResponse.json({ ok: true, status: "none" });
  }

  if (action === "block") {
    await db.$transaction([
      db.chatBlock.upsert({
        where: { blockerId_blockedId: { blockerId: user.id, blockedId: targetId } },
        create: { blockerId: user.id, blockedId: targetId }, update: {},
      }),
      db.chatFriendship.deleteMany({ where: { pairKey } }),
    ]);
    return NextResponse.json({ ok: true, status: "blocked" });
  }

  if (action === "unblock") {
    await db.chatBlock.deleteMany({ where: { blockerId: user.id, blockedId: targetId } });
    return NextResponse.json({ ok: true, status: "none" });
  }

  if (action === "open") {
    if (!(await canDirectChat(user.id, targetId)))
      return NextResponse.json(
        { error: "You can only message friends. Send a friend request first." }, { status: 403 });
    const thread = await ensureDmThread(user.id, targetId);
    if (!thread) return NextResponse.json({ error: "Could not open that chat." }, { status: 500 });
    return NextResponse.json({ ok: true, roomId: thread.id, friend: personView(target) });
  }

  return NextResponse.json({ error: "Unknown inbox action." }, { status: 400 });
}
