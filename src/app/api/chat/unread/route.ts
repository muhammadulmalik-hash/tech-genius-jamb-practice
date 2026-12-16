import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import {
  CHAT_ANNOUNCEMENT_ID,
  CHAT_UNREAD_BADGE_MAX,
  chatAnnouncementUnread,
  nextChatReadState,
  validateChatReadMark,
} from "@/lib/chat";

/** Chatroom unread badge for the site header.
 * GET returns only a count — never message content or names.
 * Unread is other students' live messages after the reader's
 * last-read point, plus one for a new/changed announcement.
 * A student who has never opened the chatroom — no read
 * state, or a state with no openedAt (the old poll-created
 * baseline) — badges for every available message from other
 * students, so a brand-new account sees there are messages
 * to check. GET never creates a baseline. Banned
 * (read-only) students still get the badge. POST is the
 * genuine open: it marks read up to the point the open
 * chatroom has actually shown and stamps openedAt. */
export async function GET() {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  try {
    const state = await prisma.chatReadState.findUnique({
      where: { userId: user.id },
      select: { lastReadAt: true, announcementReadAt: true, openedAt: true },
    });
    // Never opened the chatroom: no read point at all, so all
    // available messages from other students are unread.
    const neverOpened = !state || !state.openedAt;
    // One row past the badge cap is enough to show "99+";
    // the createdAt index keeps this light on every poll.
    const unreadMessages = await prisma.chatMessage.findMany({
      where: {
        deletedAt: null,
        roomId: null,
        userId: { not: user.id },
        ...(neverOpened ? {} : { createdAt: { gt: state.lastReadAt } }),
      },
      select: { id: true },
      take: CHAT_UNREAD_BADGE_MAX + 1,
    });
    const announcement = await prisma.chatAnnouncement.findUnique({
      where: { id: CHAT_ANNOUNCEMENT_ID },
      select: { updatedAt: true, updatedById: true },
    }).catch(() => null);
    // Private rooms the student belongs to badge too, each
    // from that membership's own read point.
    const memberships = await prisma.chatRoomMember.findMany({
      where: { userId: user.id },
      select: { roomId: true, lastReadAt: true, room: { select: { kind: true, dmPairKey: true } } },
    }).catch(() => []);
    // DM threads badge only while the friendship stands.
    const acceptedPairs = new Set((await prisma.chatFriendship.findMany({
      where: {
        status: "accepted",
        OR: [{ requesterId: user.id }, { addresseeId: user.id }],
      },
      select: { pairKey: true },
    }).catch(() => [])).map((f) => f.pairKey));
    let privateUnread = 0;
    let inboxUnread = 0;
    // One grouped count for every room/DM instead of one
    // query per membership (N+1 on a header poll). Each
    // room keeps its own read point in the OR conditions;
    // DM threads count only while the friendship stands.
    const counted = memberships.filter((m) =>
      m.room.kind !== "dm" || (m.room.dmPairKey && acceptedPairs.has(m.room.dmPairKey)));
    if (counted.length > 0) {
      const grouped = await prisma.chatMessage.groupBy({
        by: ["roomId"],
        where: {
          deletedAt: null,
          userId: { not: user.id },
          OR: counted.map((m) => ({
            roomId: m.roomId, createdAt: { gt: m.lastReadAt },
          })),
        },
        _count: { _all: true },
      }).catch(() => []);
      const kindByRoom = new Map(counted.map((m) => [m.roomId, m.room.kind]));
      for (const g of grouped) {
        if (!g.roomId) continue;
        if (kindByRoom.get(g.roomId) === "dm") inboxUnread += g._count._all;
        else privateUnread += g._count._all;
      }
    }
    // Pending incoming friend requests badge the Inbox tab.
    const incomingRequests = await prisma.chatFriendship.count({
      where: { addresseeId: user.id, status: "pending" },
    }).catch(() => 0);
    inboxUnread += incomingRequests;
    const publicUnread = unreadMessages.length +
      (chatAnnouncementUnread(
        announcement, user.id, neverOpened ? null : state.announcementReadAt) ? 1 : 0);
    const unread = publicUnread + privateUnread + inboxUnread;
    return NextResponse.json({ unread, public: publicUnread, private: privateUnread, inbox: inboxUnread });
  } catch {
    // A badge must never break the header (e.g. in the brief
    // window before the read-state migration has run).
    return NextResponse.json({ unread: 0, public: 0, private: 0, inbox: 0 });
  }
}

export async function POST(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }); }
  const parsed = validateChatReadMark(input);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const existing = await prisma.chatReadState.findUnique({
      where: { userId: user.id },
      select: { lastReadAt: true, announcementReadAt: true },
    });
    const next = nextChatReadState(existing, parsed.mark);
    // A mark-read only happens from the open chatroom, so
    // stamp openedAt: from here the badge counts only
    // messages after the read point.
    await prisma.chatReadState.upsert({
      where: { userId: user.id },
      create: { userId: user.id, ...next, openedAt: new Date() },
      update: { ...next, openedAt: new Date() },
    });
  } catch {
    // Same resilience as GET: marking read failing must not
    // break the chatroom; the badge simply clears next time.
  }
  return NextResponse.json({ ok: true });
}
