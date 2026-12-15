import { NextResponse, after } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getRoomMembership } from "@/lib/chatRooms.server";
import {
  canEndChatCall, canJoinChatCall, canStartChatCall,
  validateChatCallKind, validateChatCallSignal,
} from "@/lib/chatCalls";
import {
  chatCallView, endChatCall, endChatCallIfEmpty, getActiveChatCall,
} from "@/lib/chatCalls.server";
import { sendChatPush } from "@/lib/push.server";

/** Group audio/video call in one private room. Members only
 * on every action; non-members get 403 and learn nothing.
 * GET: live call state + my pending WebRTC signals.
 * POST actions: start | join | leave | end | heartbeat |
 * signal. Media never touches the server (WebRTC mesh);
 * signals are relayed through ChatCallSignal rows. */

async function context(id: string) {
  if (!prisma) return { error: NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 }) };
  const user = await getCurrentUser();
  if (!user) return { error: NextResponse.json({ error: "Sign in first." }, { status: 401 }) };
  const membership = await getRoomMembership(id, user.id);
  if (!membership)
    return { error: NextResponse.json({ error: "You are not a member of this room." }, { status: 403 }) };
  const ban = await prisma.chatBan.findUnique({
    where: { userId: user.id }, select: { id: true },
  }).catch(() => null);
  return { user, membership, banned: Boolean(ban), db: prisma };
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await context(id);
  if (ctx.error) return ctx.error;
  const { user, db } = ctx;
  const call = await getActiveChatCall(id);
  if (!call) return NextResponse.json({ call: null, signals: [] });
  const sinceRaw = Number(new URL(request.url).searchParams.get("since") ?? 0);
  const since = Number.isFinite(sinceRaw) && sinceRaw > 0 ? Math.floor(sinceRaw) : 0;
  const joined = call.participants.some((p) => p.userId === user.id && !p.leftAt);
  const signals = joined ? await db.chatCallSignal.findMany({
    where: { callId: call.id, toUserId: user.id, id: { gt: since } },
    orderBy: { id: "asc" }, take: 200,
    select: { id: true, fromUserId: true, kind: true, payload: true },
  }).catch(() => []) : [];
  return NextResponse.json({ call: chatCallView(call, user.id), signals });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await context(id);
  if (ctx.error) return ctx.error;
  const { user, membership, banned, db } = ctx;
  let input: Record<string, unknown>;
  try { input = (await request.json()) as Record<string, unknown>; }
  catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }); }
  const action = input.action;

  if (action === "start") {
    if (!canStartChatCall({ roomActive: membership.room.active, role: membership.role, banned }))
      return NextResponse.json({
        error: banned
          ? "You have been banned from the chatroom."
          : "This group is locked. Only admins can start a call; members can join.",
      }, { status: 403 });
    const kind = validateChatCallKind(input.kind);
    if (!kind.ok) return NextResponse.json({ error: kind.error }, { status: 400 });
    const existing = await getActiveChatCall(id);
    if (existing)
      return NextResponse.json({ call: chatCallView(existing, user.id), alreadyActive: true });
    const call = await db.chatCall.create({
      data: { roomId: id, startedById: user.id, kind: kind.value },
    });
    await db.chatCallParticipant.create({
      data: {
        callId: call.id, userId: user.id,
        cameraOn: kind.value === "video",
      },
    });
    // One push per call to the other room members; tap
    // opens the room where the Join banner waits.
    after(async () => {
      const members = await db.chatRoomMember.findMany({
        where: { roomId: id, userId: { not: user.id } },
        select: { userId: true },
      }).catch(() => []);
      await sendChatPush({
        senderId: user.id,
        recipientUserIds: members.map((m) => m.userId),
        bypassThrottle: true,
        payload: {
          title: membership.room.name,
          body: `${user.name} started a ${kind.value} call. Tap to join.`,
          url: `/chatroom?roomId=${id}`,
          tag: `tg-call-${call.id}`,
        },
      }).catch(() => {});
    });
    const active = await getActiveChatCall(id);
    return NextResponse.json({ call: active ? chatCallView(active, user.id) : null });
  }

  const call = await getActiveChatCall(id);
  if (!call) return NextResponse.json({ error: "There is no live call in this room." }, { status: 409 });
  const activeParticipants = call.participants.filter((p) => !p.leftAt);
  const mine = activeParticipants.find((p) => p.userId === user.id);

  if (action === "join") {
    const verdict = canJoinChatCall({
      role: membership.role, banned, kind: call.kind,
      activeParticipants: activeParticipants.length, alreadyIn: Boolean(mine),
    });
    if (!verdict.ok) return NextResponse.json({ error: verdict.error }, { status: 403 });
    await db.chatCallParticipant.upsert({
      where: { callId_userId: { callId: call.id, userId: user.id } },
      create: {
        callId: call.id, userId: user.id, cameraOn: call.kind === "video",
      },
      update: {
        leftAt: null, lastSeenAt: new Date(),
        cameraOn: call.kind === "video",
      },
    });
    const active = await getActiveChatCall(id);
    return NextResponse.json({ call: active ? chatCallView(active, user.id) : null });
  }

  if (!mine && action !== "end")
    return NextResponse.json({ error: "Join the call first." }, { status: 403 });

  if (action === "leave") {
    await db.chatCallParticipant.updateMany({
      where: { callId: call.id, userId: user.id, leftAt: null },
      data: { leftAt: new Date() },
    }).catch(() => {});
    const ended = await endChatCallIfEmpty(call.id);
    const active = ended ? null : await getActiveChatCall(id);
    return NextResponse.json({ ok: true, call: active ? chatCallView(active, user.id) : null });
  }

  if (action === "end") {
    if (!canEndChatCall({ role: membership.role, userId: user.id, startedById: call.startedById }))
      return NextResponse.json({ error: "Only a room admin or the person who started the call can end it for everyone." }, { status: 403 });
    await endChatCall(call.id, user.id);
    return NextResponse.json({ ok: true, call: null });
  }

  if (action === "heartbeat") {
    await db.chatCallParticipant.updateMany({
      where: { callId: call.id, userId: user.id, leftAt: null },
      data: {
        lastSeenAt: new Date(),
        ...(typeof input.muted === "boolean" ? { muted: input.muted } : {}),
        ...(typeof input.cameraOn === "boolean" ? { cameraOn: input.cameraOn } : {}),
      },
    }).catch(() => {});
    return NextResponse.json({ ok: true });
  }

  if (action === "signal") {
    const verdict = validateChatCallSignal({
      kind: input.kind, payload: input.payload,
      fromUserId: user.id, toUserId: input.toUserId,
    });
    if (!verdict.ok) return NextResponse.json({ error: verdict.error }, { status: 400 });
    // Recipient must be a live participant of THIS call.
    if (!activeParticipants.some((p) => p.userId === verdict.toUserId))
      return NextResponse.json({ error: "That person is not in this call." }, { status: 403 });
    const signal = await db.chatCallSignal.create({
      data: {
        callId: call.id, fromUserId: user.id,
        toUserId: verdict.toUserId, kind: verdict.kind, payload: verdict.payload,
      },
      select: { id: true },
    });
    return NextResponse.json({ ok: true, signalId: signal.id });
  }

  return NextResponse.json({ error: "Unknown call action." }, { status: 400 });
}
