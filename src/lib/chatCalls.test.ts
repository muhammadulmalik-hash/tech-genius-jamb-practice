import { describe, expect, it } from "vitest";
import {
  CHAT_CALL_AUDIO_CAP, CHAT_CALL_VIDEO_CAP, canEndChatCall, canJoinChatCall,
  canStartChatCall, chatCallHistoryText, formatChatCallDuration,
  isChatCallParticipantStale, validateChatCallKind, validateChatCallSignal,
} from "@/lib/chatCalls";

describe("group call rules", () => {
  it("any member starts in an unlocked room; locked room admins only", () => {
    expect(canStartChatCall({ roomActive: true, role: "member", banned: false })).toBe(true);
    expect(canStartChatCall({ roomActive: false, role: "member", banned: false })).toBe(false);
    expect(canStartChatCall({ roomActive: false, role: "admin", banned: false })).toBe(true);
    expect(canStartChatCall({ roomActive: false, role: "owner", banned: false })).toBe(true);
    expect(canStartChatCall({ roomActive: true, role: null, banned: false })).toBe(false);
    expect(canStartChatCall({ roomActive: true, role: "owner", banned: true })).toBe(false);
  });

  it("caps: 8 video, 12 audio; members may join a locked room call", () => {
    expect(CHAT_CALL_VIDEO_CAP).toBe(8);
    expect(CHAT_CALL_AUDIO_CAP).toBe(12);
    expect(canJoinChatCall({ role: "member", banned: false, kind: "video", activeParticipants: 7, alreadyIn: false }).ok).toBe(true);
    expect(canJoinChatCall({ role: "member", banned: false, kind: "video", activeParticipants: 8, alreadyIn: false }).ok).toBe(false);
    expect(canJoinChatCall({ role: "member", banned: false, kind: "audio", activeParticipants: 11, alreadyIn: false }).ok).toBe(true);
    expect(canJoinChatCall({ role: "member", banned: false, kind: "audio", activeParticipants: 12, alreadyIn: false }).ok).toBe(false);
    // Rejoining your own seat is never refused by the cap.
    expect(canJoinChatCall({ role: "member", banned: false, kind: "video", activeParticipants: 8, alreadyIn: true }).ok).toBe(true);
    expect(canJoinChatCall({ role: null, banned: false, kind: "audio", activeParticipants: 0, alreadyIn: false }).ok).toBe(false);
    expect(canJoinChatCall({ role: "member", banned: true, kind: "audio", activeParticipants: 0, alreadyIn: false }).ok).toBe(false);
  });

  it("only room admins or the starter end for everyone", () => {
    expect(canEndChatCall({ role: "admin", userId: "a", startedById: "b" })).toBe(true);
    expect(canEndChatCall({ role: "member", userId: "b", startedById: "b" })).toBe(true);
    expect(canEndChatCall({ role: "member", userId: "a", startedById: "b" })).toBe(false);
  });

  it("stale heartbeat expires the participant", () => {
    const now = Date.now();
    expect(isChatCallParticipantStale(new Date(now - 10_000), now)).toBe(false);
    expect(isChatCallParticipantStale(new Date(now - 60_000), now)).toBe(true);
  });

  it("signal validation scopes sender/recipient and payload", () => {
    const good = validateChatCallSignal({
      kind: "offer", payload: JSON.stringify({ type: "offer", sdp: "x" }),
      fromUserId: "a", toUserId: "b",
    });
    expect(good.ok).toBe(true);
    expect(validateChatCallSignal({ kind: "offer", payload: "{}", fromUserId: "a", toUserId: "a" }).ok).toBe(false);
    expect(validateChatCallSignal({ kind: "hack", payload: "{}", fromUserId: "a", toUserId: "b" }).ok).toBe(false);
    expect(validateChatCallSignal({ kind: "ice", payload: "not json", fromUserId: "a", toUserId: "b" }).ok).toBe(false);
    expect(validateChatCallSignal({ kind: "ice", payload: "x".repeat(70_000), fromUserId: "a", toUserId: "b" }).ok).toBe(false);
  });

  it("kind, duration and history text", () => {
    expect(validateChatCallKind("video").ok).toBe(true);
    expect(validateChatCallKind("screen").ok).toBe(false);
    expect(formatChatCallDuration(45_000)).toBe("45 sec");
    expect(formatChatCallDuration(12 * 60_000)).toBe("12 min");
    expect(formatChatCallDuration(75 * 60_000)).toBe("1 hr 15 min");
    expect(chatCallHistoryText({
      kind: "video", startedByName: "Ada", durationMs: 12 * 60_000, participantCount: 4,
    })).toBe("Video call ended · started by Ada · 12 min · 4 people joined");
  });
});
