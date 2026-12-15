import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getChatPinned, resolveChatPinAccess } from "@/lib/chatPin.server";

/** Pin / unpin the ONE pinned message of a scope.
 * Public: platform admin only. Private room: room
 * owner/admin. Inbox DM: either friend. Membership and
 * friendship are re-checked here on every call; pinning
 * another message replaces the previous pin. No push is
 * sent and no read state changes, so badges are unaffected. */

function validId(raw: unknown): string | null {
  return typeof raw === "string" && raw.length > 0 && raw.length <= 100 ? raw : null;
}

export async function POST(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const messageId = validId((input as { messageId?: unknown } | null)?.messageId);
  const roomRaw = (input as { roomId?: unknown } | null)?.roomId;
  const roomId = roomRaw === null || roomRaw === undefined || roomRaw === ""
    ? null : validId(roomRaw);
  if (!messageId || (roomRaw && !roomId))
    return NextResponse.json({ error: "That message is no longer available to pin." }, { status: 400 });

  const access = await resolveChatPinAccess({
    userId: user.id, userEmail: user.email, roomId,
  });
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  if (!access.canPin)
    return NextResponse.json(
      { error: access.scopeKind === "public"
          ? "Only an admin can pin messages in the public chatroom."
          : "Only a room admin can pin messages in this group." },
      { status: 403 },
    );

  const message = await prisma.chatMessage.findUnique({
    where: { id: messageId },
    select: { id: true, roomId: true, deletedAt: true },
  });
  if (!message || message.deletedAt || message.roomId !== roomId)
    return NextResponse.json({ error: "That message is no longer available to pin." }, { status: 400 });

  const existing = await prisma.chatPin.findUnique({
    where: { scopeKey: access.scopeKey }, select: { messageId: true },
  }).catch(() => null);
  const replaced = Boolean(existing && existing.messageId !== messageId);
  await prisma.chatPin.upsert({
    where: { scopeKey: access.scopeKey },
    create: {
      scopeKey: access.scopeKey, roomId, messageId, pinnedById: user.id,
    },
    update: { roomId, messageId, pinnedById: user.id },
  });
  return NextResponse.json({
    ok: true, replaced, pinned: await getChatPinned(roomId),
  });
}

export async function DELETE(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const roomRaw = new URL(request.url).searchParams.get("room");
  const roomId = roomRaw ? validId(roomRaw) : null;
  if (roomRaw && !roomId)
    return NextResponse.json({ error: "Could not unpin that message." }, { status: 400 });

  const access = await resolveChatPinAccess({
    userId: user.id, userEmail: user.email, roomId,
  });
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  if (!access.canPin)
    return NextResponse.json(
      { error: access.scopeKind === "public"
          ? "Only an admin can unpin messages in the public chatroom."
          : "Only a room admin can unpin messages in this group." },
      { status: 403 },
    );
  await prisma.chatPin.deleteMany({ where: { scopeKey: access.scopeKey } });
  return NextResponse.json({ ok: true, pinned: null });
}
