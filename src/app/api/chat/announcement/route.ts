import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin";
import { CHAT_ANNOUNCEMENT_ID, validateChatAnnouncement } from "@/lib/chat";

/** Chatroom-top announcement: admin-only create/update/remove.
 * Students read it through GET /api/chat; they cannot modify it. */
async function requireAdmin() {
  const user = await getCurrentUser();
  if (!user) return { error: NextResponse.json({ error: "Sign in first." }, { status: 401 }) };
  if (!isAdminEmail(user.email)) return { error: NextResponse.json({ error: "Admin only." }, { status: 403 }) };
  return { user };
}

export async function POST(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const gate = await requireAdmin();
  if (gate.error) return gate.error;
  let input: unknown;
  try { input = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }); }
  const parsed = validateChatAnnouncement(input);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const row = await prisma.chatAnnouncement.upsert({
    where: { id: CHAT_ANNOUNCEMENT_ID },
    create: { id: CHAT_ANNOUNCEMENT_ID, body: parsed.body, updatedById: gate.user.id },
    update: { body: parsed.body, updatedById: gate.user.id },
  });
  return NextResponse.json({ ok: true, announcement: { body: row.body, updatedAt: row.updatedAt.toISOString() } });
}

export async function DELETE() {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const gate = await requireAdmin();
  if (gate.error) return gate.error;
  await prisma.chatAnnouncement.deleteMany({ where: { id: CHAT_ANNOUNCEMENT_ID } });
  return NextResponse.json({ ok: true, announcement: null });
}
