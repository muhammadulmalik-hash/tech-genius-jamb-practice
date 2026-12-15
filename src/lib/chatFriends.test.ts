import { describe, expect, it } from "vitest";
import {
  canSendFriendRequest, canUseDirectChat, chatPairKey, dmPreview,
  dmReadState, friendRerequestCooldownLeftMs, friendshipStatusFor, isTypingFresh,
} from "./chatFriends";

const now = new Date("2026-12-15T15:30:00Z").getTime();

describe("chatPairKey", () => {
  it("is order-independent", () => {
    expect(chatPairKey("b", "a")).toBe(chatPairKey("a", "b"));
  });
});

describe("friendshipStatusFor", () => {
  it("maps pending direction, accepted and declined", () => {
    const row = { requesterId: "a", addresseeId: "b", status: "pending" };
    expect(friendshipStatusFor(row, "a")).toBe("pending-outgoing");
    expect(friendshipStatusFor(row, "b")).toBe("pending-incoming");
    expect(friendshipStatusFor({ ...row, status: "accepted" }, "a")).toBe("friends");
    expect(friendshipStatusFor({ ...row, status: "declined" }, "a")).toBe("declined");
    expect(friendshipStatusFor(null, "a")).toBe("none");
  });
});

describe("friendRerequestCooldownLeftMs", () => {
  it("declined requester waits 24h; decliner may ask at once", () => {
    const row = { requesterId: "a", status: "declined", declinedAt: new Date(now - 60_000) };
    expect(friendRerequestCooldownLeftMs(row, "a", now)).toBeGreaterThan(23 * 3600_000);
    expect(friendRerequestCooldownLeftMs(row, "b", now)).toBe(0);
    const old = { ...row, declinedAt: new Date(now - 25 * 3600_000) };
    expect(friendRerequestCooldownLeftMs(old, "a", now)).toBe(0);
  });
});

describe("canSendFriendRequest", () => {
  const base = { selfId: "a", targetId: "b", status: "none" as const, blockedEitherWay: false, cooldownLeftMs: 0, requestsLastHour: 0 };
  it("allows a fresh request", () => expect(canSendFriendRequest(base).ok).toBe(true));
  it("refuses self, blocked, friends, pending both ways", () => {
    expect(canSendFriendRequest({ ...base, targetId: "a" }).ok).toBe(false);
    expect(canSendFriendRequest({ ...base, blockedEitherWay: true }).ok).toBe(false);
    expect(canSendFriendRequest({ ...base, status: "friends" }).ok).toBe(false);
    expect(canSendFriendRequest({ ...base, status: "pending-outgoing" }).ok).toBe(false);
    expect(canSendFriendRequest({ ...base, status: "pending-incoming" }).ok).toBe(false);
  });
  it("refuses during decline cooldown and past the hourly limit", () => {
    expect(canSendFriendRequest({ ...base, cooldownLeftMs: 1000 }).ok).toBe(false);
    expect(canSendFriendRequest({ ...base, requestsLastHour: 10 }).ok).toBe(false);
    expect(canSendFriendRequest({ ...base, requestsLastHour: 9 }).ok).toBe(true);
  });
});

describe("canUseDirectChat", () => {
  it("only accepted unblocked friends", () => {
    expect(canUseDirectChat("friends", false)).toBe(true);
    expect(canUseDirectChat("friends", true)).toBe(false);
    expect(canUseDirectChat("pending-outgoing", false)).toBe(false);
    expect(canUseDirectChat("none", false)).toBe(false);
  });
});

describe("dmReadState", () => {
  const createdAt = new Date(now);
  it("sent -> delivered -> read", () => {
    expect(dmReadState({ createdAt, friendLastReadAt: null, friendLastSeenAt: null })).toBe("sent");
    expect(dmReadState({ createdAt, friendLastReadAt: null, friendLastSeenAt: new Date(now + 1) })).toBe("delivered");
    expect(dmReadState({ createdAt, friendLastReadAt: new Date(now + 2), friendLastSeenAt: null })).toBe("read");
    expect(dmReadState({ createdAt, friendLastReadAt: new Date(now - 1), friendLastSeenAt: new Date(now - 1) })).toBe("sent");
  });
});

describe("isTypingFresh / dmPreview", () => {
  it("typing expires after a few seconds", () => {
    expect(isTypingFresh(new Date(now - 1000), now)).toBe(true);
    expect(isTypingFresh(new Date(now - 60_000), now)).toBe(false);
    expect(isTypingFresh(null, now)).toBe(false);
  });
  it("previews text, voice, photo, file and empty threads", () => {
    const m = { body: "Hello there", imageType: null, voiceType: null, fileName: null, mine: false };
    expect(dmPreview(m)).toBe("Hello there");
    expect(dmPreview({ ...m, mine: true })).toBe("You: Hello there");
    expect(dmPreview({ ...m, body: "", voiceType: "audio/webm" })).toContain("Voice note");
    expect(dmPreview({ ...m, body: "", imageType: "image/jpeg" })).toContain("Photo");
    expect(dmPreview({ ...m, body: "", fileName: "notes.pdf" })).toContain("notes.pdf");
    expect(dmPreview(null)).toContain("Say hello");
  });
});
