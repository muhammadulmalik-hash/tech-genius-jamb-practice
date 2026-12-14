import { describe, expect, it } from "vitest";
import { CHAT_COOLDOWN_MS, chatCooldownRetryAfterSeconds, mergeChatMessages, splitChatPage, validateChatMessage, type ChatMessageView } from "./chat";

describe("validateChatMessage", () => {
  it("accepts and tidies a normal message", () => {
    expect(validateChatMessage({ body: "  Who  is revising Physics? " })).toEqual({
      ok: true, body: "Who is revising Physics?",
    });
  });
  it("rejects empty and over-long messages", () => {
    expect(validateChatMessage({ body: "   " }).ok).toBe(false);
    expect(validateChatMessage({ body: "a".repeat(501) }).ok).toBe(false);
    expect(validateChatMessage(null).ok).toBe(false);
  });
  it("rejects links and phone numbers (spam brake)", () => {
    expect(validateChatMessage({ body: "join www.example.com now" }).ok).toBe(false);
    expect(validateChatMessage({ body: "call 0803 123 4567" }).ok).toBe(false);
  });
});

describe("chatCooldownRetryAfterSeconds (one message every 10 seconds)", () => {
  const sentAt = new Date("2026-12-14T07:40:00.000Z");

  it("allows the first message and one exactly 10 seconds later", () => {
    expect(CHAT_COOLDOWN_MS).toBe(10_000);
    expect(chatCooldownRetryAfterSeconds(null, sentAt.getTime())).toBe(0);
    expect(chatCooldownRetryAfterSeconds(undefined, sentAt.getTime())).toBe(0);
    expect(chatCooldownRetryAfterSeconds(sentAt, sentAt.getTime() + 10_000)).toBe(0);
    expect(chatCooldownRetryAfterSeconds(sentAt, sentAt.getTime() + 11_000)).toBe(0);
  });

  it("makes the user wait out the rest of the 10 seconds", () => {
    expect(chatCooldownRetryAfterSeconds(sentAt, sentAt.getTime())).toBe(10);
    expect(chatCooldownRetryAfterSeconds(sentAt, sentAt.getTime() + 1_000)).toBe(9);
    expect(chatCooldownRetryAfterSeconds(sentAt, sentAt.getTime() + 9_000)).toBe(1);
    // Part-seconds round up, so the wait is never understated.
    expect(chatCooldownRetryAfterSeconds(sentAt, sentAt.getTime() + 9_500)).toBe(1);
  });
});

describe("splitChatPage (older-message pagination)", () => {
  it("reports more older messages only when the extra row exists", () => {
    const rows = Array.from({ length: 101 }, (_, i) => 101 - i);
    const page = splitChatPage(rows, 100);
    expect(page.rows).toHaveLength(100);
    expect(page.rows[0]).toBe(101);
    expect(page.hasMore).toBe(true);
    expect(splitChatPage(rows.slice(0, 100), 100)).toEqual({ rows: rows.slice(0, 100), hasMore: false });
    expect(splitChatPage([], 100)).toEqual({ rows: [], hasMore: false });
  });
});

describe("mergeChatMessages (poll refresh keeps loaded history)", () => {
  const msg = (id: string, minute: number): ChatMessageView => ({
    id, body: id, name: "Student", mine: false,
    createdAt: new Date(Date.UTC(2026, 11, 14, 12, minute)).toISOString(),
  });

  it("keeps older loaded messages, adds new ones, dedupes overlap", () => {
    const onScreen = [msg("a", 1), msg("b", 2), msg("c", 3)];
    const latestPoll = [msg("b", 2), msg("c", 3), msg("d", 4)];
    expect(mergeChatMessages(onScreen, latestPoll).map((m) => m.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("prepends an older batch in chronological order", () => {
    const onScreen = [msg("c", 3), msg("d", 4)];
    const olderBatch = [msg("a", 1), msg("b", 2)];
    expect(mergeChatMessages(onScreen, olderBatch).map((m) => m.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("removes recently deleted messages wherever they sit", () => {
    const onScreen = [msg("a", 1), msg("b", 2), msg("c", 3)];
    expect(mergeChatMessages(onScreen, [msg("c", 3)], ["a"]).map((m) => m.id)).toEqual(["b", "c"]);
    // A deleted id in the incoming batch never reappears either.
    expect(mergeChatMessages(onScreen, [msg("a", 1)], ["a"]).map((m) => m.id)).toEqual(["b", "c"]);
  });
});
