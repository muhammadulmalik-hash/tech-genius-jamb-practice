import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin";
import { canDeleteChatMessage } from "@/lib/chat";

/** Delete a chatroom message: its author, or an admin. Soft
 * delete — students stop seeing it, moderation keeps the record. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await params;
  const message = await prisma.chatMessage.findUnique({ where: { id }, select: { userId: true } });
  if (!message) return NextResponse.json({ error: "Message not found." }, { status: 404 });
  if (!canDeleteChatMessage(user.id, isAdminEmail(user.email), message.userId))
    return NextResponse.json({ error: "You can only delete your own messages." }, { status: 403 });
  await prisma.chatMessage.update({ where: { id }, data: { deletedAt: new Date() } });
  await prisma.chatReport.updateMany({ where: { messageId: id, status: "open" }, data: { status: "reviewed" } });
  return NextResponse.json({ ok: true });
}
