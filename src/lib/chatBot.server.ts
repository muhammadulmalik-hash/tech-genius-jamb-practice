import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  BOT_CLOSING, BOT_EMAIL, BOT_FALLBACK, BOT_NAME, BOT_OPENING,
  BOT_PROMPT_INTERVAL_MS, BOT_REPLY_DELAY_MS, BOT_SESSION_ID, BOT_USER_ID,
  botAnswer, botPromptAt, botWelcome, decideBotAction, mentionsBot,
} from "@/lib/chatBot";

/**
 * Tech Genius Bot engine. Server-driven from chatroom polls:
 * every GET /api/chat calls maybeRunChatBot(), which under an
 * advisory lock posts at most one due bot message (prompt,
 * helpful reply, or closing), so concurrent polls can never
 * double-post. Bot messages never send push notifications;
 * they do count toward the unread badge like normal messages.
 */

async function ensureBotUser(tx: Prisma.TransactionClient) {
  await tx.user.upsert({
    where: { id: BOT_USER_ID },
    create: { id: BOT_USER_ID, email: BOT_EMAIL, name: BOT_NAME, role: "bot" },
    update: { name: BOT_NAME, role: "bot" },
  });
}

async function postBotMessage(
  tx: Prisma.TransactionClient,
  body: string,
  replyToId: string | null = null,
) {
  await ensureBotUser(tx);
  return tx.chatMessage.create({
    data: { userId: BOT_USER_ID, body, isBot: true, replyToId },
    select: { id: true, createdAt: true },
  });
}

export type BotStatus = {
  active: boolean;
  endsAt: string | null;
  startedAt: string | null;
};

export async function getBotStatus(): Promise<BotStatus> {
  if (!prisma) return { active: false, endsAt: null, startedAt: null };
  const s = await prisma.chatBotSession.findUnique({
    where: { id: BOT_SESSION_ID },
    select: { active: true, endsAt: true, startedAt: true },
  }).catch(() => null);
  if (!s) return { active: false, endsAt: null, startedAt: null };
  const active = s.active && (!s.endsAt || s.endsAt.getTime() > Date.now());
  return {
    active,
    endsAt: active ? s.endsAt?.toISOString() ?? null : null,
    startedAt: s.startedAt?.toISOString() ?? null,
  };
}

/** Admin starts a session; first prompt posts immediately. */
export async function startBotSession(adminId: string, minutes: number | null) {
  if (!prisma) throw new Error("Chat is not set up yet.");
  const now = new Date();
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('chat:bot'))`;
    const existing = await tx.chatBotSession.findUnique({ where: { id: BOT_SESSION_ID } });
    const endsAt = minutes === null ? null : new Date(now.getTime() + minutes * 60_000);
    // Respect the bot's own 10-second spacing on a quick restart.
    const rateOk = !existing?.lastBotMessageAt ||
      now.getTime() - existing.lastBotMessageAt.getTime() >= 10_000;
    let lastBotMessageAt = existing?.lastBotMessageAt ?? null;
    let promptsPosted = 0;
    if (rateOk) {
      const opening = await postBotMessage(tx, BOT_OPENING);
      lastBotMessageAt = opening.createdAt;
      promptsPosted = 1;
    }
    await tx.chatBotSession.upsert({
      where: { id: BOT_SESSION_ID },
      create: {
        id: BOT_SESSION_ID, active: true, startedById: adminId, startedAt: now, endsAt,
        nextPromptAt: new Date(now.getTime() + (rateOk ? BOT_PROMPT_INTERVAL_MS : 10_000)),
        promptIndex: existing?.promptIndex ?? 0, promptsPosted,
        unansweredPrompts: promptsPosted, lastBotMessageAt,
      },
      update: {
        active: true, startedById: adminId, startedAt: now, endsAt,
        nextPromptAt: new Date(now.getTime() + (rateOk ? BOT_PROMPT_INTERVAL_MS : 10_000)),
        promptsPosted, unansweredPrompts: promptsPosted, lastBotMessageAt,
      },
    });
    return { active: true, endsAt: endsAt?.toISOString() ?? null, startedAt: now.toISOString() };
  });
}

/** Admin stops now; pending prompts/replies are cancelled. */
export async function stopBotSession() {
  if (!prisma) throw new Error("Chat is not set up yet.");
  await prisma.chatBotSession.updateMany({
    where: { id: BOT_SESSION_ID },
    data: { active: false, endsAt: null, nextPromptAt: null },
  });
  // Discussion replies cancel with the session; queued
  // first-message welcomes still post (greeting, not session).
  await prisma.chatBotQueue.deleteMany({ where: { kind: "reply" } }).catch(() => {});
  return { active: false, endsAt: null, startedAt: null };
}

/**
 * A student posted. First-ever message queues a one-time
 * welcome (always, session or not). Replying to the bot or
 * tagging/mentioning it queues a helpful reply from the
 * knowledge base. Queue posts one message at a time, at most
 * every 10 seconds, so several first-timers never spam.
 * Banned students never reach here — posting is refused.
 */
export async function noteStudentMessage(input: {
  userId: string;
  userName: string;
  body: string;
  messageId: string;
  replyToIsBot: boolean;
  isAdmin?: boolean;
}) {
  if (!prisma) return;
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('chat:bot'))`;
    // Ensure the singleton row exists for rate-limit tracking
    // even before any session has ever run.
    const s = await tx.chatBotSession.upsert({
      where: { id: BOT_SESSION_ID },
      create: { id: BOT_SESSION_ID },
      update: {},
    });
    const sessionLive = s.active && (!s.endsAt || s.endsAt.getTime() > now.getTime());
    if (sessionLive) {
      await tx.chatBotSession.update({
        where: { id: BOT_SESSION_ID },
        data: {
          unansweredPrompts: 0,
          ...(s.unansweredPrompts >= 2
            ? { nextPromptAt: new Date(now.getTime() + BOT_PROMPT_INTERVAL_MS) }
            : {}),
        },
      });
    }
    const dueAt = new Date(now.getTime() + BOT_REPLY_DELAY_MS);
    // Welcome: first-ever message, once per student ever.
    const prior = await tx.chatMessage.count({
      where: { userId: input.userId, id: { not: input.messageId } },
    });
    if (prior === 0 && !input.isAdmin) {
      const welcomed = await tx.chatWelcome.findUnique({ where: { userId: input.userId } });
      if (!welcomed) {
        await tx.chatWelcome.create({ data: { userId: input.userId } });
        await tx.chatBotQueue.create({
          data: { kind: "welcome", body: botWelcome(input.userName), replyToId: input.messageId, dueAt },
        });
        return;
      }
    }
    // Helpful reply: reply-to-bot or tag/mention. Works while
    // a session runs; outside a session only welcomes post, so
    // a mention then still gets answered as a greeting service.
    if (input.replyToIsBot || mentionsBot(input.body)) {
      const queued = await tx.chatBotQueue.count();
      if (queued < 20) {
        await tx.chatBotQueue.create({
          data: {
            kind: "reply",
            body: botAnswer(input.body) ?? BOT_FALLBACK,
            replyToId: input.messageId,
            dueAt,
          },
        });
      }
    }
  }).catch(() => { /* bot must never break student posting */ });
}

