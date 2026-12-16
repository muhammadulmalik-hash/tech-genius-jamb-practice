import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  BOT_EMAIL, BOT_NAME, BOT_SESSION_ID, BOT_USER_ID, BOT_WELCOME_DELAY_MS,
  botWelcome, decideWelcomePost,
} from "@/lib/chatBot";

/**
 * Tech Genius Bot engine — welcome only (2026-12-15).
 * A student's first-ever chatroom message queues a one-time
 * welcome; chatroom polls post it under an advisory lock, at
 * most one bot message every 10 seconds, so concurrent polls
 * never double-post and several first-timers never spam.
 * No prompts, no sessions, no tagged/FAQ replies: nothing
 * else can queue or post. Bot messages never send push
 * notifications; they count toward the unread badge.
 * Admin control is a plain On/Off switch (default On).
 * First messages dropped while Off are marked welcomed
 * without a welcome, so they are never welcomed later.
 */

async function ensureBotUser(tx: Prisma.TransactionClient) {
  await tx.user.upsert({
    where: { id: BOT_USER_ID },
    create: { id: BOT_USER_ID, email: BOT_EMAIL, name: BOT_NAME, role: "bot" },
    update: { name: BOT_NAME, role: "bot" },
  });
}

export type BotStatus = { welcomeEnabled: boolean };

export async function getBotStatus(): Promise<BotStatus> {
  if (!prisma) return { welcomeEnabled: true };
  const s = await prisma.chatBotSession.findUnique({
    where: { id: BOT_SESSION_ID },
    select: { welcomeEnabled: true },
  }).catch(() => null);
  // No settings row yet = default On.
  return { welcomeEnabled: s?.welcomeEnabled ?? true };
}

/** Admin On/Off switch. Turning Off also cancels any queued
 * welcome and clears any legacy session state. */
export async function setWelcomeEnabled(welcomeEnabled: boolean): Promise<BotStatus> {
  if (!prisma) throw new Error("Chat is not set up yet.");
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('chat:bot'))`;
    await tx.chatBotSession.upsert({
      where: { id: BOT_SESSION_ID },
      create: { id: BOT_SESSION_ID, welcomeEnabled },
      update: { welcomeEnabled, active: false, endsAt: null, nextPromptAt: null },
    });
    if (!welcomeEnabled) await tx.chatBotQueue.deleteMany({});
  });
  return { welcomeEnabled };
}

/**
 * A student posted. Only a first-ever chatroom message does
 * anything: it queues a one-time welcome when the bot is On.
 * Admins are excluded. Banned students never reach here —
 * posting is refused. Tagging or replying to the bot does
 * nothing; the bot does not answer questions.
 */
export async function noteStudentMessage(input: {
  userId: string;
  userName: string;
  messageId: string;
  isAdmin?: boolean;
}) {
  if (!prisma || input.isAdmin) return;
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('chat:bot'))`;
    const prior = await tx.chatMessage.count({
      where: { userId: input.userId, roomId: null, id: { not: input.messageId } },
    });
    if (prior > 0) return;
    const welcomed = await tx.chatWelcome.findUnique({ where: { userId: input.userId } });
    if (welcomed) return;
    // Mark first, atomically under the lock: once per user
    // ever, including first messages dropped while Off.
    await tx.chatWelcome.create({ data: { userId: input.userId } });
    const s = await tx.chatBotSession.upsert({
      where: { id: BOT_SESSION_ID },
      create: { id: BOT_SESSION_ID },
      update: {},
    });
    if (!s.welcomeEnabled) return;
    await tx.chatBotQueue.create({
      data: {
        kind: "welcome",
        body: botWelcome(input.userName),
        replyToId: input.messageId,
        dueAt: new Date(now.getTime() + BOT_WELCOME_DELAY_MS),
      },
    });
  }).catch(() => { /* bot must never break student posting */ });
}

/** Poll-driven: post at most one due welcome, nothing else.
 * Legacy queued replies/prompts are deleted, never posted,
 * and any legacy session state is cleared. */
export async function maybeRunChatBot() {
  if (!prisma) return;
  const now = new Date();
  // Cheap due-check first: public chat polls every 2 seconds,
  // and almost always no welcome is due. One indexed lookup
  // replaces a transaction (lock + legacy cleanup + session +
  // queue reads) on every poll. When a welcome IS due the
  // transaction below re-checks under the lock, so posting,
  // timing and once-only behaviour are unchanged.
  const dueCheck = await prisma.chatBotQueue.findFirst({
    where: { kind: "welcome", dueAt: { lte: now } },
    select: { id: true },
  }).catch(() => null);
  if (!dueCheck) return;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('chat:bot'))`;
    await tx.chatBotQueue.deleteMany({ where: { kind: { not: "welcome" } } });
    const s = await tx.chatBotSession.findUnique({ where: { id: BOT_SESSION_ID } });
    if (s?.active) {
      await tx.chatBotSession.update({
        where: { id: BOT_SESSION_ID },
        data: { active: false, endsAt: null, nextPromptAt: null },
      });
    }
    const due = await tx.chatBotQueue.findFirst({
      where: { kind: "welcome", dueAt: { lte: now } },
      orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }],
    }).catch(() => null);
    const welcomeEnabled = s?.welcomeEnabled ?? true;
    if (!decideWelcomePost({
      welcomeEnabled,
      hasDueWelcome: Boolean(due),
      lastBotMessageAt: s?.lastBotMessageAt ?? null,
    }, now) || !due) return;
    await ensureBotUser(tx);
    const posted = await tx.chatMessage.create({
      data: { userId: BOT_USER_ID, body: due.body, isBot: true, replyToId: due.replyToId },
      select: { createdAt: true },
    });
    await tx.chatBotQueue.delete({ where: { id: due.id } });
    await tx.chatBotSession.upsert({
      where: { id: BOT_SESSION_ID },
      create: { id: BOT_SESSION_ID, lastBotMessageAt: posted.createdAt },
      update: { lastBotMessageAt: posted.createdAt },
    });
  }).catch(() => { /* bot must never break chatroom reads */ });
}
