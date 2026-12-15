import { prisma } from "@/lib/prisma";
import { chatCallHistoryText, isChatCallParticipantStale } from "@/lib/chatCalls";

/** Server state for private-room group calls. Membership is
 * enforced by the API route before anything here runs.
 * Ending a call posts its history line exactly once: the
 * endedAt transition is claimed with updateMany. */

export type ActiveChatCall = {
  id: string; roomId: string; startedById: string; kind: string;
  startedAt: Date;
  startedBy: { name: string };
  participants: {
    userId: string; joinedAt: Date; leftAt: Date | null;
    lastSeenAt: Date; muted: boolean; cameraOn: boolean;
    user: { name: string };
  }[];
};

async function endCall(callId: string, endedById: string | null): Promise<void> {
  if (!prisma) return;
  const db = prisma;
  const endedAt = new Date();
  const claimed = await db.chatCall.updateMany({
    where: { id: callId, endedAt: null },
    data: { endedAt, endedById },
  }).catch(() => ({ count: 0 }));
  if (claimed.count === 0) return;
  const call = await db.chatCall.findUnique({
    where: { id: callId },
    include: {
      startedBy: { select: { name: true } },
      participants: { select: { userId: true } },
    },
  }).catch(() => null);
  if (!call) return;
  await db.chatCallParticipant.updateMany({
    where: { callId, leftAt: null }, data: { leftAt: endedAt },
  }).catch(() => {});
  await db.chatMessage.create({
    data: {
      userId: call.startedById,
      roomId: call.roomId,
      body: chatCallHistoryText({
        kind: call.kind,
        startedByName: call.startedBy.name,
        durationMs: endedAt.getTime() - call.startedAt.getTime(),
        participantCount: call.participants.length,
      }),
    },
  }).catch(() => {});
}

/** The room's live call, expiring stale seats first. When
 * the last seat goes stale the call ends (history posted). */
export async function getActiveChatCall(roomId: string): Promise<ActiveChatCall | null> {
  if (!prisma) return null;
  const db = prisma;
  const call = await db.chatCall.findFirst({
    where: { roomId, endedAt: null },
    orderBy: { startedAt: "desc" },
    include: {
      startedBy: { select: { name: true } },
      participants: {
        include: { user: { select: { name: true } } },
        orderBy: { joinedAt: "asc" },
      },
    },
  }).catch(() => null);
  if (!call) return null;
  const now = Date.now();
  const stale = call.participants.filter(
    (p) => !p.leftAt && isChatCallParticipantStale(p.lastSeenAt, now));
  if (stale.length > 0) {
    await db.chatCallParticipant.updateMany({
      where: { callId: call.id, userId: { in: stale.map((p) => p.userId) }, leftAt: null },
      data: { leftAt: new Date(now) },
    }).catch(() => {});
    for (const p of stale) p.leftAt = new Date(now);
  }
  if (!call.participants.some((p) => !p.leftAt)) {
    await endCall(call.id, null);
    return null;
  }
  return call;
}

export async function endChatCall(callId: string, endedById: string): Promise<void> {
  await endCall(callId, endedById);
}

/** After a leave: if nobody remains, the call ends. */
export async function endChatCallIfEmpty(callId: string): Promise<boolean> {
  if (!prisma) return false;
  const remaining = await prisma.chatCallParticipant.count({
    where: { callId, leftAt: null },
  }).catch(() => 1);
  if (remaining > 0) return false;
  await endCall(callId, null);
  return true;
}

export function chatCallView(call: ActiveChatCall, myUserId: string) {
  const active = call.participants.filter((p) => !p.leftAt);
  return {
    id: call.id,
    kind: call.kind,
    startedById: call.startedById,
    startedByName: call.startedBy.name,
    startedAt: call.startedAt.toISOString(),
    participantCount: active.length,
    participants: active.map((p) => ({
      userId: p.userId,
      name: p.user.name,
      mine: p.userId === myUserId,
      muted: p.muted,
      cameraOn: p.cameraOn,
      joinedAt: p.joinedAt.toISOString(),
    })),
    joined: active.some((p) => p.userId === myUserId),
  };
}