/** Poll-driven engine: post at most one due bot message. */
export async function maybeRunChatBot() {
  if (!prisma) return;
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('chat:bot'))`;
    const s = await tx.chatBotSession.findUnique({ where: { id: BOT_SESSION_ID } });
    const due = await tx.chatBotQueue.findFirst({
      where: { dueAt: { lte: now } },
      orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }],
    }).catch(() => null);
    if (!s && !due) return;
    const state = {
      active: s?.active ?? false,
      endsAt: s?.endsAt ?? null,
      nextPromptAt: s?.nextPromptAt ?? null,
      hasDueQueue: Boolean(due),
      lastBotMessageAt: s?.lastBotMessageAt ?? null,
      promptsPosted: s?.promptsPosted ?? 0,
      unansweredPrompts: s?.unansweredPrompts ?? 0,
    };
    const action = decideBotAction(state, now);
    if (!action) return;
    if (action === "expire" && s) {
      const rateOk = !s.lastBotMessageAt ||
        now.getTime() - s.lastBotMessageAt.getTime() >= 10_000;
      let lastBotMessageAt = s.lastBotMessageAt;
      if (rateOk && s.promptsPosted > 0) {
        const closing = await postBotMessage(tx, BOT_CLOSING);
        lastBotMessageAt = closing.createdAt;
      }
      await tx.chatBotSession.update({
        where: { id: BOT_SESSION_ID },
        data: { active: false, endsAt: null, nextPromptAt: null, lastBotMessageAt },
      });
      await tx.chatBotQueue.deleteMany({ where: { kind: "reply" } });
      return;
    }
    if (action === "reply" && due) {
      const posted = await postBotMessage(tx, due.body, due.replyToId);
      await tx.chatBotQueue.delete({ where: { id: due.id } });
      await tx.chatBotSession.upsert({
        where: { id: BOT_SESSION_ID },
        create: { id: BOT_SESSION_ID, lastBotMessageAt: posted.createdAt },
        update: { lastBotMessageAt: posted.createdAt },
      });
      return;
    }
    if (action === "prompt" && s) {
      const posted = await postBotMessage(tx, botPromptAt(s.promptIndex));
      await tx.chatBotSession.update({
        where: { id: BOT_SESSION_ID },
        data: {
          lastBotMessageAt: posted.createdAt,
          promptIndex: s.promptIndex + 1,
          promptsPosted: s.promptsPosted + 1,
          unansweredPrompts: s.unansweredPrompts + 1,
          nextPromptAt: new Date(now.getTime() + BOT_PROMPT_INTERVAL_MS),
        },
      });
    }
  }).catch(() => { /* bot must never break chatroom reads */ });
}
