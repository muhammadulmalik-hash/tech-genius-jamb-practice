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
 * A student with no read state yet is baselined at "now", so
 * existing history never badges a new or existing user; only
 * messages arriving after that first check count. Banned
 * (read-only) students still get the badge. POST marks read
 * up to the point the open chatroom has actually shown. */
export async function GET() {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  try {
    let state = await prisma.chatReadState.findUnique({
      where: { userId: user.id },
      select: { lastReadAt: true, announcementReadAt: true },
    });
    if (!state) {
      const now = new Date();
      state = await prisma.chatReadState.upsert({
        where: { userId: user.id },
        create: { userId: user.id, lastReadAt: now, announcementReadAt: now },
        update: {},
        select: { lastReadAt: true, announcementReadAt: true },
      });
      return NextResponse.json({ unread: 0 });
    }
    // One row past the badge cap is enough to show "99+";
    // the createdAt index keeps this light on every poll.
    const unreadMessages = await prisma.chatMessage.findMany({
      where: { deletedAt: null, userId: { not: user.id }, createdAt: { gt: state.lastReadAt } },
      select: { id: true },
      take: CHAT_UNREAD_BADGE_MAX + 1,
    });
    const announcement = await prisma.chatAnnouncement.findUnique({
      where: { id: CHAT_ANNOUNCEMENT_ID },
      select: { updatedAt: true, updatedById: true },
    }).catch(() => null);
    const unread = unreadMessages.length +
      (chatAnnouncementUnread(announcement, user.id, state.announcementReadAt) ? 1 : 0);
    return NextResponse.json({ unread });
  } catch {
    // A badge must never break the header (e.g. in the brief
    // window before the read-state migration has run).
    return NextResponse.json({ unread: 0 });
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
    await prisma.chatReadState.upsert({
      where: { userId: user.id },
      create: { userId: user.id, ...next },
      update: next,
    });
  } catch {
    // Same resilience as GET: marking read failing must not
    // break the chatroom; the badge simply clears next time.
  }
  return NextResponse.json({ ok: true });
}
