import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin";
import { validateChatBanReason, validateChatBanTarget } from "@/lib/chat";

/** Admin-only chatroom posting ban. POST bans a student from
 * posting/uploading (they can still read and report); DELETE
 * unbans. Permanent until an admin unbans. Banning does not
 * delete the student's past messages. */
export async function POST(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }); }
  const targetId = (input as { userId?: unknown } | null)?.userId;
  if (typeof targetId !== "string" || !targetId)
    return NextResponse.json({ error: "Choose a user to ban." }, { status: 400 });
  const target = await prisma.user.findUnique({ where: { id: targetId }, select: { id: true, email: true, name: true, role: true } });
  if (!target) return NextResponse.json({ error: "User not found." }, { status: 404 });
  if (target.role === "bot")
    return NextResponse.json({ error: "The Tech Genius Bot cannot be banned. Turn the welcome bot off instead." }, { status: 400 });
  const check = validateChatBanTarget({
    actorId: me.id, actorIsAdmin: isAdminEmail(me.email),
    targetId: target.id, targetIsAdmin: isAdminEmail(target.email),
  });
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: check.status });
  const reason = validateChatBanReason((input as { reason?: unknown }).reason);
  if (!reason.ok) return NextResponse.json({ error: reason.error }, { status: 400 });
  await prisma.chatBan.upsert({
    where: { userId: target.id },
    create: { userId: target.id, reason: reason.reason, bannedById: me.id },
    update: { reason: reason.reason, bannedById: me.id },
  });
  return NextResponse.json({ ok: true, banned: target.name });
}

export async function DELETE(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!isAdminEmail(me.email))
    return NextResponse.json({ error: "Only an admin can unban a user." }, { status: 403 });
  let input: unknown = null;
  try { input = await request.json(); } catch { /* fall through to query param */ }
  const targetId = (input as { userId?: unknown } | null)?.userId
    ?? new URL(request.url).searchParams.get("userId");
  if (typeof targetId !== "string" || !targetId)
    return NextResponse.json({ error: "Choose a user to unban." }, { status: 400 });
  await prisma.chatBan.deleteMany({ where: { userId: targetId } });
  return NextResponse.json({ ok: true });
}
