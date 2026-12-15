/** Group audio/video calls in private chat rooms.
 * WebRTC mesh (browser-to-browser); the server only keeps
 * call state and relays signaling (offer/answer/ICE).
 * No recording, ever. */

import { isChatRoomAdmin } from "@/lib/chatRooms";

export const CHAT_CALL_VIDEO_CAP = 8;
export const CHAT_CALL_AUDIO_CAP = 12;
/** A participant whose heartbeat is older than this is
 * treated as gone (closed app, lost network). */
export const CHAT_CALL_STALE_MS = 25_000;
export const CHAT_CALL_SIGNAL_MAX_BYTES = 64 * 1024;

export type ChatCallKind = "audio" | "video";

export function chatCallCap(kind: string): number {
  return kind === "video" ? CHAT_CALL_VIDEO_CAP : CHAT_CALL_AUDIO_CAP;
}

export function validateChatCallKind(raw: unknown):
  { ok: true; value: ChatCallKind } | { ok: false; error: string } {
  if (raw === "audio" || raw === "video") return { ok: true, value: raw };
  return { ok: false, error: "Choose an audio or video call." };
}

/** Any member may start a call in an unlocked room. In a
 * locked group only room admins start calls; plain members
 * may still join and listen/speak. Platform ban overrides. */
export function canStartChatCall(input: {
  roomActive: boolean;
  role: string | null | undefined;
  banned: boolean;
}): boolean {
  if (input.banned || !input.role) return false;
  return input.roomActive || isChatRoomAdmin(input.role);
}

/** Joining is open to every member (locked or not) until
 * the cap for the call kind is reached. */
export function canJoinChatCall(input: {
  role: string | null | undefined;
  banned: boolean;
  kind: string;
  activeParticipants: number;
  alreadyIn: boolean;
}): { ok: true } | { ok: false; error: string } {
  if (!input.role) return { ok: false, error: "You are not a member of this room." };
  if (input.banned) return { ok: false, error: "You have been banned from the chatroom." };
  if (!input.alreadyIn && input.activeParticipants >= chatCallCap(input.kind))
    return {
      ok: false,
      error: `This ${input.kind} call is full (${chatCallCap(input.kind)} people max). Try again when someone leaves.`,
    };
  return { ok: true };
}

/** Room admins end a call for everyone; the starter may
 * also end their own call. Plain members only leave. */
export function canEndChatCall(input: {
  role: string | null | undefined;
  userId: string;
  startedById: string;
}): boolean {
  return isChatRoomAdmin(input.role) || input.userId === input.startedById;
}

export function isChatCallParticipantStale(
  lastSeenAt: Date, nowMs: number = Date.now(),
): boolean {
  return nowMs - lastSeenAt.getTime() > CHAT_CALL_STALE_MS;
}

export type ChatCallSignalKind = "offer" | "answer" | "ice";

export function validateChatCallSignal(input: {
  kind: unknown; payload: unknown; fromUserId: string; toUserId: unknown;
}): { ok: true; kind: ChatCallSignalKind; payload: string; toUserId: string }
  | { ok: false; error: string } {
  if (input.kind !== "offer" && input.kind !== "answer" && input.kind !== "ice")
    return { ok: false, error: "Invalid call signal." };
  if (typeof input.toUserId !== "string" || !input.toUserId || input.toUserId.length > 100)
    return { ok: false, error: "Invalid call signal." };
  if (input.toUserId === input.fromUserId)
    return { ok: false, error: "Invalid call signal." };
  if (typeof input.payload !== "string" || !input.payload ||
      input.payload.length > CHAT_CALL_SIGNAL_MAX_BYTES)
    return { ok: false, error: "Invalid call signal." };
  try { JSON.parse(input.payload); } catch {
    return { ok: false, error: "Invalid call signal." };
  }
  return { ok: true, kind: input.kind, payload: input.payload, toUserId: input.toUserId };
}

export function formatChatCallDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  if (totalSeconds < 60) return `${totalSeconds} sec`;
  const minutes = Math.floor(totalSeconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} hr ${rest} min` : `${hours} hr`;
}

/** History line posted into the room when a call ends. */
export function chatCallHistoryText(input: {
  kind: string; startedByName: string; durationMs: number; participantCount: number;
}): string {
  const label = input.kind === "video" ? "Video call" : "Audio call";
  const people = input.participantCount === 1
    ? "1 person" : `${input.participantCount} people`;
  return `${label} ended · started by ${input.startedByName} · ${formatChatCallDuration(input.durationMs)} · ${people} joined`;
}
