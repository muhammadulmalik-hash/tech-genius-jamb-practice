import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin";
import { CHAT_PAGE_SIZE, chatCooldownRetryAfterSeconds, validateChatMessage } from "@/lib/chat";
import { CHAT_IP_RULE, chatIpKey, clientIp, isBlocked, recordHit, retryAfterMessage } from "@/lib/rateLimit";

/** Student chatroom: every signed-in user reads and posts.
 * GET latest messages (oldest first for display), POST one.
 * Spam brakes: one message per user every 10 seconds, a
 * per-address cap, no links/phone numbers, and the same
 * message twice in a minute is refused. */
export async function GET() {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const rows = await prisma.chatMessage.findMany({
    where: { deletedAt: null },
    orderBy: { createdAt: "desc" },
    take: CHAT_PAGE_SIZE,
    include: { user: { select: { name: true } } },
  });
  return NextResponse.json({
    me: user.id,
    isAdmin: isAdminEmail(user.email),
    messages: rows.reverse().map((m) => ({
      id: m.id, body: m.body, name: m.user.name, mine: m.userId === user.id,
      createdAt: m.createdAt.toISOString(),
    })),
  });
}

export async function POST(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const ipKey = chatIpKey(clientIp(request));
  const blocked = await isBlocked(ipKey);
  if (blocked.blocked)
    return NextResponse.json({ error: `You are sending too fast. ${retryAfterMessage(blocked.retryAfterSeconds)}` }, { status: 429 });
  let input: unknown;
  try { input = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }); }
  const parsed = validateChatMessage(input);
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
    const duplicate = await tx.chatMessage.findFirst({
      where: { userId: user.id, body: parsed.body, createdAt: { gt: new Date(Date.now() - 60_000) } },
      select: { id: true },
    });
    if (duplicate) return { kind: "duplicate" as const };
    const row = await tx.chatMessage.create({ data: { userId: user.id, body: parsed.body } });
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
  await recordHit(ipKey, CHAT_IP_RULE);
  return NextResponse.json({ ok: true, id: result.id });
}
